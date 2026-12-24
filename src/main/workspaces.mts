import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdir, readdir, realpath, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
  DEFAULT_REPO_SETTINGS,
  type RepoSettings,
  type RepoSettingsPatch,
  RepoSettingsSchema,
  type RepoSettingsSeed,
  type WorkspaceInfo,
  type WorkspaceRecord,
  type WorkspacesFile,
  type PrimaryWorkspace,
  PRIMARY_WORKSPACE_ID,
  branchSwitchedOf,
  infoOfRecord,
  primaryInfoOf,
  matchesGlob,
  nextColorOf,
  nextOrderOf,
  normalizeNote,
  railOrderOf,
  reorderRecords,
  seededRepoSettings,
  syncBranch,
  workspaceDirOf,
} from "#shared/domain/workspace.mts";
import { isValidBranchName, nameFromBranch, uniqueSlug } from "#shared/domain/workspace-slug.mts";
import { type Result, err, ok } from "#shared/result.mts";
import type { WorktreeEntry, WorktreeError, WorktreeLoss } from "../hosts/workspace/git/worktree.mts";
import * as worktree from "../hosts/workspace/git/worktree.mts";
import { remoteName } from "../hosts/workspace/pr.mts";
import { defaultBase } from "../hosts/workspace/pr-context.mts";
import { runGit } from "../hosts/workspace/git/run.mts";
import type { WorkspaceStore } from "./store.mts";

// 작업 공간 레지스트리 (설계 13.2): 저장소별 작업 공간 목록·만들기·보관·삭제. 진실 원천은 git worktree list

export type RegistryGit = {
  readonly list: (repo: string) => Promise<readonly WorktreeEntry[]>;
  readonly add: typeof worktree.worktreeAdd;
  readonly remove: typeof worktree.worktreeRemove;
  readonly prune: typeof worktree.worktreePrune;
  readonly branchDelete: typeof worktree.branchDelete;
  readonly branchExists: typeof worktree.branchExists;
  readonly hasCommits: typeof worktree.hasCommits;
  readonly fetchBase: typeof worktree.fetchBase;
  readonly baseRefOf: typeof worktree.baseRefOf;
  readonly loss: typeof worktree.worktreeLoss;
  readonly remote: (repo: string) => Promise<string>;
  readonly defaultBase: (repo: string) => Promise<string>;
  readonly currentBranch: (path: string) => Promise<string | null>;
  readonly localBranches: (repo: string) => Promise<readonly string[]>;
};

export type RegistryFs = {
  readonly exists: (path: string) => Promise<boolean>;
  // 저장소 폴더에서 glob에 맞는 파일을 같은 상대 경로로 복사, 복사한 수
  readonly copyMatches: (from: string, to: string, patterns: readonly string[]) => Promise<number>;
};

// 만들기 단계 (설계 6.1 진행 화면)
export type CreateStep = "branch" | "folder" | "copy";
export type StepStatus = "running" | "done" | "warn" | "failed";

export type CreateInput = {
  // 미리 정한 id (진행 화면이 먼저 열림, 없으면 새로)
  readonly id?: string;
  readonly prompt: string | null;
  readonly name: string;
  readonly branch: string;
  readonly base: string;
  readonly fetch: boolean;
  readonly copyFiles: readonly string[];
  readonly setupScript: string | null;
  // 새 브랜치 출발점 (분기: 지금 작업 공간의 HEAD). 없으면 기준 브랜치
  readonly startPoint?: string;
};

export type CreateFailure = {
  readonly kind: "noCommits" | "invalidBranch" | "branchInUse" | "failed";
  readonly message: string;
  // branchInUse: 그 브랜치를 쓰는 작업 공간 id (저장소 폴더면 "main", 없으면 null)
  readonly usedBy?: string | null;
};

const hashOf = (text: string): string => createHash("sha1").update(text).digest("hex");

const recordsOf = (file: WorkspacesFile, repo: string): readonly WorkspaceRecord[] => file.repos[repo] ?? [];

const withRecords = (
  file: WorkspacesFile,
  repo: string,
  next: (records: readonly WorkspaceRecord[]) => readonly WorkspaceRecord[],
): WorkspacesFile => ({ ...file, repos: { ...file.repos, [repo]: next(recordsOf(file, repo)) } });

// 저장소 폴더 작업 공간의 색·순서 (없으면 null — 처음 목록을 만들 때 정함)
const primaryOf = (file: WorkspacesFile, repo: string): PrimaryWorkspace | null => file.primary[repo] ?? null;

// 새 작업 공간 색: 저장소 폴더 작업 공간 색도 쓰는 중으로 침
const colorAfter = (file: WorkspacesFile, repo: string): number => {
  const primary = primaryOf(file, repo);
  return nextColorOf([...recordsOf(file, repo), ...(primary ? [{ color: primary.color, archived: false }] : [])]);
};

/**
 * 기록과 worktree 목록 대조 (순수 함수): 밖에서 만든 worktree는 외부 작업 공간으로 추가(E4), 폴더가 없으면 missing,
 * 작업 공간 안에서 브랜치를 바꿨으면 기록의 브랜치·이름을 지금 브랜치로
 * @returns 갱신할 기록(바뀐 게 없으면 원래 배열)과 사라진 폴더 id
 */
export const reconcile = (
  repo: string,
  records: readonly WorkspaceRecord[],
  entries: readonly WorktreeEntry[],
  now: number,
  newId: () => string,
): { readonly records: readonly WorkspaceRecord[]; readonly missing: ReadonlySet<string> } => {
  const live = entries.filter((entry) => entry.path !== repo && !entry.bare && !entry.prunable);
  const branchOf = new Map(live.map((entry) => [entry.path, entry.branch]));
  const synced = records.map((record) =>
    !record.archived && branchOf.has(record.path) ? syncBranch(record, branchOf.get(record.path) ?? null) : record,
  );
  const current = synced.some((record, index) => record !== records[index]) ? synced : records;
  const known = new Set(records.map((record) => record.path));
  const external = live
    .filter((entry) => !known.has(entry.path))
    .reduce<readonly WorkspaceRecord[]>(
      (acc, entry) => [
        ...acc,
        {
          id: newId(),
          name: nameFromBranch(entry.branch ?? entry.path.split("/").at(-1) ?? "worktree"),
          path: entry.path,
          branch: entry.branch ?? "(detached)",
          originBranch: entry.branch ?? null,
          base: null,
          color: nextColorOf([...records, ...acc]),
          createdAt: now,
          archived: false,
          archivedAt: null,
          deleted: false,
          external: true,
          order: nextOrderOf([...records, ...acc]),
          lastEnteredAt: null,
          firstPrompt: null,
          note: null,
          summary: null,
        },
      ],
      [],
    );
  const livePaths = new Set(live.map((entry) => entry.path));
  const missing = new Set(
    records.filter((record) => !record.archived && !livePaths.has(record.path)).map((record) => record.id),
  );
  return { records: external.length > 0 ? [...current, ...external] : current, missing };
};

// git 기본 구현
export const defaultRegistryGit: RegistryGit = {
  list: worktree.worktreeList,
  add: worktree.worktreeAdd,
  remove: worktree.worktreeRemove,
  prune: worktree.worktreePrune,
  branchDelete: worktree.branchDelete,
  branchExists: worktree.branchExists,
  hasCommits: worktree.hasCommits,
  fetchBase: worktree.fetchBase,
  baseRefOf: worktree.baseRefOf,
  loss: worktree.worktreeLoss,
  remote: remoteName,
  defaultBase: async (repo) => defaultBase(repo, await remoteName(repo), await defaultRegistryGit.localBranches(repo)),
  currentBranch: async (path) => {
    const result = await runGit(path, ["symbolic-ref", "--short", "-q", "HEAD"]);
    return result.ok ? result.value.stdout.trim() || null : null;
  },
  localBranches: async (repo) => {
    const result = await runGit(repo, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]);
    return result.ok ? result.value.stdout.split("\n").filter(Boolean) : [];
  },
};

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

// 파일 복사 기본 구현: 패턴의 폴더 부분은 그대로, 이름 부분만 glob
const defaultFs: RegistryFs = {
  exists,
  copyMatches: async (from, to, patterns) => {
    const copied = await Promise.all(
      patterns.map(async (pattern) => {
        const dir = dirname(pattern) === "." ? "" : dirname(pattern);
        const base = pattern.split("/").at(-1) ?? pattern;
        const names = await readdir(join(from, dir)).catch(() => [] as string[]);
        const matched = names.filter((name) => matchesGlob(base, name));
        const results = await Promise.all(
          matched.map(async (name) => {
            const source = join(from, dir, name);
            const isFile = await stat(source).then(
              (info) => info.isFile(),
              () => false,
            );
            return isFile
              ? mkdir(join(to, dir), { recursive: true })
                  .then(() => copyFile(source, join(to, dir, name)))
                  .then(
                    () => 1,
                    () => 0,
                  )
              : 0;
          }),
        );
        return results.reduce<number>((sum, value) => sum + value, 0);
      }),
    );
    return copied.reduce((sum, value) => sum + value, 0);
  },
};

type RegistryOptions = {
  readonly store: WorkspaceStore;
  readonly git?: RegistryGit;
  readonly fs?: RegistryFs;
  readonly home?: string;
  readonly now?: () => number;
  readonly newId?: () => string;
};

export type WorkspaceRegistry = ReturnType<typeof createWorkspaceRegistry>;

/**
 * 작업 공간 레지스트리
 */
export const createWorkspaceRegistry = ({
  store,
  git = defaultRegistryGit,
  fs = defaultFs,
  home = homedir(),
  now = Date.now,
  newId = randomUUID,
}: RegistryOptions) => {
  const recordOf = (repo: string, id: string): WorkspaceRecord | undefined =>
    recordsOf(store.get(), repo).find((record) => record.id === id);

  // 만드는 중인 worktree 경로: git이 add를 시작하자마자 목록에 올리므로, 기록을 저장할 때까지 외부 작업 공간으로 보지 않음
  const creating = new Set<string>();

  const patchRecord = (repo: string, id: string, patch: Partial<WorkspaceRecord>): Promise<WorkspacesFile> =>
    store.update((file) =>
      withRecords(file, repo, (records) =>
        records.map((record) => (record.id === id ? { ...record, ...patch } : record)),
      ),
    );

  // 저장소 폴더 작업 공간 색·순서는 처음 한 번 정해 두고 계속 씀 (맨 위, 아직 안 쓴 색)
  const ensurePrimary = async (repo: string): Promise<PrimaryWorkspace> => {
    const existing = primaryOf(store.get(), repo);
    const primary = existing ?? { color: colorAfter(store.get(), repo), order: 0 };
    existing ?? (await store.update((file) => ({ ...file, primary: { ...file.primary, [repo]: primary } })));
    return primary;
  };

  /**
   * 목록 (레일 순서 — 저장소 폴더 작업 공간도 같은 줄에, 보관된 것 끝): worktree 목록과 대조해 외부 worktree를 더함
   */
  const list = async (repo: string): Promise<readonly WorkspaceInfo[]> => {
    const [listed, primaryBranch] = await Promise.all([git.list(repo), git.currentBranch(repo)]);
    const entries = listed.filter((entry) => !creating.has(entry.path));
    const current = recordsOf(store.get(), repo);
    const reconciled = reconcile(repo, current, entries, now(), newId);
    // 저장 차례를 기다리는 사이 다른 쓰기(만들기 완료 등)가 끼어들 수 있어 그때의 기록과 다시 대조
    reconciled.records !== current &&
      (await store.update((file) =>
        withRecords(file, repo, (records) => reconcile(repo, records, entries, now(), newId).records),
      ));
    const primary = await ensurePrimary(repo);
    const records = recordsOf(store.get(), repo);
    const firstPrompt = primaryBranch ? (store.get().branchPrompts[repo]?.[primaryBranch] ?? null) : null;
    const note = primaryBranch ? (store.get().branchNotes[repo]?.[primaryBranch] ?? null) : null;
    // 저장소 폴더 작업 공간은 늘 맨 위 (일반 브랜치 고정), 그 아래 워크트리가 레일 순서로
    return [
      primaryInfoOf(repo, primaryBranch, primary, firstPrompt, note),
      ...railOrderOf(records).map((record) => infoOfRecord(record, reconciled.missing.has(record.id))),
      ...records
        .filter((record) => record.archived)
        .toSorted((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0))
        .map((record) => infoOfRecord(record, false)),
    ];
  };

  const settingsOf = (repo: string): RepoSettings => store.get().settings[repo] ?? DEFAULT_REPO_SETTINGS;

  /**
   * 저장소 설정 바꾸기 (목업 12-E): 최상위 키 단위 교체, 스키마 검증 실패면 이유
   */
  const updateSettings = async (repo: string, patch: RepoSettingsPatch): Promise<Result<RepoSettings, string>> => {
    const unknown = Object.keys(patch).filter((key) => !(key in RepoSettingsSchema.shape));
    const parsed = RepoSettingsSchema.safeParse({ ...settingsOf(repo), ...patch });
    return unknown.length > 0
      ? err(`바꿀 수 없는 저장소 설정 키: ${unknown.join(", ")}`)
      : !parsed.success
        ? err(parsed.error.message)
        : store
            .update((file) => ({ ...file, settings: { ...file.settings, [repo]: parsed.data } }))
            .then(() => ok(parsed.data));
  };

  /**
   * 예전 전역 값을 아직 저장소 설정이 없는 저장소에 한 번 채움 (config v1 → v2)
   * @param candidates - 열어 본 폴더 (최근 프로젝트 등), workspaces.json의 저장소는 함께 봄
   * @returns 채운 저장소
   */
  const seedSettings = async (seed: RepoSettingsSeed, candidates: readonly string[]): Promise<readonly string[]> => {
    const file = store.get();
    const repos = [...new Set([...Object.keys(file.repos), ...Object.keys(file.primary), ...candidates])].filter(
      (repo) => file.settings[repo] === undefined,
    );
    const seeded = seededRepoSettings(seed);
    await (repos.length > 0
      ? store.update((current) => ({
          ...current,
          settings: {
            ...current.settings,
            ...Object.fromEntries(repos.map((repo) => [repo, { ...seeded, ...current.settings[repo] }])),
          },
        }))
      : Promise.resolve());
    return repos;
  };

  // 이름·폴더가 겹치지 않게 (E5): 기록·디스크 모두 확인
  const freeSlug = async (repo: string, slug: string, attempt = 1): Promise<string> => {
    const taken = new Set(recordsOf(store.get(), repo).map((record) => record.name));
    const candidate = uniqueSlug(attempt === 1 ? slug : `${slug}-${attempt}`, taken);
    const onDisk = await fs.exists(workspaceDirOf(home, repo, hashOf(repo), candidate));
    return onDisk && attempt < 50 ? freeSlug(repo, slug, attempt + 1) : candidate;
  };

  /**
   * 만들기 (6.1): 브랜치 → 폴더 → 파일 복사. 설정 스크립트·첫 프롬프트는 호출한 쪽에서
   * @param onStep - 단계 진행 (진행 화면)
   */
  const create = async (
    repo: string,
    input: CreateInput,
    onStep: (step: CreateStep, status: StepStatus, message?: string) => void,
  ): Promise<Result<WorkspaceRecord, CreateFailure>> => {
    const valid = isValidBranchName(input.branch) && isValidBranchName(input.base);
    const commits = valid ? await git.hasCommits(repo) : false;
    const failure: CreateFailure | null = !valid
      ? { kind: "invalidBranch", message: "브랜치 이름에 쓸 수 없는 문자가 있습니다." }
      : !commits
        ? { kind: "noCommits", message: "커밋이 하나 이상 있어야 작업 공간을 만들 수 있습니다." }
        : null;
    return failure ? err(failure) : createChecked(repo, input, onStep);
  };

  const createChecked = async (
    repo: string,
    input: CreateInput,
    onStep: (step: CreateStep, status: StepStatus, message?: string) => void,
  ): Promise<Result<WorkspaceRecord, CreateFailure>> => {
    onStep("branch", "running");
    const remote = await git.remote(repo);
    const fetched = input.fetch ? await git.fetchBase(repo, remote, input.base) : true;
    const baseRef = input.startPoint ?? (await git.baseRefOf(repo, remote, input.base));
    const existing = await git.branchExists(repo, input.branch);
    onStep(
      "branch",
      fetched ? "done" : "warn",
      fetched
        ? existing
          ? `있는 브랜치 ${input.branch} 사용`
          : `브랜치 ${input.branch} 만들기 (${input.base} 기준)`
        : `원격에서 가져오지 못해 로컬 ${input.base} 기준으로 만들었습니다.`,
    );
    const slug = await freeSlug(repo, input.name);
    const path = workspaceDirOf(home, repo, hashOf(repo), slug);
    onStep("folder", "running");
    await mkdir(dirname(path), { recursive: true }).catch(() => undefined);
    // git이 보고하는 실제 경로(/var ↔ /private/var)까지 목록 대조에서 뺌
    const pending = [path, join(await realpath(dirname(path)).catch(() => dirname(path)), basename(path))];
    pending.forEach((each) => creating.add(each));
    return addWorktree(repo, input, slug, path, existing, baseRef, onStep).finally(() =>
      pending.forEach((each) => creating.delete(each)),
    );
  };

  const addWorktree = async (
    repo: string,
    input: CreateInput,
    slug: string,
    path: string,
    existing: boolean,
    baseRef: string,
    onStep: (step: CreateStep, status: StepStatus, message?: string) => void,
  ): Promise<Result<WorkspaceRecord, CreateFailure>> => {
    const added = await git.add(repo, path, input.branch, !existing, baseRef);
    // git이 보고하는 경로와 같게 실제 경로로 저장 (/var ↔ /private/var: 대조할 때 다른 worktree로 보이지 않게)
    const real = added.ok ? await realpath(path).catch(() => path) : path;
    return added.ok ? finish(repo, input, slug, real, onStep) : addFailed(repo, added.error, onStep);
  };

  // 폴더 만들기 실패 (E3·E7)
  const addFailed = async (
    repo: string,
    error: WorktreeError,
    onStep: (step: CreateStep, status: StepStatus, message?: string) => void,
  ): Promise<Result<WorkspaceRecord, CreateFailure>> => {
    onStep("folder", "failed", error.message);
    const usedBy =
      error.kind === "branchInUse" && error.usedBy !== undefined
        ? error.usedBy === repo
          ? "main"
          : (recordsOf(store.get(), repo).find((record) => record.path === error.usedBy)?.id ?? null)
        : null;
    return err(
      error.kind === "branchInUse"
        ? { kind: "branchInUse", message: error.message, usedBy }
        : { kind: "failed", message: error.message },
    );
  };

  const finish = async (
    repo: string,
    input: CreateInput,
    slug: string,
    path: string,
    onStep: (step: CreateStep, status: StepStatus, message?: string) => void,
  ): Promise<Result<WorkspaceRecord, CreateFailure>> => {
    onStep("folder", "done", path);
    onStep("copy", "running");
    const copied = input.copyFiles.length > 0 ? await fs.copyMatches(repo, path, input.copyFiles) : 0;
    onStep("copy", "done", `파일 ${copied}개 복사`);
    // 저장소 폴더 작업 공간이 먼저 색을 가짐 (늘 첫 색)
    await ensurePrimary(repo);
    const records = recordsOf(store.get(), repo);
    const record: WorkspaceRecord = {
      id: input.id ?? newId(),
      name: slug,
      path,
      branch: input.branch,
      originBranch: input.branch,
      base: input.base,
      color: colorAfter(store.get(), repo),
      createdAt: now(),
      archived: false,
      archivedAt: null,
      deleted: false,
      external: false,
      order: nextOrderOf(records),
      // 만들자마자 들어감 (설계 6.1)
      lastEnteredAt: now(),
      firstPrompt: input.prompt,
      summary: null,
      note: null,
    };
    // 고급 설정은 다음에도 그대로 (마지막 선택 기억)
    await store.update((file) => ({
      ...withRecords(file, repo, (list) => [...list, record]),
      settings: {
        ...file.settings,
        [repo]: {
          ...settingsOf(repo),
          copyFiles: input.copyFiles,
          setupScript: input.setupScript,
          fetchBase: input.fetch,
        },
      },
    }));
    return ok(record);
  };

  // git이 등록은 지웠는데 폴더가 남음: 지우는 사이 다른 프로세스(Finder .DS_Store, 대화 훅 .omc 등)가 파일을 다시 만든 경우.
  // 그때 실패한 앱 폴더를 다시 지울 때(force)도 git은 "is not a working tree"로 거절하므로 남은 폴더를 마저 지움
  const removeWorktree = async (
    repo: string,
    record: WorkspaceRecord,
    force: boolean,
  ): ReturnType<RegistryGit["remove"]> => {
    const removed = await git.remove(repo, record.path, force);
    const stray =
      !removed.ok &&
      (removed.error.message.includes("failed to delete") || (force && !record.external)) &&
      !(await git.list(repo)).some((entry) => entry.path === record.path);
    stray && (await rm(record.path, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined));
    return removed;
  };

  /**
   * 보관 (6.5): 폴더 제거, 브랜치는 남김. force: 커밋 안 된 변경이 있어도 (사용자가 확인한 뒤)
   */
  const archive = async (repo: string, id: string, force: boolean, summary?: string): Promise<Result<null, string>> => {
    const record = recordOf(repo, id);
    const removed = record ? await removeWorktree(repo, record, force) : null;
    const gone = record ? !(await fs.exists(record.path)) : false;
    const done = removed?.ok === true || gone;
    done && gone && (await git.prune(repo));
    done && (await patchRecord(repo, id, { archived: true, archivedAt: now(), ...(summary ? { summary } : {}) }));
    return done ? ok(null) : err(removed && !removed.ok ? removed.error.message : "작업 공간을 찾지 못했습니다.");
  };

  /**
   * 삭제 (6.5): 폴더 + 브랜치. 기록은 지움 (대화 기록 파일은 남음)
   */
  const remove = async (repo: string, id: string): Promise<Result<null, string>> => {
    const record = recordOf(repo, id);
    return record ? removeRecord(repo, record) : err("작업 공간을 찾지 못했습니다.");
  };

  const removeRecord = async (repo: string, record: WorkspaceRecord): Promise<Result<null, string>> => {
    const removed = record.archived ? null : await removeWorktree(repo, record, true);
    const stillThere = await fs.exists(record.path);
    return stillThere
      ? err(removed && !removed.ok ? removed.error.message : "폴더를 지우지 못했습니다.")
      : dropRecord(repo, record);
  };

  // 폴더가 없어진 뒤: 기록 정리 + 브랜치 삭제 (외부 worktree·만든 뒤 바꾼 브랜치는 그대로)
  const dropRecord = async (repo: string, record: WorkspaceRecord): Promise<Result<null, string>> => {
    await git.prune(repo);
    const branch = record.external || branchSwitchedOf(record) ? null : await git.branchDelete(repo, record.branch);
    // 대화 기록은 보관됨 목록에 남김 (다시 열 수는 없음)
    await patchRecord(repo, record.id, { archived: true, archivedAt: now(), deleted: true });
    return branch && !branch.ok ? err(`폴더는 지웠지만 브랜치를 지우지 못했습니다: ${branch.error.message}`) : ok(null);
  };

  /**
   * 다시 열기 (보관됨 → 같은 브랜치로 worktree 다시 만들기)
   */
  const restore = async (repo: string, id: string): Promise<Result<WorkspaceRecord, string>> => {
    const found = recordOf(repo, id);
    // 삭제한 작업 공간은 브랜치가 없어 다시 열 수 없음
    const record = found && !found.deleted ? found : undefined;
    const added = record ? await git.add(repo, record.path, record.branch, false, record.branch) : null;
    added?.ok &&
      (await patchRecord(repo, id, {
        archived: false,
        archivedAt: null,
        order: nextOrderOf(recordsOf(store.get(), repo)),
      }));
    const next = recordOf(repo, id);
    return added?.ok && next
      ? ok(next)
      : err(added && !added.ok ? added.error.message : "작업 공간을 찾지 못했습니다.");
  };

  return {
    list,
    recordOf,
    settingsOf,
    updateSettings,
    seedSettings,
    create,
    archive,
    remove,
    restore,
    // 잃는 것 (보관·삭제 확인 문구)
    loss: async (repo: string, id: string): Promise<WorktreeLoss | null> => {
      const record = recordOf(repo, id);
      return record ? git.loss(record.path, record.base) : null;
    },
    rename: (repo: string, id: string, name: string) => patchRecord(repo, id, { name }),
    /**
     * 메모 바꾸기 (빈 글이면 지움): 워크트리는 작업 공간에, 저장소 폴더는 지금 브랜치에
     */
    setNote: (repo: string, id: string, branch: string | null, text: string): Promise<WorkspacesFile> => {
      const note = normalizeNote(text);
      return id !== PRIMARY_WORKSPACE_ID
        ? patchRecord(repo, id, { note })
        : branch
          ? store.update((file) => ({
              ...file,
              branchNotes: {
                ...file.branchNotes,
                [repo]: Object.fromEntries([
                  ...Object.entries(file.branchNotes[repo] ?? {}).filter(([key]) => key !== branch),
                  ...(note ? [[branch, note] as const] : []),
                ]),
              },
            }))
          : Promise.resolve(store.get());
    },
    // 기준 브랜치 바꾸기 (설정 › 작업 공간, 비교·기준 반영·병합 대상)
    setBase: (repo: string, id: string, base: string): Promise<boolean> =>
      isValidBranchName(base) ? patchRecord(repo, id, { base }).then(() => true) : Promise.resolve(false),
    // 레일 순서 (워크트리만, 저장소 폴더 작업 공간은 맨 위 고정)
    reorder: (repo: string, ids: readonly string[]) =>
      store.update((file) =>
        withRecords(file, repo, (records) =>
          reorderRecords(
            records,
            ids.filter((id) => id !== PRIMARY_WORKSPACE_ID),
          ),
        ),
      ),
    /**
     * 첫 요청 기록 (비었을 때만): 워크트리는 작업 공간에, 저장소 폴더는 지금 브랜치에
     * @returns 새로 기록했는지
     */
    noteFirstPrompt: async (repo: string, id: string, branch: string | null, prompt: string): Promise<boolean> => {
      const file = store.get();
      const text = prompt.slice(0, 2000);
      const record = recordsOf(file, repo).find((item) => item.id === id);
      const due =
        id === PRIMARY_WORKSPACE_ID
          ? branch !== null && !file.branchPrompts[repo]?.[branch]
          : record !== undefined && !record.firstPrompt;
      due &&
        (await store.update((current) =>
          id === PRIMARY_WORKSPACE_ID && branch
            ? {
                ...current,
                branchPrompts: {
                  ...current.branchPrompts,
                  [repo]: { ...current.branchPrompts[repo], [branch]: text },
                },
              }
            : withRecords(current, repo, (records) =>
                records.map((item) => (item.id === id ? { ...item, firstPrompt: text } : item)),
              ),
        ));
      return due;
    },
    // 목록에서 제거 (폴더가 사라진 작업 공간, 6.7)
    forget: async (repo: string, id: string) => {
      await git.prune(repo);
      return store.update((file) => withRecords(file, repo, (records) => records.filter((item) => item.id !== id)));
    },
    // 들어감 기록 (마지막 작업 공간 복원)
    touch: (repo: string, id: string) =>
      store.update((file) => ({
        ...withRecords(file, repo, (records) =>
          records.map((record) => (record.id === id ? { ...record, lastEnteredAt: now() } : record)),
        ),
        lastActive: { ...file.lastActive, [repo]: id },
      })),
    lastActiveOf: (repo: string): string | null => store.get().lastActive[repo] ?? null,
    defaultBase: git.defaultBase,
    // 기준 커밋 참조 (원격 추적 브랜치가 있으면 그쪽, 먼저 가져오기 시도)
    baseRefOf: async (repo: string, base: string): Promise<string> => {
      const remote = await git.remote(repo);
      await git.fetchBase(repo, remote, base);
      return git.baseRefOf(repo, remote, base);
    },
    localBranches: git.localBranches,
    hasCommits: git.hasCommits,
    hasBranch: git.branchExists,
    worktrees: git.list,
  };
};
