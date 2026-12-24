import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import watcher from "@parcel/watcher";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { FsChange, FsChangeType } from "#shared/domain/fs-events.mts";
import { coalesce } from "./coalesce.mts";
import { createCoalescedRunner } from "./coalesced-runner.mts";

export type WatcherDeps = {
  readonly subscribe: typeof watcher.subscribe;
  readonly pollIntervalMs: number;
  // 네이티브 이벤트 묶음 간격
  readonly batchMs: number;
  // 개발용 강제 폴링 (ADE_WATCH_POLLING=1)
  readonly forcePolling: boolean;
  // 무시 폴더 재조회 사이 최소 간격 (빌드 중 반복 조회 방지)
  readonly ignoreRefreshGapMs: number;
  // 이벤트 유실 시 전체 다시 확인 사이 최소 간격 (유실이 연달아 와도 다시 확인이 폭주하지 않게)
  readonly rescanGapMs: number;
};

export type PollTargets = { readonly dirs: readonly ProjectPath[]; readonly files: readonly ProjectPath[] };

export type WatcherOptions = {
  readonly onChanges: (changes: readonly FsChange[]) => void;
  readonly onMode: (mode: "native" | "polling", reason?: string) => void;
  readonly onGitChange: (change: GitChange) => void;
  // 이벤트가 유실돼 무엇이 바뀌었는지 모름 → 전체 다시 확인
  readonly onRescan: () => void;
  // 폴링 대상: 트리에서 펼친 폴더 + 열린 파일 (1만 파일 전체를 stat하지 않음)
  readonly pollTargets: () => PollTargets;
  // git 무시 규칙에 걸리는 폴더: 네이티브 감시에서 빼고, 탐색기에서 펼친 것만 폴링 (없으면 기본 제외만)
  readonly ignoredDirs?: () => Promise<readonly ProjectPath[]>;
};

const DEFAULT_DEPS: WatcherDeps = {
  subscribe: watcher.subscribe,
  pollIntervalMs: 2000,
  batchMs: 100,
  forcePolling: false,
  ignoreRefreshGapMs: 2000,
  rescanGapMs: 1000,
};

// 네이티브 감시에서 항상 제외 (대량 변경·무의미한 내부 파일)
// 글롭은 경로 자체에만 맞으므로 하위까지 막으려면 "/**" 필요 (저장소가 아니어도 중첩 node_modules 제외)
const NATIVE_IGNORE = ["node_modules", "**/node_modules/**", ".git/objects", ".git/logs", ".git/lfs"];

// 한 묶음 변경이 이 이상이면 빌드·설치로 보고 무시 폴더를 다시 조회 (새로 생긴 dist/ 등, --ignored는 없는 폴더를 모름)
const BURST_SIZE = 100;

// FSEvents가 이벤트를 버렸다는 오류 (@parcel/watcher: "... must be re-scanned."): 감시는 계속 살아 있음
export const isDropError = (error: Error): boolean => /re-scanned|dropped|too many events/i.test(error.message);

// 무시 규칙 파일
const isIgnoreRulePath = (path: string): boolean =>
  path === ".gitignore" || path.endsWith("/.gitignore") || path === ".git/info/exclude";

// 경로가 폴더 목록 중 하나이거나 그 아래인지
const isUnder = (dirs: readonly ProjectPath[], path: ProjectPath): boolean =>
  dirs.some((dir) => path === dir || path.startsWith(`${dir}/`));

// .git 안에서 무엇이 바뀌었는지: HEAD·refs(커밋 이력·브랜치)와 인덱스(stage 상태)
export type GitChange = { readonly head: boolean; readonly index: boolean };

/**
 * 변경 묶음에서 Git 상태 변화를 가려냄
 * @returns Git 상태와 무관하면 null
 */
export const gitChangeOf = (changes: readonly FsChange[]): GitChange | null => {
  const head = changes.some(({ path }) => path === ".git/HEAD" || path.startsWith(".git/refs/"));
  const index = changes.some(({ path }) => path === ".git/index");
  return head || index ? { head, index } : null;
};

// 폴링 때 항상 보는 Git 대상
const GIT_POLL_TARGETS: PollTargets = {
  dirs: [".git/refs/heads" as ProjectPath],
  files: [".git/HEAD" as ProjectPath, ".git/index" as ProjectPath],
};

// 실제 git 폴더: 워크트리는 .git이 파일이라 HEAD·index는 gitDir(<저장소>/.git/worktrees/<이름>), refs는 공용 폴더에
export type GitLayout = { readonly gitDir: string; readonly commonDir: string; readonly linked: boolean };

// 심볼릭 링크를 푼 경로 (네이티브 이벤트 경로와 맞추려고, 없으면 그대로)
const realOrSelf = (path: string): Promise<string> => realpath(path).catch(() => path);

/**
 * 루트의 git 폴더 배치 읽기 (git이 하듯 .git 파일의 gitdir:와 그 안의 commondir 파일을 따라감)
 * @returns 일반 저장소·저장소 아님은 <루트>/.git, linked: false
 */
export const readGitLayout = async (root: string): Promise<GitLayout> => {
  const plain: GitLayout = { gitDir: join(root, ".git"), commonDir: join(root, ".git"), linked: false };
  const info = await lstat(plain.gitDir).catch(() => null);
  const text = info?.isFile() ? await readFile(plain.gitDir, "utf8").catch(() => "") : "";
  const target = /^gitdir:\s*(.+)$/m.exec(text)?.[1]?.trim();
  const gitDir = target ? await realOrSelf(resolve(root, target)) : null;
  const common = gitDir ? await readFile(join(gitDir, "commondir"), "utf8").catch(() => null) : null;
  const commonDir = gitDir && common ? await realOrSelf(resolve(gitDir, common.trim())) : gitDir;
  return gitDir && commonDir ? { gitDir, commonDir, linked: true } : plain;
};

// 경로가 폴더 자신이거나 그 아래인지 (절대 경로)
const isInside = (dir: string, path: string): boolean => path === dir || path.startsWith(`${dir}${sep}`);

// 가상 경로(.git/HEAD·.git/index·.git/refs/...) → 실제 파일 위치 (일반 저장소는 <루트>/<경로> 그대로)
const locatorOf =
  (root: string, layout: GitLayout) =>
  (path: ProjectPath): string =>
    path === ".git/HEAD" || path === ".git/index"
      ? join(layout.gitDir, path.slice(".git/".length))
      : path === ".git/refs" || path.startsWith(".git/refs/")
        ? join(layout.commonDir, path.slice(".git/".length))
        : join(root, path);

/**
 * 워크트리 git 폴더 이벤트 경로 → 가상 경로 (gitChangeOf가 일반 저장소와 같게 판정)
 * @returns HEAD·index·refs와 무관하면 null (다른 워크트리의 HEAD·index 포함)
 */
export const gitPathOf = (layout: GitLayout, absolute: string): ProjectPath | null => {
  const refs = join(layout.commonDir, "refs");
  const own =
    absolute === join(layout.gitDir, "HEAD") || absolute === join(layout.gitDir, "index")
      ? `.git/${relative(layout.gitDir, absolute)}`
      : null;
  const ref = isInside(refs, absolute) ? `.git/${relative(layout.commonDir, absolute).split(sep).join("/")}` : null;
  return (own ?? ref) as ProjectPath | null;
};

// 워크트리 git 폴더 네이티브 감시에서 제외 (objects·logs는 공용 폴더 기준)
const GIT_DIR_IGNORE = ["objects", "logs", "lfs", "worktrees/*/logs/**"];

// 워크트리일 때 따로 감시할 git 폴더: 공용 폴더 + 그 밖에 있는 gitDir (일반 저장소는 루트 감시가 봄)
const gitWatchDirs = (layout: GitLayout): readonly string[] =>
  !layout.linked
    ? []
    : isInside(layout.commonDir, layout.gitDir)
      ? [layout.commonDir]
      : [layout.commonDir, layout.gitDir];

// 절대 경로 → 루트 기준 POSIX 경로
const toProjectPath = (root: string, absolute: string): ProjectPath =>
  relative(root, absolute).split(sep).join("/") as ProjectPath;

// 변경을 파일 변경과 Git 변경으로 나눠 전달
// 루트 자신("")은 트리 항목이 아니므로 제외 (FSEvents는 직전에 만든 루트를 create로 보고하기도 함)
const dispatchChanges = (changes: readonly FsChange[], options: WatcherOptions): void => {
  const files = changes.filter(({ path }) => path !== "" && path !== ".git" && !path.startsWith(".git/"));
  const gitChange = gitChangeOf(changes);
  files.length > 0 && options.onChanges(files);
  gitChange && options.onGitChange(gitChange);
};

// 대상 하나의 스냅숏: 경로 → "mtime:size" (없으면 빈 맵)
type Snapshot = ReadonlyMap<string, ReadonlyMap<ProjectPath, string>>;

// 경로 → 실제 위치 (워크트리의 .git 가상 경로를 실제 git 폴더로)
type Locate = (path: ProjectPath) => string;

const signature = async (locate: Locate, path: ProjectPath): Promise<string | null> =>
  lstat(locate(path)).then(
    (info) => `${info.mtimeMs}:${info.size}`,
    () => null,
  );

const snapshotDir = async (locate: Locate, dir: ProjectPath): Promise<ReadonlyMap<ProjectPath, string>> => {
  const names = await readdir(locate(dir)).catch(() => [] as string[]);
  const entries = await Promise.all(
    names.map(async (name) => {
      const path = (dir ? `${dir}/${name}` : name) as ProjectPath;
      return [path, await signature(locate, path)] as const;
    }),
  );
  return new Map(entries.filter((entry): entry is readonly [ProjectPath, string] => entry[1] !== null));
};

const snapshotFile = async (locate: Locate, file: ProjectPath): Promise<ReadonlyMap<ProjectPath, string>> => {
  const value = await signature(locate, file);
  return new Map(value === null ? [] : [[file, value]]);
};

// withGit: 폴링 모드는 .git 상태 파일도 봄 (네이티브 모드는 네이티브가 봄)
const takeSnapshot = async (locate: Locate, targets: PollTargets, withGit: boolean): Promise<Snapshot> => {
  const git = withGit ? GIT_POLL_TARGETS : { dirs: [], files: [] };
  const dirs = [...new Set([...targets.dirs, ...git.dirs])];
  const files = [...new Set([...targets.files, ...git.files])];
  const entries = await Promise.all([
    ...dirs.map(async (dir) => [`dir:${dir}`, await snapshotDir(locate, dir)] as const),
    ...files.map(async (file) => [`file:${file}`, await snapshotFile(locate, file)] as const),
  ]);
  return new Map(entries);
};

// 두 스냅숏 비교: 양쪽에 모두 있는 대상만 (새로 펼친 폴더의 기존 파일을 create로 오인하지 않음)
export const diffSnapshots = (before: Snapshot, after: Snapshot): readonly FsChange[] =>
  [...after].flatMap(([target, next]) => {
    const prev = before.get(target);
    const change = (type: FsChangeType, path: ProjectPath): FsChange => ({ type, path });
    return !prev
      ? []
      : [
          ...[...next].flatMap(([path, sig]) =>
            prev.has(path) ? (prev.get(path) === sig ? [] : [change("update", path)]) : [change("create", path)],
          ),
          ...[...prev.keys()].filter((path) => !next.has(path)).map((path) => change("delete", path)),
        ];
  });

export type WatcherHandle = {
  readonly stop: () => Promise<void>;
  // 폴링 대상이 될 폴더의 기준 스냅숏을 지금 잡음 (fs.list 직전 호출: 펼친 직후 생긴 파일을 놓치지 않음)
  readonly track: (dir: ProjectPath) => Promise<void>;
};

/**
 * 프로젝트 파일 감시: 네이티브(@parcel/watcher) 실패 시 폴링으로 전환 (FM-03, RF1, K2)
 * git 무시 폴더는 네이티브에서 빼서 빌드·설치 이벤트 폭주가 git 조회로 번지지 않게 함
 * @param root - 프로젝트 루트 실제 경로
 * @returns 중지·폴더 추적 핸들
 */
export const startWatcher = async (
  root: string,
  options: WatcherOptions,
  overrides: Partial<WatcherDeps> = {},
): Promise<WatcherHandle> => {
  const deps = { ...DEFAULT_DEPS, ...overrides };
  const layout = await readGitLayout(root);
  const locate = locatorOf(root, layout);
  const state: {
    mode: "native" | "polling" | "stopped";
    // 묶음 버퍼: 지역 가변 누적 (ADR 0002, 대량 변경 중 이벤트마다 전체 복사하지 않게)
    buffer: FsChange[];
    flushTimer: ReturnType<typeof setTimeout> | undefined;
    pollTimer: ReturnType<typeof setInterval> | undefined;
    polling: boolean;
    snapshot: Snapshot;
    subscription: { unsubscribe: () => Promise<void> } | null;
    // 워크트리의 git 폴더 감시 (루트 밖이라 루트 감시가 못 봄)
    gitSubscriptions: readonly { unsubscribe: () => Promise<void> }[];
    ignored: readonly ProjectPath[];
  } = {
    mode: "native",
    buffer: [],
    flushTimer: undefined,
    pollTimer: undefined,
    polling: false,
    snapshot: new Map(),
    subscription: null,
    gitSubscriptions: [],
    ignored: [],
  };

  // git 폴더 감시 해제
  const dropGitSubscriptions = (): Promise<unknown> => {
    const subscriptions = state.gitSubscriptions;
    state.gitSubscriptions = [];
    return Promise.all(subscriptions.map((sub) => sub.unsubscribe().catch(() => undefined)));
  };

  // 지금 폴링할 대상: 폴링 모드는 전부, 네이티브 모드는 펼친 무시 폴더만 (네이티브가 보지 않으므로)
  const currentTargets = (): PollTargets => {
    const targets = options.pollTargets();
    return state.mode === "polling"
      ? targets
      : { dirs: targets.dirs.filter((dir) => isUnder(state.ignored, dir)), files: [] };
  };

  const nativeIgnore = (): string[] => [...NATIVE_IGNORE, ...state.ignored.map((dir) => join(root, dir))];

  // 무시 폴더 목록 갱신: 바뀌었으면 새 목록으로 구독한 뒤 이전 구독 해제 (사이 이벤트를 놓치지 않게)
  const refreshIgnored = async (): Promise<void> => {
    // 중지 뒤 예약된 조회는 git을 실행하지 않음
    const listed = state.mode === "stopped" ? null : await options.ignoredDirs?.().catch(() => null);
    const next = [...(listed ?? state.ignored)].sort();
    const changed = next.join("\0") !== state.ignored.join("\0");
    state.ignored = next;
    const resubscribe = changed && state.mode === "native";
    const fresh = resubscribe
      ? await deps.subscribe(root, onNative, { ignore: nativeIgnore() }).catch(() => null)
      : null;
    const previous = fresh ? state.subscription : null;
    // 기다리는 사이 중지·폴링 전환됐으면 새 구독은 버림
    const keep = fresh !== null && state.mode === "native";
    keep && (state.subscription = fresh);
    void (keep ? previous : fresh)?.unsubscribe().catch(() => undefined);
  };
  const ignoreRefresh = createCoalescedRunner(refreshIgnored, { minGapMs: deps.ignoreRefreshGapMs });
  const rescan = createCoalescedRunner(async () => void (state.mode === "native" && options.onRescan()), {
    minGapMs: deps.rescanGapMs,
  });

  // 묶음 전달
  const flush = (): void => {
    const changes = coalesce(state.buffer);
    state.buffer = [];
    state.flushTimer = undefined;
    dispatchChanges(changes, options);
    const refresh =
      options.ignoredDirs !== undefined &&
      (changes.length >= BURST_SIZE || changes.some(({ path }) => isIgnoreRulePath(path)));
    refresh && void ignoreRefresh.request();
  };

  // 폴링 한 번: 이전 스냅숏과 비교 (겹쳐 실행하지 않음)
  // 이번에 보지 않은 대상의 기준은 남김 (모드가 바뀌어 다시 볼 때 그 사이 변경을 알림)
  const pollOnce = async (): Promise<void> => {
    state.polling = true;
    const next = await takeSnapshot(locate, currentTargets(), state.mode === "polling");
    const changes = diffSnapshots(state.snapshot, next);
    state.snapshot = new Map([...state.snapshot, ...next]);
    state.polling = false;
    state.mode !== "stopped" && dispatchChanges(changes, options);
  };

  const startPolling = async (reason: string): Promise<void> => {
    state.mode = "polling";
    options.onMode("polling", reason);
    void state.subscription?.unsubscribe().catch(() => undefined);
    state.subscription = null;
    void dropGitSubscriptions();
    state.snapshot = new Map([...state.snapshot, ...(await takeSnapshot(locate, options.pollTargets(), true))]);
  };

  // 변경을 묶음 버퍼에 추가
  const enqueue = (changes: readonly FsChange[]): void => {
    // push(...changes)는 수십만 건이면 인자 수 한도를 넘으므로 하나씩
    changes.forEach((change) => state.buffer.push(change));
    changes.length > 0 && (state.flushTimer ??= setTimeout(flush, deps.batchMs));
  };

  // 이벤트 유실: 감시는 유지하고 전체 다시 확인 (폴링으로 바꾸면 펼치지 않은 폴더 변경을 놓침)
  // 유실은 대량 변경 중에 생기므로 새로 생긴 무시 폴더도 다시 조회
  const onDropped = (): void => {
    void rescan.request();
    options.ignoredDirs && void ignoreRefresh.request();
  };

  // 네이티브 이벤트 수신: 유실은 다시 확인, 그 밖의 오류(EMFILE 등)는 폴링으로 전환
  const onNative = (error: Error | null, events: readonly watcher.Event[]): void => {
    const active = state.mode === "native";
    const next = !error
      ? () => enqueue(events.map((event) => ({ type: event.type, path: toProjectPath(root, event.path) })))
      : isDropError(error)
        ? onDropped
        : () => void startPolling(error.message);
    active && next();
  };

  // 워크트리 git 폴더 이벤트: 가상 경로로 바꿔 같은 묶음에 (유실은 무엇이 바뀌었는지 모르니 둘 다 바뀐 것으로)
  const onGitNative = (error: Error | null, events: readonly watcher.Event[]): void => {
    const active = state.mode === "native";
    const next = !error
      ? () =>
          enqueue(
            events.flatMap((event) => {
              const path = gitPathOf(layout, event.path);
              return path ? [{ type: event.type, path }] : [];
            }),
          )
      : isDropError(error)
        ? () => options.onGitChange({ head: true, index: true })
        : () => void startPolling(error.message);
    active && next();
  };

  // 워크트리 git 폴더 구독: 하나라도 실패하면 오류 (폴링으로 전환)
  const subscribeGitDirs = async (): Promise<Error | null> => {
    const results = await Promise.all(
      gitWatchDirs(layout).map((dir) =>
        deps
          .subscribe(dir, onGitNative, { ignore: GIT_DIR_IGNORE })
          .catch((error: unknown) => (error instanceof Error ? error : new Error(String(error)))),
      ),
    );
    const failed = results.find((result): result is Error => result instanceof Error);
    const subscribed = results.filter((result): result is watcher.AsyncSubscription => !(result instanceof Error));
    // 기다리는 사이 폴링 전환·중지됐으면 버림
    const keep = state.mode === "native";
    keep
      ? (state.gitSubscriptions = subscribed)
      : subscribed.forEach((sub) => void sub.unsubscribe().catch(() => undefined));
    return failed ?? null;
  };

  // 폴링 타이머는 모드와 관계없이 하나 (네이티브 모드는 펼친 무시 폴더만, 없으면 할 일 없음)
  state.pollTimer = setInterval(() => void (state.polling || pollOnce()), deps.pollIntervalMs);

  const subscribed = deps.forcePolling
    ? null
    : await deps.subscribe(root, onNative, { ignore: nativeIgnore() }).catch((error: unknown) => {
        state.mode = "polling";
        return error instanceof Error ? error : new Error(String(error));
      });

  const rootOk = subscribed !== null && !(subscribed instanceof Error);
  state.subscription = rootOk ? subscribed : null;
  const gitFailed = rootOk ? await subscribeGitDirs() : null;
  const nativeOk = rootOk && gitFailed === null;
  const reason = subscribed instanceof Error ? subscribed.message : (gitFailed?.message ?? "ADE_WATCH_POLLING");
  nativeOk ? options.onMode("native") : await startPolling(reason);
  // 기동을 늦추지 않도록 무시 폴더 조회는 구독 뒤에 (그 전까지는 기본 제외만)
  options.ignoredDirs && void ignoreRefresh.request();

  return {
    stop: async () => {
      state.mode = "stopped";
      clearTimeout(state.flushTimer);
      clearInterval(state.pollTimer);
      await Promise.all([state.subscription?.unsubscribe().catch(() => undefined), dropGitSubscriptions()]);
    },
    // 네이티브 모드는 무시 폴더만 기준이 필요 (나머지는 네이티브가 감시)
    track: async (dir) => {
      const target = `dir:${dir}`;
      const polled = state.mode === "polling" || isUnder(state.ignored, dir);
      const needed = polled && !state.snapshot.has(target);
      const entries = needed ? await snapshotDir(locate, dir) : null;
      entries && (state.snapshot = new Map([...state.snapshot, [target, entries]]));
    },
  };
};
