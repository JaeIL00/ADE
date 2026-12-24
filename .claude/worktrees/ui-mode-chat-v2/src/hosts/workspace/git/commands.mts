import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { CommitFile, GitBranches, Hunk } from "#shared/domain/git.mts";
import { type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { parseUnifiedDiff } from "./diff-parser.mts";
import { type GitCommandName, classifyGitError } from "./errors.mts";
import { type DiffStatEntry, LOG_FORMAT, type LogEntry, parseBlame, parseLog, parseNumstat } from "./parsers.mts";
import { type GitOutput, runGit as runGitRaw } from "./run.mts";
import { parseStatusV2 } from "./status-parser.mts";

type GitResult<T> = Promise<IpcResult<T>>;

// 사용자 파일 경로는 패턴이 아닌 글자 그대로 ("pages/[id].tsx"가 "pages/i.tsx"까지 맞지 않게)
const runGit: typeof runGitRaw = (root, args, options) =>
  runGitRaw(root, args, { ...options, env: { ...options?.env, GIT_LITERAL_PATHSPECS: "1" } });

// git 실행 결과 → 경계 결과 (실패는 명령별로 분류)
const run = async (
  command: GitCommandName,
  root: string,
  args: readonly string[],
  okExitCodes: readonly number[] = [],
  env: Readonly<Record<string, string>> = {},
): GitResult<GitOutput> => {
  const result = await runGit(root, args, { okExitCodes, env });
  return result.ok
    ? ok(result.value)
    : result.error.kind === "notFound"
      ? err(ipcError("GIT_NOT_FOUND", "git을 찾을 수 없습니다. Xcode Command Line Tools를 설치한 뒤 다시 시도하세요."))
      : err(classifyGitError(command, `${result.error.stderr}\n${result.error.stdout}`.trim()));
};

const hasHead = async (root: string): Promise<boolean> =>
  (await runGit(root, ["rev-parse", "--verify", "-q", "HEAD"])).ok;

// 인덱스에 없는(untracked) 경로 목록
const untrackedPaths = async (root: string, paths: readonly ProjectPath[]): Promise<ReadonlySet<string>> => {
  const status = await runGit(root, ["status", "--porcelain=v2", "-z", "--untracked-files=all", "--", ...paths]);
  return new Set(
    status.ok
      ? parseStatusV2(status.value.stdout)
          .files.filter((file) => file.worktree === "untracked")
          .map((file) => file.path)
      : [],
  );
};

const done = <T,>(result: IpcResult<unknown>, value: T): IpcResult<T> => (result.ok ? ok(value) : result);

/** stage (GT-04) */
export const gitStage = async (root: string, paths: readonly ProjectPath[]): GitResult<Record<string, never>> =>
  done(await run("stage", root, ["add", "--", ...paths]), {});

/** unstage: 첫 커밋 전에는 restore가 불가능해 rm --cached */
export const gitUnstage = async (root: string, paths: readonly ProjectPath[]): GitResult<Record<string, never>> =>
  done(
    await run(
      "unstage",
      root,
      (await hasHead(root)) ? ["restore", "--staged", "--", ...paths] : ["rm", "--cached", "-q", "--", ...paths],
    ),
    {},
  );

/**
 * 변경 취소 (파일 단위, R3 확인은 UI): 추적 파일은 인덱스 내용으로 되돌리고, untracked 파일은 삭제
 */
// HEAD에 있는 경로 (없으면 새 파일)
const pathsInHead = async (root: string, paths: readonly ProjectPath[]): Promise<ReadonlySet<string>> => {
  const listed = (await hasHead(root))
    ? await runGit(root, ["ls-tree", "-r", "-z", "--name-only", "HEAD", "--", ...paths])
    : null;
  return new Set(listed?.ok ? listed.value.stdout.split("\0").filter(Boolean) : []);
};

/**
 * 인덱스·작업 트리 모두 HEAD로 (턴 되돌리기, M4-06): stage한 변경도 버리고 HEAD에 없던 파일은 삭제
 */
const discardWithStaged = async (root: string, paths: readonly ProjectPath[]): GitResult<Record<string, never>> => {
  const inHead = await pathsInHead(root, paths);
  const existing = paths.filter((path) => inHead.has(path));
  const added = paths.filter((path) => !inHead.has(path));
  const unstaged =
    added.length > 0
      ? await run("discard", root, ["rm", "-q", "--cached", "--ignore-unmatch", "--", ...added])
      : ok(null);
  const removed =
    unstaged.ok && added.length > 0 ? await run("discard", root, ["clean", "-f", "-q", "--", ...added]) : unstaged;
  const restored =
    removed.ok && existing.length > 0
      ? await run("discard", root, ["restore", "--source=HEAD", "--staged", "--worktree", "--", ...existing])
      : removed;
  return done(restored, {});
};

export const gitDiscard = async (
  root: string,
  paths: readonly ProjectPath[],
  withStaged = false,
): GitResult<Record<string, never>> => (withStaged ? discardWithStaged(root, paths) : discardWorktree(root, paths));

// 작업 트리만 인덱스 상태로 (Git 패널 변경 취소, GT-05)
const discardWorktree = async (root: string, paths: readonly ProjectPath[]): GitResult<Record<string, never>> => {
  const untracked = await untrackedPaths(root, paths);
  const tracked = paths.filter((path) => !untracked.has(path));
  const removed = untracked.size > 0 ? await run("discard", root, ["clean", "-f", "-q", "--", ...untracked]) : ok(null);
  const restored =
    removed.ok && tracked.length > 0 ? await run("discard", root, ["restore", "--", ...tracked]) : removed;
  return done(restored, {});
};

/**
 * 파일 diff 텍스트 (GT-03): untracked는 빈 파일과 비교
 * @param staged - true면 인덱스와 HEAD 비교
 */
export const gitDiff = async (root: string, path: ProjectPath, staged: boolean): GitResult<string> => {
  const untracked = !staged && (await untrackedPaths(root, [path])).has(path);
  const result = untracked
    ? await run("diff", root, ["diff", "--no-index", "--no-color", "--", "/dev/null", path], [1])
    : await run("diff", root, ["diff", ...(staged ? ["--cached"] : []), "--no-color", "--", path]);
  return result.ok ? ok(result.value.stdout) : result;
};

/**
 * 작업 트리 ↔ 인덱스 hunk (GT-13 거터): 문맥 0줄, untracked는 빈 목록
 */
export const gitHunks = async (root: string, path: ProjectPath): GitResult<readonly Hunk[]> => {
  const result = await run("diff", root, ["diff", "-U0", "--no-color", "--no-ext-diff", "--", path]);
  return result.ok ? ok(parseUnifiedDiff(result.value.stdout)) : result;
};

/**
 * 줄별 마지막 커밋 작성자 (상태 바 표시). 커밋 전 줄은 null
 * untracked·커밋 없는 저장소 등 조회할 수 없으면 빈 목록 (표시용이라 오류로 올리지 않음)
 */
export const gitBlame = async (root: string, path: ProjectPath): GitResult<readonly (string | null)[]> => {
  const result = await runGit(root, ["blame", "--porcelain", "--", path]);
  return ok(result.ok ? parseBlame(result.value.stdout) : []);
};

// 새 파일 통계를 동시에 계산하는 수
const UNTRACKED_STAT_CONCURRENCY = 8;

// 항목을 size개씩 묶어 묶음은 차례로, 묶음 안은 동시에 실행 (결과는 입력 순서)
const inBatches = <T, R>(items: readonly T[], size: number, run: (item: T) => Promise<R>): Promise<readonly R[]> =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  ).reduce<Promise<R[]>>(async (previous, batch) => {
    const done = await previous;
    done.push(...(await Promise.all(batch.map(run))));
    return done;
  }, Promise.resolve([]));

// 새(untracked) 파일 줄 수: 빈 파일과 비교 — 파일마다 git 프로세스 하나라 수백 개여도 한꺼번에 띄우지 않고 묶음 단위로
const untrackedStat = async (root: string, paths: readonly string[]): Promise<readonly DiffStatEntry[]> =>
  (
    await inBatches(paths, UNTRACKED_STAT_CONCURRENCY, async (path) => {
      const stat = await run("diff", root, ["diff", "--no-index", "--numstat", "-z", "--", "/dev/null", path], [1]);
      return stat.ok
        ? parseNumstat(stat.value.stdout).map(({ added, deleted, binary }) => ({
            path: path as ProjectPath,
            added,
            deleted,
            binary,
          }))
        : [];
    })
  ).flat();

/** 경로별 추가·삭제 줄 수 (턴 요약·커밋 메시지용, HEAD 대비) */
export const gitDiffStat = async (root: string, paths: readonly ProjectPath[]): GitResult<readonly DiffStatEntry[]> => {
  const base = (await hasHead(root)) ? ["HEAD"] : ["--cached"];
  const result = await run("diff", root, ["diff", "--numstat", "-z", ...base, "--", ...paths]);
  // 새로 만든(untracked) 파일은 HEAD diff에 없으므로 빈 파일과 비교해 더함 (턴 변경 요약, M4-06)
  const untracked = paths.length > 0 ? [...(await untrackedPaths(root, paths))] : [];
  const added = await untrackedStat(root, untracked);
  return result.ok ? ok([...parseNumstat(result.value.stdout), ...added]) : result;
};

// Git 패널 줄 수에서 새 파일을 세는 상한 (생성 폴더가 통째로 untracked여도 파일 이벤트마다 git 수백 개를 띄우지 않게)
// shortcut: 상한을 넘은 새 파일은 줄 수 없이 표시, 새 파일이 많은 저장소가 흔하면 Node에서 직접 세기로
const LINE_STAT_UNTRACKED_LIMIT = 50;

/** Git 패널 행 줄 수 (GT-02): Staged는 HEAD ↔ 인덱스, Changes는 인덱스 ↔ 작업 트리 + 새 파일 */
export const gitLineStat = async (
  root: string,
): GitResult<{ readonly staged: readonly DiffStatEntry[]; readonly changes: readonly DiffStatEntry[] }> => {
  const [staged, changes, others] = await Promise.all([
    // HEAD가 없어도 --cached는 빈 트리와 비교
    run("diff", root, ["diff", "--cached", "--numstat", "-z", "-M"]),
    run("diff", root, ["diff", "--numstat", "-z"]),
    runGit(root, ["ls-files", "--others", "--exclude-standard", "-z"]),
  ]);
  const untracked = others.ok
    ? others.value.stdout.split("\0").filter(Boolean).slice(0, LINE_STAT_UNTRACKED_LIMIT)
    : [];
  const added = await untrackedStat(root, untracked);
  return !staged.ok
    ? staged
    : !changes.ok
      ? changes
      : ok({
          staged: parseNumstat(staged.value.stdout),
          changes: [...parseNumstat(changes.value.stdout), ...added],
        });
};

/**
 * 커밋 (GT-06): hook 출력은 성공·실패 모두 돌려줌
 */
export const gitCommit = async (
  root: string,
  message: string,
  amend: boolean,
): GitResult<{ readonly hash: string; readonly hookOutput: string }> => {
  const committed = await run("commit", root, ["commit", "-q", "-m", message, ...(amend ? ["--amend"] : [])]);
  const head = committed.ok ? await runGit(root, ["rev-parse", "HEAD"]) : null;
  return !committed.ok
    ? committed
    : ok({
        hash: head?.ok ? head.value.stdout.trim() : "",
        hookOutput: `${committed.value.stdout}${committed.value.stderr}`.trim(),
      });
};

const currentBranch = async (root: string): Promise<string | null> => {
  const result = await runGit(root, ["symbolic-ref", "--short", "-q", "HEAD"]);
  return result.ok ? result.value.stdout.trim() || null : null;
};

const headOid = async (root: string): Promise<string> => {
  const result = await runGit(root, ["rev-parse", "--verify", "-q", "HEAD"]);
  return result.ok ? result.value.stdout.trim() : "";
};

/**
 * pull (GT-08): fetch 후 fast-forward만. 갈라진 기록은 합치지 않고 실패로 안내
 * @returns updated - HEAD가 실제로 움직였는지 (출력 문구는 로캘에 따라 달라 비교로 판단)
 */
export const gitPull = async (root: string): GitResult<{ readonly updated: boolean }> => {
  const before = await headOid(root);
  const result = await run("pull", root, ["pull", "--no-rebase", "--ff-only"]);
  return result.ok ? ok({ updated: (await headOid(root)) !== before }) : result;
};

/**
 * 푸시 (GT-07). force 계열 인자는 만들지 않음 (PRD 5.5)
 * @param setUpstream - upstream이 없을 때 사용자가 확인한 경우에만 true
 */
// 브랜치를 게시할 원격 (목업 08-10): remote.pushDefault → origin → 원격이 하나뿐이면 그것. 고를 수 없으면 null
// 예전엔 늘 "origin"이라 원격 이름이 github·upstream인 저장소에서 게시가 git 원문 오류로 실패했음
export const pickPublishRemote = (remotes: readonly string[], pushDefault: string | null): string | null =>
  (pushDefault !== null && remotes.includes(pushDefault) ? pushDefault : null) ??
  (remotes.includes("origin") ? "origin" : null) ??
  (remotes.length === 1 ? (remotes[0] ?? null) : null);

// 화면에 보일 원격 주소: https://user:token@host/… 의 사용자 정보는 가림
export const redactRemoteUrl = (url: string): string => url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/]+@/i, "$1");

export type PublishTarget = { readonly remote: string; readonly url: string | null; readonly branch: string };

/** 브랜치 게시 대상 (게시 확인 시트·실제 푸시 공용) — 원격이나 브랜치가 없으면 null */
export const gitPublishTarget = async (root: string): GitResult<PublishTarget | null> => {
  const [list, pushDefault, branch] = await Promise.all([
    runGit(root, ["remote"]),
    runGit(root, ["config", "--get", "remote.pushDefault"]),
    currentBranch(root),
  ]);
  const remotes = list.ok
    ? list.value.stdout
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    : [];
  const remote = pickPublishRemote(remotes, pushDefault.ok ? pushDefault.value.stdout.trim() || null : null);
  const url = remote ? await runGit(root, ["remote", "get-url", "--push", remote]) : null;
  return ok(
    remote && branch
      ? { remote, branch, url: url?.ok && url.value.stdout.trim() ? redactRemoteUrl(url.value.stdout.trim()) : null }
      : null,
  );
};

export const gitPush = async (root: string, setUpstream: boolean): GitResult<{ readonly output: string }> => {
  const target = setUpstream ? await gitPublishTarget(root) : null;
  const publish = target?.ok ? target.value : null;
  const result =
    setUpstream && !publish
      ? err(
          ipcError(
            "GIT_FAILED",
            "게시할 원격을 정할 수 없습니다. 원격을 추가하거나 remote.pushDefault를 설정한 뒤 다시 시도하세요.",
          ),
        )
      : await run("push", root, publish ? ["push", "--set-upstream", publish.remote, publish.branch] : ["push"]);
  return result.ok ? ok({ output: `${result.value.stdout}${result.value.stderr}`.trim() }) : result;
};

/** 최근 커밋 (커밋 메시지 예시 CM-03, 기록 표시) */
export const gitLog = async (root: string, count = 10): GitResult<readonly LogEntry[]> => {
  const result = (await hasHead(root))
    ? await run("log", root, ["log", `-n${count}`, `--format=${LOG_FORMAT}`])
    : ok(null);
  return result.ok ? ok(result.value ? parseLog(result.value.stdout) : []) : result;
};

// 커밋 한 개의 시각과 추가 줄 (작업 습관 분모, HB-03)
export type AuthoredCommit = { readonly at: number; readonly added: number };

// lock 파일은 사람이 쓴 줄이 아니라 뺌
const isLockFile = (path: string): boolean => /(^|\/)(package-lock\.json|[^/]*\.lock)$/.test(path);

/**
 * `git log --numstat --format=%x00%ct` 출력 → 커밋별 추가 줄 (바이너리·lock 파일 제외)
 */
export const parseAuthoredNumstat = (stdout: string): readonly AuthoredCommit[] =>
  stdout
    .split("\0")
    .filter((block) => block.trim() !== "")
    .map((block) => {
      const [time = "", ...rows] = block.split("\n");
      const added = rows
        .map((row) => row.split("\t"))
        .filter(([count, , path]) => path !== undefined && /^\d+$/.test(count ?? "") && !isLockFile(path))
        .reduce((total, [count]) => total + Number(count), 0);
      return { at: Number(time.trim()) * 1000, added };
    })
    .filter((commit) => Number.isFinite(commit.at));

/**
 * 내(user.email) 커밋의 추가 줄 (HB-03): 병합 커밋 제외
 * @returns Git 저장소가 아니면 null, 이메일이 없거나 커밋이 없으면 빈 목록
 */
// 저장소에 user.email이 없어 "내 커밋"을 알 수 없음 (0줄로 보이지 않게 따로 알림)
export const NO_AUTHOR_EMAIL = "noEmail";

export const gitAuthoredLines = async (
  root: string,
  sinceMs: number,
): GitResult<readonly AuthoredCommit[] | typeof NO_AUTHOR_EMAIL | null> => {
  const inside = (await runGit(root, ["rev-parse", "--is-inside-work-tree"])).ok;
  const email = inside ? await runGit(root, ["config", "user.email"]) : null;
  const author = email?.ok ? email.value.stdout.trim() : "";
  const result =
    author === "" || !(await hasHead(root))
      ? ok(null)
      : await run("log", root, [
          "log",
          "--no-merges",
          "--fixed-strings",
          `--author=${author}`,
          `--since=@${Math.floor(sinceMs / 1000)}`,
          "--numstat",
          "--format=%x00%ct",
        ]);
  return !inside
    ? ok(null)
    : author === ""
      ? ok(NO_AUTHOR_EMAIL)
      : result.ok
        ? ok(result.value ? parseAuthoredNumstat(result.value.stdout) : [])
        : result;
};

/** 저장소 만들기 (GitEmptyState) */
export const gitInit = async (root: string): GitResult<Record<string, never>> =>
  done(await run("init", root, ["init", "-q"]), {});

/**
 * 새 브랜치 만들고 전환 (GT-14 보호 브랜치 경고의 "새 브랜치 만들고 계속"). 작업 트리 변경은 그대로 따라감
 * 이름은 `git check-ref-format --branch`로 먼저 검증
 */
export const gitCreateBranch = async (root: string, name: string): GitResult<{ readonly branch: string }> => {
  const checked = await runGit(root, ["check-ref-format", "--branch", name]);
  const created = checked.ok ? await run("branch", root, ["switch", "-q", "-c", name]) : null;
  return !checked.ok
    ? err(
        ipcError("INVALID_INPUT", `브랜치 이름으로 쓸 수 없습니다: ${name}. 공백·..·~·^·: 등을 빼고 다시 입력하세요.`),
      )
    : created?.ok
      ? ok({ branch: name })
      : (created ?? err(ipcError("GIT_FAILED", "브랜치를 만들지 못했습니다.")));
};

// diff 원본 크기 상한 (ED-05와 같은 5MB)
const MAX_SHOW_BYTES = 5 * 1024 * 1024;

/**
 * 커밋(HEAD) 또는 인덱스의 파일 내용 (GT-03 diff 원본). 그 시점에 없던 파일이면 null
 */
export const gitShow = async (
  root: string,
  path: ProjectPath,
  // HEAD · 인덱스 · 커밋 해시(부모는 "hash^", 계약에서 형식 검증)
  source: string,
): GitResult<{ readonly text: string | null }> => {
  const spec = source === "INDEX" ? `:${path}` : `${source}:${path}`;
  const exists = await runGit(root, ["cat-file", "-e", spec]);
  const size = exists.ok ? await runGit(root, ["cat-file", "-s", spec]) : null;
  const tooLarge = size?.ok === true && Number(size.value.stdout.trim()) > MAX_SHOW_BYTES;
  const shown = exists.ok && !tooLarge ? await run("diff", root, ["show", spec]) : null;
  return shown && !shown.ok ? shown : ok({ text: shown?.ok ? shown.value.stdout : null });
};

type CommitDiff = { readonly diff: string; readonly stat: string };

const cachedDiff = async (root: string, env: Readonly<Record<string, string>> = {}): GitResult<CommitDiff> => {
  const diff = await run("diff", root, ["diff", "--cached", "--no-color"], [], env);
  const stat = diff.ok ? await run("diff", root, ["diff", "--cached", "--stat", "--no-color"], [], env) : diff;
  return !diff.ok ? diff : stat.ok ? ok({ diff: diff.value.stdout, stat: stat.value.stdout }) : stat;
};

// 작업 트리 전체 변경 (untracked 포함): 실제 인덱스는 그대로 두고 복사본에 add -A
const allChangesDiff = async (root: string): GitResult<CommitDiff> => {
  const dir = await mkdtemp(join(tmpdir(), "ade-commit-diff-"));
  const index = join(dir, "index");
  const real = await runGit(root, ["rev-parse", "--git-path", "index"]);
  // 인덱스가 아직 없는 새 저장소면 빈 인덱스에서 시작
  real.ok && (await copyFile(resolve(root, real.value.stdout.trim()), index).catch(() => undefined));
  const env = { GIT_INDEX_FILE: index };
  const added = await run("diff", root, ["add", "-A"], [], env);
  const result = added.ok ? await cachedDiff(root, env) : added;
  await rm(dir, { recursive: true, force: true });
  return result;
};

/**
 * 커밋 메시지 생성용 diff와 통계 (M4-05): staged가 있으면 staged만, 없으면 바뀐 파일 전체
 */
export const gitStagedDiff = async (root: string): GitResult<CommitDiff> => {
  const staged = await cachedDiff(root);
  return staged.ok && !staged.value.diff ? allChangesDiff(root) : staged;
};

// for-each-ref 한 줄: 참조 이름 · 현재(*) · upstream · 앞뒤("[ahead 2, behind 1]") · 마지막 커밋 시각
const BRANCH_FORMAT = "%(refname)%00%(HEAD)%00%(upstream:short)%00%(upstream:track)%00%(committerdate:unix)";

const aheadOf = (track: string): number => Number(/ahead (\d+)/.exec(track)?.[1] ?? 0);

/**
 * for-each-ref 출력 → 브랜치 목록 (순수 함수). 원격의 HEAD 별칭("origin/HEAD")은 뺌
 * @returns 로컬·원격 각각 마지막 커밋이 최근인 순
 */
export const parseBranches = (stdout: string): GitBranches => {
  const rows = stdout
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const [ref = "", head = "", upstream = "", track = "", time = "0"] = line.split("\0");
      return { ref, current: head === "*", upstream: upstream || null, ahead: aheadOf(track), time: Number(time) };
    });
  const newest = <T extends { readonly time: number }>(items: readonly T[]): readonly T[] =>
    items.toSorted((a, b) => b.time - a.time);
  return {
    local: newest(
      rows
        .filter((row) => row.ref.startsWith("refs/heads/"))
        .map((row) => ({
          name: row.ref.slice("refs/heads/".length),
          current: row.current,
          upstream: row.upstream,
          ahead: row.ahead,
          time: row.time,
        })),
    ),
    remote: newest(
      rows
        .filter((row) => row.ref.startsWith("refs/remotes/") && !row.ref.endsWith("/HEAD"))
        .map((row) => ({ name: row.ref.slice("refs/remotes/".length), time: row.time })),
    ),
  };
};

/** 브랜치 목록 (GT-09) */
export const gitBranches = async (root: string): GitResult<GitBranches> => {
  const result = await run("branch", root, ["for-each-ref", `--format=${BRANCH_FORMAT}`, "refs/heads", "refs/remotes"]);
  return result.ok ? ok(parseBranches(result.value.stdout)) : result;
};

/**
 * 브랜치 전환 (GT-09): 로컬은 git switch, 원격("origin/x")은 같은 이름의 로컬 추적 브랜치를 만들어 전환
 * (그 이름의 로컬이 이미 있으면 그쪽으로 전환). 커밋하지 않은 변경이 겹치면 실패 (stash는 하지 않음)
 */
export const gitSwitch = async (
  root: string,
  name: string,
  remote: boolean,
): GitResult<{ readonly branch: string }> => {
  const local = remote ? name.slice(name.indexOf("/") + 1) : name;
  const exists = remote ? (await runGit(root, ["show-ref", "--verify", "-q", `refs/heads/${local}`])).ok : true;
  const args = remote && !exists ? ["switch", "-q", "--track", name] : ["switch", "-q", local];
  const result = await run("switch", root, args);
  return result.ok ? ok({ branch: local }) : result;
};

const CHANGE_OF: Readonly<Record<string, CommitFile["change"]>> = {
  A: "added",
  M: "modified",
  D: "deleted",
  R: "renamed",
};

/**
 * name-status 출력 → 변경 파일 (순수 함수). 이름 변경은 새 경로, 그 밖의 상태(C·T 등)는 수정으로
 */
export const parseCommitFiles = (stdout: string): readonly CommitFile[] =>
  stdout
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const [status = "", ...paths] = line.split("\t");
      return { path: (paths.at(-1) ?? "") as ProjectPath, change: CHANGE_OF[status.charAt(0)] ?? "modified" };
    });

/** 커밋의 변경 파일 (최근 커밋 펼치기) */
export const gitCommitFiles = async (root: string, hash: string): GitResult<readonly CommitFile[]> => {
  const result = await run("log", root, ["show", "--name-status", "--format=", "-M", "--no-color", hash]);
  return result.ok ? ok(parseCommitFiles(result.value.stdout)) : result;
};

/**
 * hunk 하나의 패치 (순수 함수): -U0 hunk를 git apply --unidiff-zero가 받는 꼴로
 */
export const hunkPatch = (path: ProjectPath, hunk: Hunk): string =>
  [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`,
    ...hunk.lines.map((line) => `${line.type === "add" ? "+" : line.type === "del" ? "-" : " "}${line.text}`),
    "",
  ].join("\n");

/**
 * hunk 하나만 stage (GT-15, 목업 08 "이 hunk stage"): 작업 트리의 그 변경만 인덱스에 (git apply --cached)
 * Claude의 여러 변경 중 일부만 커밋할 때. 패치는 임시 파일로 넘김 (stdin 없음)
 */
// hunk 패치를 임시 파일로 넘겨 git apply (stdin 없음)
const applyHunk = async (
  root: string,
  command: GitCommandName,
  path: ProjectPath,
  hunk: Hunk,
  flags: readonly string[],
): GitResult<Record<string, never>> => {
  const dir = await mkdtemp(join(tmpdir(), "ade-hunk-"));
  const file = join(dir, "hunk.patch");
  await writeFile(file, hunkPatch(path, hunk), "utf8");
  const result = await run(command, root, ["apply", ...flags, "--unidiff-zero", "--whitespace=nowarn", file]);
  await rm(dir, { recursive: true, force: true });
  return result.ok ? ok({}) : result;
};

export const gitStageHunk = (root: string, path: ProjectPath, hunk: Hunk): GitResult<Record<string, never>> =>
  applyHunk(root, "stage", path, hunk, ["--cached"]);

/**
 * hunk 하나만 되돌리기 (GT-15 "되돌리기", R3 확인 뒤): 작업 트리의 그 변경을 stage된 내용으로 (git apply -R)
 */
export const gitRevertHunk = (root: string, path: ProjectPath, hunk: Hunk): GitResult<Record<string, never>> =>
  applyHunk(root, "discard", path, hunk, ["-R"]);
