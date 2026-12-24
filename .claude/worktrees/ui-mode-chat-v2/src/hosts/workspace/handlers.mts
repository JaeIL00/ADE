import { realpath, stat } from "node:fs/promises";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { Hunk } from "#shared/domain/git.mts";
import { type IpcError, type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import type { WatcherStatus, WorkspaceEvent } from "#shared/domain/fs-events.mts";
import { isExternalPath } from "#shared/domain/fs.mts";
import type { WorkspaceCommands } from "#shared/ipc/workspace.contract.mts";
import { err, ok } from "#shared/result.mts";
import type { Handlers } from "../rpc/server.mts";
import { rankPaths, withDirs } from "#shared/domain/file-search.mts";
import { listProjectFiles } from "./file-index.mts";
import { searchCode } from "./code-search.mts";
import { type CoalescedRunner, createCoalescedRunner } from "./coalesced-runner.mts";
import { createEntry, importEntry, listDir, moveEntry, readFile, writeFile } from "./fs.mts";
import {
  gitBlame,
  gitCommit,
  gitDiff,
  gitDiffStat,
  gitLineStat,
  gitDiscard,
  gitInit,
  gitLog,
  gitAuthoredLines,
  gitPull,
  gitPublishTarget,
  gitPush,
  gitBranches,
  gitCommitFiles,
  gitStageHunk,
  gitRevertHunk,
  gitCreateBranch,
  gitSwitch,
  gitHunks,
  gitStagedDiff,
  gitShow,
  gitStage,
  gitUnstage,
} from "./git/commands.mts";
import { gitStatus } from "./git/status.mts";
import { listIgnoredDirs } from "./git/ignored.mts";
import { inspectTrust } from "./trust.mts";
import { claudeConfigDirOf, editRuleFile, listRuleFiles } from "./permission-rules.mts";
import { appendMemoryFile, projectMemoryTracked } from "./memory.mts";
import type { MemoryScope } from "#shared/domain/memory.mts";
import type { RuleEdit } from "#shared/domain/permission-rules.mts";
import type { WatcherHandle, startWatcher } from "./watcher.mts";
import { commentPr, lookupPr, mergePr } from "./pr.mts";
import { gitShipInfo } from "./git/ship.mts";
import { gitRevertsSince, gitTaskState } from "./git/task-state.mts";
import { runChecks } from "./checks.mts";
import { gitCompare } from "./git/compare.mts";
import { preparePr } from "./pr-context.mts";
import type { DiagnosticsService } from "./diagnostics/service.mts";

// Host 안의 열린 프로젝트 상태 (Host 하나 = 창 하나 = 프로젝트 하나)
export type WorkspaceState = {
  root: string | null;
  // 폴링 대상: 목록을 요청한 폴더(펼친 폴더), 읽은 파일(열린 파일)
  readonly dirs: Set<ProjectPath>;
  readonly files: Set<ProjectPath>;
  watcher: WatcherHandle | null;
  // @ 멘션 검색용 파일 목록 캐시 (파일 생성·삭제 시 비움)
  fileIndex: Promise<readonly string[]> | null;
  // git 조회기: 동시 1개·쉼 두고 실행 (루트가 바뀌면 새로 만듦)
  git: GitRunners | null;
  // 파일 감시 모드 (watcher.status)
  watcherStatus: WatcherStatus;
};

type GitStatusResult = Awaited<ReturnType<typeof gitStatus>>;
type GitHunksResult = Awaited<ReturnType<typeof gitHunks>>;
type GitBlameResult = Awaited<ReturnType<typeof gitBlame>>;
type PrLookupResult = Awaited<ReturnType<typeof lookupPr>>;

// status·PR 조회는 저장소 하나, hunk·blame은 파일별 (다른 파일끼리는 막지 않음)
type GitRunners = {
  readonly root: string;
  readonly status: CoalescedRunner<GitStatusResult>;
  readonly lineStat: CoalescedRunner<Awaited<ReturnType<typeof gitLineStat>>>;
  readonly hunks: Map<ProjectPath, CoalescedRunner<GitHunksResult>>;
  readonly blame: Map<ProjectPath, CoalescedRunner<GitBlameResult>>;
  // 마지막 요청의 Gitea 도메인으로 조회 (설정이 바뀌면 다음 회차부터 반영)
  readonly pr: { domains: readonly string[]; readonly runner: CoalescedRunner<PrLookupResult> };
};

// PR 조회는 CLI가 네트워크를 타므로 쉼을 길게
const PR_LOOKUP_GAP_MS = 2_000;

export const createWorkspaceState = (root: string | null = null): WorkspaceState => ({
  root,
  dirs: new Set(),
  files: new Set(),
  watcher: null,
  fileIndex: null,
  git: null,
  watcherStatus: { mode: "native" },
});

const createGitRunners = (root: string): GitRunners => {
  const pr: GitRunners["pr"] = {
    domains: [],
    runner: createCoalescedRunner(() => lookupPr(root, pr.domains), { minGapMs: PR_LOOKUP_GAP_MS }),
  };
  return {
    root,
    status: createCoalescedRunner(() => gitStatus(root)),
    lineStat: createCoalescedRunner(() => gitLineStat(root)),
    hunks: new Map(),
    blame: new Map(),
    pr,
  };
};

// 루트의 git 조회기 (없거나 다른 루트면 새로 만듦)
const gitRunners = (state: WorkspaceState, root: string): GitRunners =>
  state.git?.root === root ? state.git : (state.git = createGitRunners(root));

// 파일별 조회기 (처음 요청할 때 만듦, 열었던 파일 수만큼만)
const pathRunner = <T,>(
  runners: Map<ProjectPath, CoalescedRunner<T>>,
  path: ProjectPath,
  run: () => Promise<T>,
): CoalescedRunner<T> => {
  const existing = runners.get(path);
  const runner = existing ?? createCoalescedRunner(run);
  existing ?? runners.set(path, runner);
  return runner;
};

// 진단 서비스 중 핸들러가 쓰는 부분
export type WorkspaceDiagnostics = Pick<
  DiagnosticsService,
  | "status"
  | "setRoot"
  | "openFile"
  | "changeFile"
  | "closeFile"
  | "filesChanged"
  | "restart"
  | "setAutoRestart"
  | "log"
  | "definition"
>;

export type WorkspaceDeps = {
  readonly emit: (event: WorkspaceEvent) => void;
  readonly startWatcher: typeof startWatcher;
  readonly diagnostics?: WorkspaceDiagnostics;
};

// 테스트 기본값: 이벤트·감시 없음
const NOOP_DEPS: WorkspaceDeps = {
  emit: () => undefined,
  startWatcher: async () => ({ stop: async () => undefined, track: async () => undefined }),
};

// 상태별 감시 작업 차례 (열기·재시작·뒤로 감·다시 보임이 겹쳐도 감시기를 버리지 않게)
const watchChains = new WeakMap<WorkspaceState, Promise<void>>();

// 앞 감시 작업이 끝난 뒤 실행 (앞 작업이 실패해도 이어감)
const serialWatch = (state: WorkspaceState, task: () => Promise<void>): Promise<void> => {
  const next = (watchChains.get(state) ?? Promise.resolve()).then(task, task);
  watchChains.set(state, next);
  return next;
};

// 감시 멈춤 (뒤에 있는 작업 공간)
export const stopWatching = (state: WorkspaceState): Promise<void> =>
  serialWatch(state, async () => {
    await state.watcher?.stop();
    state.watcher = null;
  });

// 감시 (재)시작: 이전 감시는 중지 (폴링 대상은 그대로 둠)
export const startWatching = (state: WorkspaceState, root: string, deps: WorkspaceDeps): Promise<void> =>
  serialWatch(state, () => replaceWatcher(state, root, deps));

const replaceWatcher = async (state: WorkspaceState, root: string, deps: WorkspaceDeps): Promise<void> => {
  await state.watcher?.stop();
  state.fileIndex = null;
  state.watcher = await deps.startWatcher(root, {
    onChanges: (changes) => {
      changes.some((change) => change.type !== "update") && (state.fileIndex = null);
      deps.emit({ type: "fs.changed", changes });
      deps.diagnostics?.filesChanged(changes);
    },
    onMode: (mode, reason) => {
      state.watcherStatus = { mode, ...(reason ? { reason } : {}) };
      // 폴링은 펼치지 않은 폴더 변경을 못 보므로 원인을 앱 로그에 남김
      mode === "polling" && console.warn(`[workspace-host] 파일 감시 폴링으로 전환: ${reason ?? "알 수 없음"}`);
      deps.emit({ type: "watcher.mode", mode, ...(reason ? { reason } : {}) });
    },
    onRescan: () => {
      console.warn("[workspace-host] 파일 감시 이벤트 유실 → 전체 다시 확인");
      state.fileIndex = null;
      deps.emit({ type: "fs.rescan" });
    },
    onGitChange: (change) => deps.emit({ type: "git.changed", ...change }),
    pollTargets: () => ({ dirs: [...state.dirs], files: [...state.files] }),
    ignoredDirs: () => listIgnoredDirs(root),
  });
};

// 새 프로젝트 감시: 이전 프로젝트의 폴링 대상은 비움
const restartWatcher = async (state: WorkspaceState, root: string, deps: WorkspaceDeps): Promise<void> => {
  state.dirs.clear();
  state.files.clear();
  state.dirs.add("" as ProjectPath);
  await startWatching(state, root, deps);
};

type DomainHandlers = Omit<Handlers<WorkspaceCommands>, "host.ping">;

const noWorkspace: IpcError = ipcError("NO_WORKSPACE", "열린 프로젝트가 없습니다. 먼저 폴더를 여세요.");

// 열린 프로젝트가 있을 때만 실행
const withRoot =
  <I, T>(state: WorkspaceState, run: (root: string, input: I) => Promise<IpcResult<T>>) =>
  (input: I): Promise<IpcResult<T>> =>
    state.root === null ? Promise.resolve(err(noWorkspace)) : run(state.root, input);

// 폴더면 실제 경로, 아니면 null
const realDirOrNull = async (path: string): Promise<string | null> => {
  const real = await realpath(path).catch(() => null);
  const info = real ? await stat(real).catch(() => null) : null;
  return info?.isDirectory() ? real : null;
};

/**
 * Workspace 도메인 명령 핸들러
 * @param state - 열린 프로젝트 상태 (workspace.open이 갱신)
 */
export const createWorkspaceHandlers = (state: WorkspaceState, deps: WorkspaceDeps = NOOP_DEPS): DomainHandlers => ({
  "workspace.open": async ({ root }) => {
    const real = await realDirOrNull(root);
    real && (state.root = real);
    real && (await restartWatcher(state, real, deps));
    // TS 서버 기동은 기다리지 않음 (상태는 ts.status 이벤트)
    real && void deps.diagnostics?.setRoot(real);
    return real
      ? ok({ root: real, trust: await inspectTrust(real) })
      : err(ipcError("FILE_NOT_FOUND", `폴더를 열 수 없습니다: ${root}`));
  },
  // 목록 전에 폴링 기준을 잡아 목록 직후 생긴 파일도 변경으로 알림
  "fs.list": withRoot(state, async (root, { dir }: { dir: ProjectPath }) => {
    await state.watcher?.track(dir);
    state.dirs.add(dir);
    return listDir(root, dir);
  }),
  "watcher.status": withRoot(state, async () => ok(state.watcherStatus)),
  // 같은 프로젝트의 감시만 다시 시작: 펼친 폴더·열린 파일은 유지, 멈춘 사이 변경은 전체 다시 확인으로
  "watcher.restart": withRoot(state, async (root) => {
    await startWatching(state, root, deps);
    deps.emit({ type: "fs.rescan" });
    return ok(state.watcherStatus);
  }),
  "fs.search": withRoot(
    state,
    async (root, { query, limit, dirs = false }: { query: string; limit: number; dirs?: boolean | undefined }) => {
      const files = await (state.fileIndex ??= listProjectFiles(root));
      return ok(rankPaths(dirs ? withDirs(files) : files, query, limit) as readonly ProjectPath[]);
    },
  ),
  "fs.grep": withRoot(state, async (root, { query, caseSensitive }: { query: string; caseSensitive: boolean }) => {
    const files = await (state.fileIndex ??= listProjectFiles(root));
    return ok(await searchCode(root, files, query, caseSensitive));
  }),
  "fs.readFile": withRoot(state, (root, { path }: { path: ProjectPath }) => {
    // 프로젝트 밖 파일은 이 프로젝트의 감시 대상이 아님
    !isExternalPath(path) && state.files.add(path);
    return readFile(root, path);
  }),
  // 감시 이벤트보다 먼저 검색 캐시를 비움 (만든 직후 @ 검색에 보이도록)
  "fs.create": withRoot(state, (root, { path, type }: { path: ProjectPath; type: "file" | "dir" }) => {
    state.fileIndex = null;
    return createEntry(root, path, type);
  }),
  "fs.move": withRoot(state, (root, { from, to }: { from: ProjectPath; to: ProjectPath }) => {
    state.fileIndex = null;
    return moveEntry(root, from, to);
  }),
  "fs.import": withRoot(state, (root, { from, to }: { from: string; to: ProjectPath }) => {
    state.fileIndex = null;
    return importEntry(root, from, to);
  }),
  // 파일 이벤트마다 요청이 와도 git 프로세스는 동시 1개, 쉼을 두고 실행 (이벤트 폭주 시 과부하 방지)
  "git.status": withRoot(state, (root) => gitRunners(state, root).status.request()),
  "git.lineStat": withRoot(state, (root) => gitRunners(state, root).lineStat.request()),
  "git.stage": withRoot(state, (root, { paths }: { paths: ProjectPath[] }) => gitStage(root, paths)),
  "git.unstage": withRoot(state, (root, { paths }: { paths: ProjectPath[] }) => gitUnstage(root, paths)),
  "pr.prepare": withRoot(state, (root, { base }: { base: string | null }) => preparePr(root, base)),
  "git.stagedDiff": withRoot(state, (root) => gitStagedDiff(root)),
  "git.discard": withRoot(state, (root, { paths, staged }: { paths: ProjectPath[]; staged?: boolean | undefined }) =>
    gitDiscard(root, paths, staged ?? false),
  ),
  "git.diff": withRoot(state, (root, input: { path: ProjectPath; staged: boolean }) =>
    gitDiff(root, input.path, input.staged),
  ),
  "git.diffStat": withRoot(state, (root, { paths }: { paths: ProjectPath[] }) => gitDiffStat(root, paths)),
  "git.commit": withRoot(state, (root, input: { message: string; amend: boolean }) =>
    gitCommit(root, input.message, input.amend),
  ),
  "git.publishTarget": withRoot(state, (root) => gitPublishTarget(root)),
  "git.compare": withRoot(state, (root, { target }: { target: string }) => gitCompare(root, target)),
  "git.shipInfo": withRoot(state, (root, { base }: { base: string | null }) => gitShipInfo(root, base)),
  "git.taskState": withRoot(state, (root, { base }: { base: string | null }) => gitTaskState(root, base)),
  "checks.run": withRoot(state, async (root, { commands }: { commands: string[] }) =>
    ok(await runChecks(root, commands)),
  ),
  "git.reverts": withRoot(state, (root, { base, since }: { base: string; since: number }) =>
    gitRevertsSince(root, base, since),
  ),
  "git.push": withRoot(state, (root, { setUpstream }: { setUpstream: boolean }) => gitPush(root, setUpstream)),
  "git.pull": withRoot(state, (root) => gitPull(root)),
  "git.log": withRoot(state, (root, { count }: { count: number }) => gitLog(root, count)),
  "git.authoredLines": withRoot(state, (root, { since }: { since: number }) => gitAuthoredLines(root, since)),
  "permissions.list": withRoot(state, (root) => listRuleFiles(root, claudeConfigDirOf())),
  "permissions.edit": withRoot(state, (root, edit: RuleEdit) => editRuleFile(root, claudeConfigDirOf(), edit)),
  "memory.info": withRoot(state, (root) => projectMemoryTracked(root)),
  "memory.append": withRoot(state, (root, { scope, text }: { scope: MemoryScope; text: string }) =>
    appendMemoryFile(root, claudeConfigDirOf(), scope, text),
  ),
  "git.init": withRoot(state, (root) => gitInit(root)),
  "ts.status": async () => ok(deps.diagnostics?.status() ?? { state: "off" }),
  "ts.openFile": withRoot(state, async (_root, { path, text }: { path: ProjectPath; text: string }) => {
    deps.diagnostics?.openFile(path, text);
    return ok({});
  }),
  "ts.changeFile": withRoot(state, async (_root, { path, text }: { path: ProjectPath; text: string }) => {
    deps.diagnostics?.changeFile(path, text);
    return ok({});
  }),
  "ts.closeFile": withRoot(state, async (_root, { path }: { path: ProjectPath }) => {
    deps.diagnostics?.closeFile(path);
    return ok({});
  }),
  "ts.restart": withRoot(state, async () => ok((await deps.diagnostics?.restart()) ?? { state: "off" as const })),
  "ts.definition": withRoot(
    state,
    async (_root, { path, line, column }: { path: ProjectPath; line: number; column: number }) =>
      ok((await deps.diagnostics?.definition(path, line, column)) ?? []),
  ),
  "ts.log": async () => ok(deps.diagnostics?.log() ?? { lines: [], dropped: 0 }),
  "ts.setOptions": async ({ autoRestart }) => {
    deps.diagnostics?.setAutoRestart(autoRestart);
    return ok({});
  },
  // Git 변경마다 요청이 와도 gh·tea 실행은 동시 1개
  "pr.merge": withRoot(state, (root, { number, method }: { number: number; method: "no-ff" | "squash" }) =>
    mergePr(root, number, method),
  ),
  "pr.comment": withRoot(state, (root, { number, body }: { number: number; body: string }) =>
    commentPr(root, number, body),
  ),
  "pr.lookup": withRoot(state, (root, { giteaDomains }: { giteaDomains: string[] }) => {
    const { pr } = gitRunners(state, root);
    pr.domains = giteaDomains;
    return pr.runner.request();
  }),
  "git.createBranch": withRoot(state, (root, { name }: { name: string }) => gitCreateBranch(root, name)),
  "git.branches": withRoot(state, (root) => gitBranches(root)),
  "git.commitFiles": withRoot(state, (root, { hash }: { hash: string }) => gitCommitFiles(root, hash)),
  "git.stageHunk": withRoot(state, (root, { path, hunk }: { path: ProjectPath; hunk: Hunk }) =>
    gitStageHunk(root, path, hunk),
  ),
  "git.revertHunk": withRoot(state, (root, { path, hunk }: { path: ProjectPath; hunk: Hunk }) =>
    gitRevertHunk(root, path, hunk),
  ),
  "git.switch": withRoot(state, (root, { name, remote }: { name: string; remote: boolean }) =>
    gitSwitch(root, name, remote),
  ),
  // 에이전트가 같은 파일을 연달아 써도 diff는 파일별 동시 1개
  "git.hunks": withRoot(state, (root, { path }: { path: ProjectPath }) =>
    pathRunner(gitRunners(state, root).hunks, path, () => gitHunks(root, path)).request(),
  ),
  // blame은 파일 이력 전체를 훑어 가장 비쌈: 저장·외부 쓰기가 몰려도 파일별 동시 1개
  "git.blame": withRoot(state, (root, { path }: { path: ProjectPath }) =>
    pathRunner(gitRunners(state, root).blame, path, () => gitBlame(root, path)).request(),
  ),
  "git.show": withRoot(state, (root, input: { path: ProjectPath; source: string }) =>
    gitShow(root, input.path, input.source),
  ),
  "fs.writeFile": withRoot(state, (root, input: { path: ProjectPath; text: string; expectedMtimeMs: number | null }) =>
    writeFile(root, input.path, input.text, input.expectedMtimeMs),
  ),
});
