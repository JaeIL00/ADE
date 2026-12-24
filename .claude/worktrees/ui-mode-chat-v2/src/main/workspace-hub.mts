import { randomUUID } from "node:crypto";
import { copyFile, mkdir, realpath, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { WebContents } from "electron";
import { PRIMARY_WORKSPACE_ID, type WorkspaceInfo, nextColorOf } from "#shared/domain/workspace.mts";
import { isExtraChat, workspaceIdOfChat } from "#shared/domain/chat-tabs.mts";
import type { ResourceWorkspace } from "#shared/domain/resources.mts";
import { isValidBranchName } from "#shared/domain/workspace-slug.mts";
import {
  type AgentStatusSummary,
  IDLE_AGENT_STATUS,
  type SetupPhase,
  mergeAgentStatuses,
  needsAttention,
  workspaceStateOf,
} from "#shared/domain/workspace-status.mts";
import {
  type AttentionCandidate,
  nextAttentionOf,
  nthOf,
  previousOf,
  stepOf,
} from "#shared/domain/workspace-switch.mts";
import {
  type PrepareState,
  type WorkspaceRuntime,
  type WorkspaceShip,
  type WorkspacesSnapshot,
  EMPTY_SNAPSHOT,
  appendLog,
  initialPrepare,
  withStep,
} from "#shared/domain/workspace-snapshot.mts";
import { overlapsOf } from "#shared/domain/workspace-overlap.mts";
import {
  EMPTY_QUEUE,
  type TurnQueue,
  drainQueue,
  leaveQueue,
  positionOf,
  requestTurn,
} from "#shared/domain/turn-queue.mts";
import { type Result, err, ok } from "#shared/result.mts";
import { mainCheckoutOf } from "../hosts/workspace/git/worktree.mts";
import { runGit } from "../hosts/workspace/git/run.mts";
import {
  type MergePreview,
  type SyncResult,
  carryChanges,
  headOf,
  mergeIntoBase,
  mergePreview,
  syncWithBase,
} from "../hosts/workspace/git/workspace-sync.mts";
import { claudeProjectsDir, moveSessionTo } from "./session-files.mts";
import type { MainWindows } from "./main-windows.mts";
import { type SetupRun, runSetupScript, workspaceEnvOf } from "./setup-script.mts";
import type { ShellEnv } from "./shell-env.mts";
import type { ConfigStore } from "./store.mts";
import { inheritedTrust } from "./trusted-roots.mts";
import type { CreateInput, CreateStep, StepStatus, WorkspaceRegistry } from "./workspaces.mts";

// 작업 공간 허브 (설계 13.2): 레지스트리·창 화면·Host 상태 요약을 묶어 창마다 하나의 상태로 방송

// 화면이 보고한 값·뒤에서 생긴 값 (Host 상태 요약 제외)
type RuntimeExtra = {
  readonly unseen: boolean;
  readonly setup: SetupPhase | null;
  readonly ship: WorkspaceShip | null;
  readonly queued: number | null;
};

const NO_EXTRA: RuntimeExtra = { unseen: false, setup: null, ship: null, queued: null };

type WindowHub = {
  repo: string | null;
  items: readonly WorkspaceInfo[];
  overview: boolean;
  readonly extras: Map<string, RuntimeExtra>;
  readonly statuses: Map<string, AgentStatusSummary>;
  readonly prepares: Map<string, PrepareState>;
  readonly prompts: Map<string, string>;
  readonly setups: Map<string, SetupRun>;
  // 동시 응답 한도 차례 대기 (설계 8.1)
  turns: TurnQueue;
};

// 주의가 생김 (알림·Toast): 승인·질문·완료·오류
export type AttentionKind = "approval" | "question" | "done" | "error";

type HubDeps = {
  readonly windows: MainWindows;
  readonly registry: WorkspaceRegistry;
  readonly config: ConfigStore;
  readonly shellEnv: Promise<ShellEnv>;
  // 신뢰 해시 (inspectTrust)
  readonly trustHash: (root: string) => Promise<string>;
  // 신뢰 루트가 바뀜 (Host에 다시 알림)
  readonly onTrustChanged: () => void;
  readonly revealPath: (path: string) => void;
  // 뒤에 있는 작업 공간에서 주의가 생김 (P2 알림)
  readonly onAttention?: (
    windowId: number,
    workspace: WorkspaceInfo,
    kind: AttentionKind,
    summary: AgentStatusSummary,
  ) => void;
  // 동시 응답 한도 (설정)
  readonly maxRunning?: () => number;
  readonly now?: () => number;
  readonly newId?: () => string;
};

const fileExists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

// StepStatus → 진행 화면 단계 상태
const prepareStatusOf = (status: StepStatus): PrepareState["steps"][number]["status"] => status;

// ⌘P "다른 곳에 있음" 결과 수
const LOCATE_PER_WORKSPACE = 3;
const LOCATE_TOTAL = 8;
// 들어간 뒤 파일 열기 요청까지 (처음 여는 화면이 프로젝트를 여는 시간)
const OPEN_AFTER_ENTER_MS = 400;

// 설정 로그 전송 간격 (npm ci 출력이 많아도 화면이 버티게)
const LOG_FLUSH_MS = 250;

/**
 * 첫 생성 때 복사 제안 (6.1): gitignore된 .env* 와 .claude/settings.local.json
 */
const copySuggestionsOf = async (repo: string): Promise<readonly string[]> => {
  const ignoredEnv = await runGit(repo, [
    "ls-files",
    "--others",
    "--ignored",
    "--exclude-standard",
    "--directory",
    "--",
    ".env*",
  ]);
  const envFiles = ignoredEnv.ok ? ignoredEnv.value.stdout.split("\n").filter((line) => line.startsWith(".env")) : [];
  const local = (await fileExists(join(repo, ".claude", "settings.local.json"))) ? [".claude/settings.local.json"] : [];
  return [...(envFiles.length > 0 ? [".env*"] : []), ...local];
};

// 설정 스크립트 제안: 잠금 파일에 맞는 설치 명령
const setupSuggestionOf = async (repo: string): Promise<string | null> => {
  const [npm, pnpm, yarn] = await Promise.all(
    ["package-lock.json", "pnpm-lock.yaml", "yarn.lock"].map((file) => fileExists(join(repo, file))),
  );
  return npm ? "npm ci" : pnpm ? "pnpm install --frozen-lockfile" : yarn ? "yarn install --frozen-lockfile" : null;
};

export type WorkspaceHub = ReturnType<typeof createWorkspaceHub>;

/**
 * 작업 공간 허브
 */
export const createWorkspaceHub = ({
  windows,
  registry,
  config,
  shellEnv,
  trustHash,
  onTrustChanged,
  revealPath,
  onAttention = () => undefined,
  maxRunning = () => 4,
  now = Date.now,
  newId = randomUUID,
}: HubDeps) => {
  const hubs = new Map<number, WindowHub>();

  const hubOf = (windowId: number): WindowHub => {
    const existing = hubs.get(windowId);
    const created: WindowHub = existing ?? {
      repo: null,
      items: [],
      overview: false,
      extras: new Map(),
      statuses: new Map(),
      prepares: new Map(),
      prompts: new Map(),
      setups: new Map(),
      turns: EMPTY_QUEUE,
    };
    existing || hubs.set(windowId, created);
    return created;
  };

  const extraOf = (hub: WindowHub, id: string): RuntimeExtra => hub.extras.get(id) ?? NO_EXTRA;
  const patchExtra = (hub: WindowHub, id: string, patch: Partial<RuntimeExtra>): void =>
    void hub.extras.set(id, { ...extraOf(hub, id), ...patch });

  // 레일 순서 (보관·사라진 폴더 제외)
  const railOf = (hub: WindowHub): readonly WorkspaceInfo[] =>
    hub.items.filter((item) => !item.archived && !item.missing);

  const snapshotOf = (windowId: number): WorkspacesSnapshot => {
    const hub = hubs.get(windowId);
    const open = new Set(windows.slotsOf(windowId).map((slot) => slot.workspaceId));
    const overlaps = hub
      ? overlapsOf(
          new Map(
            railOf(hub).flatMap((item) => {
              const ship = extraOf(hub, item.id).ship;
              return ship ? [[item.id, ship.changed] as const] : [];
            }),
          ),
        )
      : new Map();
    return hub && hub.repo
      ? {
          repo: hub.repo,
          activeId: windows.activeOf(windowId) ?? PRIMARY_WORKSPACE_ID,
          history: windows.historyOf(windowId),
          items: hub.items,
          overview: hub.overview,
          runtime: Object.fromEntries(
            hub.items.map((item): [string, WorkspaceRuntime] => {
              const extra = extraOf(hub, item.id);
              return [
                item.id,
                {
                  status: statusOf(hub, item.id),
                  unseen: extra.unseen,
                  setup: extra.setup,
                  ship: extra.ship,
                  open: open.has(item.id),
                  queued: extra.queued,
                  overlaps: overlaps.get(item.id) ?? [],
                },
              ];
            }),
          ),
        }
      : { ...EMPTY_SNAPSHOT, activeId: windows.activeOf(windowId) ?? PRIMARY_WORKSPACE_ID };
  };

  const publish = (windowId: number): void =>
    windows.sendWindow(windowId, { type: "workspaces.changed", snapshot: snapshotOf(windowId) });

  const refresh = async (windowId: number): Promise<void> => {
    const hub = hubOf(windowId);
    const repo = hub.repo;
    const items = repo ? await registry.list(repo) : [];
    // 기다리는 사이 다른 저장소로 바뀌었으면 버림
    hub.repo === repo && (hub.items = [...items, ...provisionalOf(hub, items)]);
    publish(windowId);
  };

  // 만드는 중인 작업 공간 (아직 기록이 없음): 레일에 바로 보이게
  // 실패해도 [닫기]까지 남김 — 화면이 하나라 목록에서 빠지면 들어가 있던 진행 화면(실패 안내)까지 사라져 빈 화면이 됨
  const provisionalOf = (hub: WindowHub, items: readonly WorkspaceInfo[]): readonly WorkspaceInfo[] =>
    [...hub.prepares.values()]
      .filter((prepare) => !items.some((item) => item.id === prepare.id))
      .map((prepare) => ({
        id: prepare.id,
        name: prepare.name,
        path: "",
        branch: prepare.branch,
        base: prepare.base,
        color: nextColorOf(items),
        isPrimary: false,
        archived: false,
        archivedAt: null,
        deleted: false,
        external: false,
        missing: false,
        branchSwitched: false,
        createdAt: prepare.startedAt,
        lastEnteredAt: null,
        firstPrompt: hub.prompts.get(prepare.id) ?? null,
        note: null,
        summary: null,
      }));

  const sendPrepare = (windowId: number, id: string): void => {
    const state = hubs.get(windowId)?.prepares.get(id);
    state && windows.sendWindow(windowId, { type: "workspaces.prepare", state });
  };

  const setPrepare = (windowId: number, id: string, next: (state: PrepareState) => PrepareState): void => {
    const hub = hubOf(windowId);
    const current = hub.prepares.get(id);
    current && hub.prepares.set(id, next(current));
    sendPrepare(windowId, id);
  };

  // 설정 로그는 모아서 보냄
  const pendingFlush = new Set<string>();
  const flushLater = (windowId: number, id: string): void => {
    const key = `${windowId}:${id}`;
    const first = !pendingFlush.has(key);
    first && pendingFlush.add(key);
    first &&
      setTimeout(() => {
        pendingFlush.delete(key);
        sendPrepare(windowId, id);
      }, LOG_FLUSH_MS);
  };

  /**
   * 들어가기 (6.0)
   * @returns 들어갔는지 (보관됨·폴더 없음이면 false)
   */
  const enter = (windowId: number, id: string): boolean => {
    const hub = hubOf(windowId);
    const item = hub.items.find((candidate) => candidate.id === id);
    // 떼어낸 작업 공간처럼 다른 창이 이미 연 폴더면 그 창을 앞으로 (E11)
    const elsewhere = item && !item.isPrimary && item.path !== "" ? windows.focusProject(item.path, windowId) : false;
    const enterable = item !== undefined && !item.archived && !item.missing && (item.isPrimary || item.path !== "");
    const entered = elsewhere
      ? false
      : enterable
        ? windows.enter(windowId, id)
        : hub.prepares.has(id) && windows.enter(windowId, id);
    const closeOverview = entered && hub.overview;
    closeOverview && (hub.overview = false);
    closeOverview && publish(windowId);
    return entered;
  };

  // 다음 주의 후보 (⌥⌘A)
  const attentionCandidates = (hub: WindowHub): readonly AttentionCandidate[] =>
    railOf(hub).map((item) => {
      const extra = extraOf(hub, item.id);
      const status = statusOf(hub, item.id);
      const state = workspaceStateOf({
        status,
        queuedPosition: extra.queued,
        setup: extra.setup,
        unseen: extra.unseen,
      });
      return {
        id: item.id,
        kind:
          state.kind === "approval" || state.kind === "question" || state.kind === "error" || state.kind === "unseen"
            ? state.kind
            : state.kind === "setup" && state.failed
              ? "error"
              : "other",
        since: state.kind === "approval" || state.kind === "question" ? state.since : status.lastTurnEndAt,
      };
    });

  /**
   * 단축키 이동 (10장)
   * @returns 들어간 작업 공간 id (갈 곳이 없으면 null)
   */
  const enterBy = (windowId: number, how: "previous" | "next" | "prev" | "nth" | "attention", n = 1): string | null => {
    const hub = hubOf(windowId);
    const rail = railOf(hub).map((item) => item.id);
    const current = windows.activeOf(windowId) ?? PRIMARY_WORKSPACE_ID;
    const target =
      how === "previous"
        ? previousOf(windows.historyOf(windowId), rail, current)
        : how === "next"
          ? stepOf(rail, current, 1)
          : how === "prev"
            ? stepOf(rail, current, -1)
            : how === "nth"
              ? nthOf(rail, n)
              : nextAttentionOf(attentionCandidates(hub));
    return target && enter(windowId, target) ? target : null;
  };

  // 첫 프롬프트를 보낼 차례 (설정 스크립트가 끝났거나 건너뜀)
  const promptReady = (windowId: number, id: string): void =>
    setPrepare(windowId, id, (state) =>
      state.steps.find((step) => step.step === "prompt")?.status === "skipped"
        ? state
        : withStep(state, "prompt", "running"),
    );

  // 설정 스크립트 실행
  const runSetup = async (windowId: number, id: string, script: string, path: string): Promise<void> => {
    const hub = hubOf(windowId);
    hub.setups.get(id)?.kill();
    const env = await shellEnv;
    const index = railOf(hub).findIndex((item) => item.id === id);
    const name = hub.items.find((item) => item.id === id)?.name ?? id;
    patchExtra(hub, id, { setup: { phase: "running", label: script, exitCode: null } });
    setPrepare(windowId, id, (state) => withStep(state, "setup", "running", script));
    publish(windowId);
    const run = runSetupScript({
      cwd: path,
      script,
      env: { ...env, ...workspaceEnvOf(name, Math.max(index, 0)) },
      onLine: (line) => {
        const current = hub.prepares.get(id);
        current && hub.prepares.set(id, appendLog(current, [line]));
        flushLater(windowId, id);
      },
      onExit: (code) => {
        hub.setups.delete(id);
        const succeeded = code === 0;
        patchExtra(hub, id, { setup: succeeded ? null : { phase: "failed", label: script, exitCode: code } });
        setPrepare(windowId, id, (state) =>
          withStep(
            state,
            "setup",
            succeeded ? "done" : "failed",
            succeeded ? script : `설정 실패 · 종료 코드 ${code ?? "?"}`,
          ),
        );
        succeeded && promptReady(windowId, id);
        publish(windowId);
      },
    });
    hub.setups.set(id, run);
  };

  // 분기 (6.6): 커밋하지 않은 변경 가져오기 · 복제한 대화를 새 폴더로 옮겨 이어서 엶
  const forkInto = async (
    windowId: number,
    id: string,
    fork: { readonly sessionId: string; readonly carryChanges: boolean },
    sourcePath: string,
    path: string,
  ): Promise<void> => {
    const carried = fork.carryChanges
      ? await carryChanges(sourcePath, path, async (from, to) => {
          await mkdir(dirname(to), { recursive: true });
          await copyFile(from, to);
        })
      : null;
    carried &&
      setPrepare(windowId, id, (state) =>
        withStep(
          state,
          "copy",
          carried.ok ? "done" : "warn",
          carried.ok ? `변경 ${carried.value}개 가져옴` : carried.error,
        ),
      );
    const moved = await moveSessionTo(claudeProjectsDir(), sourcePath, fork.sessionId, path);
    moved && setPrepare(windowId, id, (state) => ({ ...state, resume: fork.sessionId }));
  };

  // 폴더가 준비된 뒤: 신뢰 상속 → 프로젝트 열기 → 설정 스크립트 → 첫 프롬프트
  const afterCreated = async (windowId: number, repo: string, id: string, path: string, setupScript: string | null) => {
    const [parentHash, childHash] = await Promise.all([trustHash(repo), trustHash(path)]).catch(() => ["", "x"]);
    const patch = inheritedTrust(config.get().projects[repo], parentHash, childHash, now());
    patch && (await config.updateProject(path, patch));
    patch && onTrustChanged();
    setPrepare(windowId, id, (state) => ({ ...state, root: path }));
    await refresh(windowId);
    setupScript ? void runSetup(windowId, id, setupScript, path) : promptReady(windowId, id);
  };

  const onStep =
    (windowId: number, id: string) =>
    (step: CreateStep, status: StepStatus, message?: string): void =>
      setPrepare(windowId, id, (state) => withStep(state, step, prepareStatusOf(status), message ?? null));

  /**
   * 만들고 들어가기 (6.1): 진행 화면부터 바로 보임
   */
  type ForkRequest = { readonly sessionId: string; readonly carryChanges: boolean; readonly sourceId: string };

  // 만들기 본체: 분기면 지금 작업 공간의 HEAD에서 출발 (6.6) → 브랜치·폴더·복사 → 분기 마무리 → 설정·첫 프롬프트
  const build = async (
    windowId: number,
    repo: string,
    id: string,
    input: Omit<CreateInput, "id">,
    fork: ForkRequest | null,
  ): Promise<void> => {
    const hub = hubOf(windowId);
    const sourcePath = fork ? (hub.items.find((item) => item.id === fork.sourceId)?.path ?? repo) : null;
    const startPoint = sourcePath ? await headOf(sourcePath) : null;
    const result = await registry.create(
      repo,
      { ...input, id, ...(startPoint ? { startPoint } : {}) },
      onStep(windowId, id),
    );
    patchExtra(hub, id, { setup: null });
    result.ok && fork && sourcePath && (await forkInto(windowId, id, fork, sourcePath, result.value.path));
    result.ok
      ? await afterCreated(windowId, repo, id, result.value.path, input.setupScript)
      : setPrepare(windowId, id, (state) => ({
          ...state,
          failure: { kind: result.error.kind, message: result.error.message, usedBy: result.error.usedBy ?? null },
        }));
    result.ok || (await refresh(windowId));
  };

  const create = (
    windowId: number,
    input: Omit<CreateInput, "id">,
    fork: ForkRequest | null = null,
  ): Result<{ readonly id: string }, string> => {
    const hub = hubOf(windowId);
    const repo = hub.repo;
    const id = newId();
    repo &&
      hub.prepares.set(
        id,
        initialPrepare(id, input.name, input.branch, input.base, input.setupScript !== null, input.prompt, now()),
      );
    repo && input.prompt && hub.prompts.set(id, input.prompt);
    repo && patchExtra(hub, id, { setup: { phase: "running", label: "만드는 중", exitCode: null } });
    repo && (hub.items = [...hub.items, ...provisionalOf(hub, hub.items)]);
    repo && windows.enter(windowId, id);
    repo && publish(windowId);
    repo && void build(windowId, repo, id, input, fork);
    return repo ? ok({ id }) : err("Git 저장소에서만 작업 공간을 만들 수 있습니다.");
  };

  // Host를 멈추고, 들어가 있었으면 직전 작업 공간으로 (빈 화면 없음)
  const leave = (windowId: number, id: string): void => {
    const wasActive = windows.activeOf(windowId) === id;
    const history = windows.historyOf(windowId).filter((item) => item !== id);
    windows.closeSlot(windowId, id);
    wasActive && windows.enter(windowId, history[0] ?? PRIMARY_WORKSPACE_ID);
  };

  const forgetWorkspace = (windowId: number, id: string): void => {
    const hub = hubOf(windowId);
    hub.setups.get(id)?.kill();
    hub.setups.delete(id);
    hub.prepares.delete(id);
    hub.prompts.delete(id);
    hub.extras.delete(id);
    // 그 작업 공간의 대화 탭 요약 모두
    [...hub.statuses.keys()].filter((key) => workspaceIdOfChat(key) === id).forEach((key) => hub.statuses.delete(key));
  };

  const windowOf = (contents: WebContents): number | null => windows.windowIdOf(contents);

  // 작업 공간 하나의 대화 상태 (그 작업 공간 대화 탭 요약을 합침, 첫 탭 먼저)
  const statusOf = (hub: WindowHub, id: string): AgentStatusSummary =>
    mergeAgentStatuses(
      [...hub.statuses]
        .filter(([key]) => workspaceIdOfChat(key) === id)
        .toSorted(([a], [b]) => Number(b === id) - Number(a === id))
        .map(([, status]) => status),
    );

  // 응답 중인 대화 탭 (동시 응답 한도는 탭 단위)
  const runningOf = (hub: WindowHub): ReadonlySet<string> =>
    new Set([...hub.statuses].filter(([, status]) => status.running).map(([id]) => id));

  // 차례 대기 순번을 런타임에 반영: 작업 공간은 그 대화 탭 중 가장 앞 순번
  const syncQueued = (hub: WindowHub): void =>
    hub.items.forEach((item) => {
      const positions = hub.turns.waiting
        .filter((chatId) => workspaceIdOfChat(chatId) === item.id)
        .map((chatId) => positionOf(hub.turns, chatId))
        .filter((position) => position !== null);
      patchExtra(hub, item.id, { queued: positions.length > 0 ? Math.min(...positions) : null });
    });

  // 빈자리만큼 다음 차례에 알림
  const drainTurns = (windowId: number): void => {
    const hub = hubOf(windowId);
    const drained = drainQueue(hub.turns, runningOf(hub), maxRunning(), now());
    hub.turns = drained.queue;
    syncQueued(hub);
    drained.granted.forEach((id) => windows.sendWindow(windowId, { type: "workspaces.turnGranted", id }));
  };

  // 그 작업 공간에 들어가 Git 패널 열기 (충돌 해결)
  const openGitIn = (windowId: number, id: string): void => {
    enter(windowId, id) && windows.sendWindow(windowId, { type: "menu.command", command: "view.git" });
  };

  return {
    snapshotOf,
    publish,
    refresh,
    enter,
    enterBy,
    create,
    // 저장소 폴더 작업 공간이 연 프로젝트 (저장소가 바뀌면 다른 작업 공간 Host를 모두 멈춤)
    attachProject: async (contents: WebContents, workspaceId: string, root: string | null): Promise<void> => {
      const windowId = windowOf(contents);
      const isMainScreen = windowId !== null && workspaceId === PRIMARY_WORKSPACE_ID;
      const checkout = isMainScreen && root ? await mainCheckoutOf(root) : null;
      // 실제 경로로 비교·기록 (git이 보고하는 경로와 같게: /var ↔ /private/var)
      const real = root ? await realpath(root).catch(() => root) : null;
      // worktree 폴더를 직접 열었으면 작업 공간 기능 없이 (저장소 폴더를 연 창에서 들어가야 함)
      const repo = checkout !== null && checkout === real ? checkout : null;
      const hub = windowId === null ? null : hubOf(windowId);
      const changed = hub !== null && isMainScreen && hub.repo !== repo;
      changed &&
        windowId !== null &&
        hub.items
          .filter((item) => !item.isPrimary)
          .forEach((item) => {
            forgetWorkspace(windowId, item.id);
            windows.closeSlot(windowId, item.id);
          });
      changed && hub && Object.assign(hub, { repo, items: [], overview: false });
      changed && windowId !== null && windows.enter(windowId, PRIMARY_WORKSPACE_ID);
      windowId !== null && isMainScreen && (await refresh(windowId));
      // 마지막으로 들어가 있던 작업 공간 복원 (6.7)
      const last = changed && repo ? registry.lastActiveOf(repo) : null;
      changed && last && last !== PRIMARY_WORKSPACE_ID && windowId !== null && enter(windowId, last);
    },
    // Host 상태 요약 (레일·알림): 대화 탭마다 오고, 화면에는 작업 공간 단위로 합쳐 보임
    onStatus: (windowId: number, chatId: string, summary: AgentStatusSummary): void => {
      const hub = hubOf(windowId);
      const id = workspaceIdOfChat(chatId);
      const previous = hub.statuses.get(chatId) ?? IDLE_AGENT_STATUS;
      hub.statuses.set(chatId, summary);
      const background = windows.activeOf(windowId) !== id;
      const ended = summary.lastTurnEndAt !== null && summary.lastTurnEndAt !== previous.lastTurnEndAt;
      ended && background && patchExtra(hub, id, { unseen: true });
      const item = hub.items.find((candidate) => candidate.id === id);
      // 첫 요청을 처음 알게 되면 기록 (설계 v0.4: 무엇을 하려고 시작한 작업 공간인지 늘 보이게, 비었을 때만)
      const repo = hub.repo;
      const prompt = summary.firstPrompt;
      repo &&
        item &&
        prompt &&
        !item.firstPrompt &&
        void registry
          .noteFirstPrompt(repo, id, item.branch, prompt)
          .then((added) => (added ? refresh(windowId) : undefined));
      item && summary.pendingApprovals > previous.pendingApprovals && onAttention(windowId, item, "approval", summary);
      item && summary.pendingQuestions > previous.pendingQuestions && onAttention(windowId, item, "question", summary);
      item && ended && onAttention(windowId, item, summary.error ? "error" : "done", summary);
      // 응답이 끝나거나 시작되면 차례 대기 정리
      previous.running !== summary.running && drainTurns(windowId);
      publish(windowId);
    },
    // 들어감 (main-windows가 알림): 새 결과 지움·기록·화면 안내
    onEntered: (windowId: number, id: string): void => {
      const hub = hubOf(windowId);
      patchExtra(hub, id, { unseen: false });
      hub.repo && void registry.touch(hub.repo, id);
      const item = hub.items.find((candidate) => candidate.id === id);
      windows.sendWindow(windowId, { type: "workspaces.entered", id, name: item?.name ?? "" });
      publish(windowId);
    },
    // 화면 Host가 멈춤 (대화 탭을 닫았으면 그 탭의 요약·차례 대기를 지움)
    onSlotClosed: (windowId: number, chatId?: string): void => {
      const hub = hubOf(windowId);
      chatId && isExtraChat(chatId) && hub.statuses.delete(chatId);
      chatId && isExtraChat(chatId) && (hub.turns = leaveQueue(hub.turns, chatId));
      chatId && isExtraChat(chatId) && syncQueued(hub);
      chatId && isExtraChat(chatId) && drainTurns(windowId);
      publish(windowId);
    },
    forgetWindow: (windowId: number): void => {
      hubs.get(windowId)?.setups.forEach((run) => run.kill());
      hubs.delete(windowId);
    },
    setOverview: (windowId: number, open: boolean): void => {
      hubOf(windowId).overview = open;
      publish(windowId);
    },
    reportShip: (contents: WebContents, id: string, ship: WorkspaceShip): void => {
      const windowId = windowOf(contents);
      const hub = windowId === null ? null : hubOf(windowId);
      const same = hub && id ? JSON.stringify(extraOf(hub, id).ship) === JSON.stringify(ship) : true;
      const changed = !same && hub !== null && id !== null && windowId !== null;
      changed && hub && id && patchExtra(hub, id, { ship });
      changed && windowId !== null && publish(windowId);
      // 작업 공간 안에서 브랜치를 바꿈: 목록을 다시 만들어 이름·브랜치를 지금 브랜치로
      const item = hub?.items.find((candidate) => candidate.id === id);
      const switched = changed && ship.branch !== null && item !== undefined && item.branch !== ship.branch;
      switched && windowId !== null && void refresh(windowId);
    },
    // 새 작업 공간 시트 기본값
    defaults: async (windowId: number) => {
      const hub = hubOf(windowId);
      const repo = hub.repo ?? "";
      const settings = registry.settingsOf(repo);
      const [hasCommits, defaultBase, branches, copySuggestions, setupSuggestion] = await Promise.all([
        registry.hasCommits(repo),
        registry.defaultBase(repo),
        registry.localBranches(repo),
        copySuggestionsOf(repo),
        setupSuggestionOf(repo),
      ]);
      return {
        repo,
        hasCommits,
        defaultBase,
        branches,
        branchPrefix: settings.branchPrefix,
        fetchBase: settings.fetchBase,
        copyFiles: settings.copyFiles,
        copySuggestions,
        setupScript: settings.setupScript,
        setupSuggestion,
        running: [...hub.statuses.values()].filter((status) => status.running).length,
      };
    },
    // 브랜치 확인 (E3)
    checkBranch: async (windowId: number, branch: string) => {
      const hub = hubOf(windowId);
      const repo = hub.repo ?? "";
      const valid = isValidBranchName(branch);
      const [exists, worktrees] = valid
        ? await Promise.all([registry.hasBranch(repo, branch), registry.worktrees(repo)])
        : [false, []];
      const usedPath = worktrees.find((entry) => entry.branch === branch)?.path ?? null;
      const usedBy =
        usedPath === null
          ? null
          : usedPath === repo
            ? PRIMARY_WORKSPACE_ID
            : (hub.items.find((item) => item.path === usedPath)?.id ?? usedPath);
      return { exists, usedBy, valid };
    },
    prepareState: (windowId: number, id: string): PrepareState | null => hubs.get(windowId)?.prepares.get(id) ?? null,
    setupAction: (windowId: number, id: string, action: "skip" | "retry" | "ignore"): void => {
      const hub = hubOf(windowId);
      const item = hub.items.find((candidate) => candidate.id === id);
      const script = hub.prepares.get(id)?.steps.find((step) => step.step === "setup")?.message ?? null;
      const retryScript = registry.settingsOf(hub.repo ?? "").setupScript ?? script;
      action === "retry" && item && retryScript && void runSetup(windowId, id, retryScript, item.path);
      action === "ignore" && patchExtra(hub, id, { setup: null });
      action !== "retry" && promptReady(windowId, id);
      publish(windowId);
    },
    promptSent: (windowId: number, id: string): void => {
      hubOf(windowId).prompts.delete(id);
      setPrepare(windowId, id, (state) => withStep(state, "prompt", "done"));
      const hub = hubOf(windowId);
      const settled = hub.prepares
        .get(id)
        ?.steps.every((step) => step.status !== "running" && step.status !== "pending");
      settled && hub.prepares.delete(id);
    },
    dismissPrepare: (windowId: number, id: string): void => {
      forgetWorkspace(windowId, id);
      hubOf(windowId).items = hubOf(windowId).items.filter((item) => item.id !== id || item.path !== "");
      leave(windowId, id);
      publish(windowId);
    },
    loss: async (windowId: number, id: string) => {
      const repo = hubOf(windowId).repo;
      return repo ? registry.loss(repo, id) : null;
    },
    archive: async (windowId: number, id: string, force: boolean, summary?: string): Promise<Result<null, string>> => {
      const repo = hubOf(windowId).repo;
      // 삭제와 같은 순서: Host(Claude)를 먼저 멈춘 뒤 폴더를 지움 (지우는 동안 계속 쓰면 반쯤 남은 폴더가 다시 열기를 막음)
      forgetWorkspace(windowId, id);
      leave(windowId, id);
      const result = repo ? await registry.archive(repo, id, force, summary) : err("저장소가 없습니다.");
      await refresh(windowId);
      return result;
    },
    remove: async (windowId: number, id: string): Promise<Result<null, string>> => {
      const repo = hubOf(windowId).repo;
      forgetWorkspace(windowId, id);
      leave(windowId, id);
      const result = repo ? await registry.remove(repo, id) : err("저장소가 없습니다.");
      await refresh(windowId);
      return result;
    },
    restore: async (windowId: number, id: string): Promise<Result<null, string>> => {
      const repo = hubOf(windowId).repo;
      const result = repo ? await registry.restore(repo, id) : err("저장소가 없습니다.");
      await refresh(windowId);
      result.ok && enter(windowId, id);
      return result.ok ? ok(null) : err(result.error);
    },
    rename: async (windowId: number, id: string, name: string): Promise<void> => {
      const repo = hubOf(windowId).repo;
      repo && (await registry.rename(repo, id, name));
      await refresh(windowId);
    },
    // 메모 바꾸기 (빈 글이면 지움)
    setNote: async (windowId: number, id: string, note: string): Promise<void> => {
      const hub = hubOf(windowId);
      const branch = hub.items.find((item) => item.id === id)?.branch ?? null;
      hub.repo && (await registry.setNote(hub.repo, id, branch, note));
      await refresh(windowId);
    },
    // 기준 브랜치 바꾸기 (설정 › 작업 공간)
    setBase: async (windowId: number, id: string, base: string): Promise<void> => {
      const repo = hubOf(windowId).repo;
      repo && (await registry.setBase(repo, id, base));
      await refresh(windowId);
    },
    reorder: async (windowId: number, ids: readonly string[]): Promise<void> => {
      const repo = hubOf(windowId).repo;
      repo && (await registry.reorder(repo, ids));
      await refresh(windowId);
    },
    forget: async (windowId: number, id: string): Promise<void> => {
      const repo = hubOf(windowId).repo;
      forgetWorkspace(windowId, id);
      leave(windowId, id);
      repo && (await registry.forget(repo, id));
      await refresh(windowId);
    },
    reveal: (windowId: number, id: string): void => {
      const item = hubOf(windowId).items.find((candidate) => candidate.id === id);
      item && item.path && revealPath(item.path);
    },
    // 들어가 있는 작업 공간이 주의 상태인지 (알림 판단)
    needsAttention: (windowId: number, id: string): boolean => {
      const hub = hubOf(windowId);
      const extra = extraOf(hub, id);
      return needsAttention(
        workspaceStateOf({
          status: statusOf(hub, id),
          queuedPosition: extra.queued,
          setup: extra.setup,
          unseen: extra.unseen,
        }),
      );
    },
    windowOf,
    /**
     * 새 창으로 떼어내기 (P4): 이 창에서는 화면을 닫고 그 폴더를 새 창으로 엶 (응답 중이면 막음)
     * 이후 이 창에서 들어가면 그 창을 앞으로 (E11)
     */
    detach: (windowId: number, id: string): Result<null, string> => {
      const hub = hubOf(windowId);
      const item = hub.items.find((candidate) => candidate.id === id);
      const running = statusOf(hub, id).running;
      const allowed = item !== undefined && !item.isPrimary && item.path !== "" && !running;
      allowed && leave(windowId, id);
      allowed && item && windows.open(item.path);
      return allowed
        ? ok(null)
        : err(running ? "응답이 끝난 뒤 떼어낼 수 있습니다." : "이 작업 공간은 떼어낼 수 없습니다.");
    },
    // 동시 응답 한도 (설계 8.1): 응답을 시작해도 되는지
    requestTurn: (windowId: number, id: string, force: boolean): { granted: boolean; position: number | null } => {
      const hub = hubOf(windowId);
      const result = requestTurn(hub.turns, id, runningOf(hub), maxRunning(), now(), force);
      hub.turns = result.queue;
      syncQueued(hub);
      publish(windowId);
      return { granted: result.granted, position: result.position };
    },
    cancelTurn: (windowId: number, id: string): void => {
      const hub = hubOf(windowId);
      hub.turns = leaveQueue(hub.turns, id);
      syncQueued(hub);
      publish(windowId);
    },
    // 작업 공간 Host 환경 (터미널·dev 서버 포트 분리, 설계 7장): 레일 순서 0부터
    hostEnvOf: (windowId: number, chatId: string): Readonly<Record<string, string>> => {
      const hub = hubs.get(windowId);
      // 대화 탭 Host도 그 작업 공간의 환경
      const id = workspaceIdOfChat(chatId);
      const index = hub ? railOf(hub).findIndex((item) => item.id === id) : -1;
      const item = hub?.items.find((candidate) => candidate.id === id);
      return item ? workspaceEnvOf(item.name, Math.max(index, 0)) : {};
    },
    /**
     * ⌘P "다른 곳에 있음" (17-08): 다른 작업 공간의 커밋된 파일 중 경로가 맞는 것 (내용은 읽지 않음)
     */
    locate: async (windowId: number, selfId: string, query: string) => {
      const needle = query.toLowerCase();
      const others = railOf(hubOf(windowId)).filter((item) => item.id !== selfId && item.path !== "");
      const found = await Promise.all(
        others.map(async (item) => {
          const listed = await runGit(item.path, ["ls-tree", "-r", "--name-only", "HEAD"]);
          const paths = listed.ok
            ? listed.value.stdout.split("\n").filter((path) => path.toLowerCase().includes(needle))
            : [];
          return paths
            .slice(0, LOCATE_PER_WORKSPACE)
            .map((path) => ({ id: item.id, name: item.name, color: item.color, path }));
        }),
      );
      return found.flat().slice(0, LOCATE_TOTAL);
    },
    // 들어가서 파일 열기
    enterAndOpen: (windowId: number, id: string, path: string): boolean => {
      const entered = enter(windowId, id);
      // 처음 들어가는 작업 공간은 프로젝트를 여는 중이라 조금 뒤에 (그 작업 공간 범위가 받음)
      entered &&
        setTimeout(() => windows.sendWindow(windowId, { type: "workspaces.openFile", id, path }), OPEN_AFTER_ENTER_MS);
      return entered;
    },
    // 알림 출처 ("my-app / token-refresh"): 작업 공간이 둘 이상일 때만
    notifySourceOf: (contents: WebContents, chatId: string): string | null => {
      const id = workspaceIdOfChat(chatId);
      const windowId = windowOf(contents);
      const hub = windowId === null ? null : hubs.get(windowId);
      const item = hub && id ? hub.items.find((candidate) => candidate.id === id) : undefined;
      const multi = (hub?.items.filter((candidate) => !candidate.archived).length ?? 0) >= 2;
      const repoName = hub?.repo?.split("/").filter(Boolean).at(-1) ?? "";
      return multi && item ? `${repoName} / ${item.name}` : null;
    },
    // 기준 반영 (6.5): 응답 중이면 막고, 충돌이면 그 작업 공간에 들어가 Git 패널로
    syncBase: async (windowId: number, id: string): Promise<Result<SyncResult, string>> => {
      const hub = hubOf(windowId);
      const item = hub.items.find((candidate) => candidate.id === id);
      const running = statusOf(hub, id).running;
      const settings = registry.settingsOf(hub.repo ?? "");
      const baseRef = item?.base && hub.repo ? await registry.baseRefOf(hub.repo, item.base) : null;
      const result = running
        ? err("응답이 끝난 뒤 반영할 수 있습니다.")
        : item && baseRef
          ? await syncWithBase(item.path, baseRef, settings.syncMode)
          : err("기준 브랜치를 알 수 없습니다.");
      result.ok && result.value.conflict && openGitIn(windowId, id);
      return result;
    },
    mergePreview: async (windowId: number, id: string): Promise<Result<MergePreview, string>> => {
      const hub = hubOf(windowId);
      const item = hub.items.find((candidate) => candidate.id === id);
      return item?.base && item.branch && hub.repo
        ? mergePreview(hub.repo, item.branch, item.base)
        : err("기준 브랜치를 알 수 없습니다.");
    },
    // 기준 브랜치에 병합 (저장소 폴더 작업 공간에서). 충돌이면 그 작업 공간 Git 패널로
    merge: async (windowId: number, id: string): Promise<Result<SyncResult, string>> => {
      const hub = hubOf(windowId);
      const item = hub.items.find((candidate) => candidate.id === id);
      const preview =
        item?.base && item.branch && hub.repo ? await mergePreview(hub.repo, item.branch, item.base) : null;
      const result =
        preview?.ok && item?.branch && hub.repo
          ? await mergeIntoBase(hub.repo, item.branch, registry.settingsOf(hub.repo).mergeMode)
          : err(preview && !preview.ok ? preview.error : "기준 브랜치를 알 수 없습니다.");
      result.ok && result.value.conflict && openGitIn(windowId, PRIMARY_WORKSPACE_ID);
      return result;
    },
    // 차례 대기 순번 반영 (P3 동시 응답 한도)
    setQueued: (windowId: number, id: string, position: number | null): void => {
      patchExtra(hubOf(windowId), id, { queued: position });
      publish(windowId);
    },
    itemOf: (windowId: number, id: string): WorkspaceInfo | undefined =>
      hubs.get(windowId)?.items.find((item) => item.id === id),
    statusesOf: (windowId: number): ReadonlyMap<string, AgentStatusSummary> => hubOf(windowId).statuses,
    // 대화 탭 닫기: 그 탭의 agent Host를 멈춤 (첫 탭은 작업 공간 Host라 그대로)
    closeChat: (windowId: number, chatId: string): void => windows.closeChat(windowId, chatId),
    /**
     * 앱 전체 대화 수 (모든 창): 열린 대화 탭(= Claude 프로세스)·응답 중·차례 대기, 작업 공간별
     */
    chatCounts: (): {
      readonly running: number;
      readonly queued: number;
      readonly chats: number;
      readonly workspaces: readonly ResourceWorkspace[];
    } => {
      // 열린 agent Host 슬롯 기준 (저장소가 아닌 프로젝트는 작업 공간 목록이 비어도 대화는 있음)
      const workspaces = windows.windowIds().flatMap((windowId) => {
        const hub = hubOf(windowId);
        const chatIds = windows.chatIdsOf(windowId);
        const ids = [...new Set(chatIds.map(workspaceIdOfChat))];
        return ids.map((id) => {
          const item = hub.items.find((candidate) => candidate.id === id);
          const mine = chatIds.filter((chatId) => workspaceIdOfChat(chatId) === id);
          return {
            id,
            name: item?.name ?? (hub.repo?.split("/").filter(Boolean).at(-1) || "이 프로젝트"),
            color: item?.color ?? 1,
            chats: mine.length,
            running: mine.filter((chatId) => hub.statuses.get(chatId)?.running === true).length,
            queued: hub.turns.waiting.filter((chatId) => workspaceIdOfChat(chatId) === id).length,
          };
        });
      });
      return {
        chats: workspaces.reduce((sum, item) => sum + item.chats, 0),
        running: workspaces.reduce((sum, item) => sum + item.running, 0),
        queued: workspaces.reduce((sum, item) => sum + item.queued, 0),
        workspaces: workspaces.filter((item) => item.chats > 0),
      };
    },
    // 모든 창에 쉬는 대화 탭을 닫으라고 알림 (상태 바 리소스 팝오버)
    closeIdleChats: (): void =>
      windows.windowIds().forEach((windowId) => windows.sendWindow(windowId, { type: "chats.closeIdle" })),
  };
};
