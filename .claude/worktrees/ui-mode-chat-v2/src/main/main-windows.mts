import type { BrowserWindow } from "electron";
import { type BaseWindow, type WebContents, screen } from "electron";
import { MAIN_EVENT_CHANNEL, type MainEvent } from "#shared/ipc/main.contract.mts";
import type { HostName } from "#shared/ipc/rpc.mts";
import { PRIMARY_WORKSPACE_ID } from "#shared/domain/workspace.mts";
import { CHAT_TAB_SEPARATOR, isExtraChat, workspaceIdOfChat } from "#shared/domain/chat-tabs.mts";
import { type AgentStatusSummary, IDLE_AGENT_STATUS, statusAfterAgentLost } from "#shared/domain/workspace-status.mts";
import { recordEnter } from "#shared/domain/workspace-switch.mts";
import { createSupervisor, type Supervisor } from "./hosts/supervisor.mts";
import { applyZoom, watchNativeState, accentColorOf } from "./native-state.mts";
import { hardenWebContents } from "./security.mts";
import { PREVIEW_PRELOAD, hardenPreviewAttach } from "./preview.mts";
import type { ShellEnv } from "./shell-env.mts";
import type { ConfigStore } from "./store.mts";
import { createMainWindow, revealWindow } from "./window.mts";
import { cascadePosition, targetWindowOf, windowUrlOf, windowWithRoot } from "./window-model.mts";
import { recordCrash } from "./crash-policy.mts";
import {
  type ClosePrompt,
  type CloseGuard,
  NO_GUARD,
  workspacesClosePrompt,
  mergeGuards,
} from "#shared/domain/close-guard.mts";
import { INITIAL_VIEW_STATE, type ViewState } from "#shared/domain/view-state.mts";

// 작업 공간 하나 (설계 13.1 B안): 창의 화면은 하나, 작업 공간마다 폴더 경로 + Host 세트(agent·workspace·pty)
// 들어가기 = 화면이 그 작업 공간의 범위를 보여 줌 (Renderer), Main은 Host와 상태만 나눔
type WorkspaceSlot = {
  readonly windowId: number;
  readonly workspaceId: string;
  // 처음 연결을 요청할 때 생성, 그 전에 창이 닫히면 null
  readonly supervisor: Promise<Supervisor | null>;
  // Renderer가 알린 열린 폴더 (아직 열기 전이면 null)
  readonly root: string | null;
  // Renderer가 알린 닫기 전 확인 상태 (저장 안 한 파일·실행 중)
  readonly closeGuard: CloseGuard;
  // Renderer가 알린 보기 상태 (들어가 있으면 메뉴 체크에 반영)
  readonly viewState: ViewState;
  // Agent Host가 보낸 대화 상태 요약 (레일·알림)
  readonly status: AgentStatusSummary;
};

// 메인 창 하나: 화면 하나 + 작업 공간 여러 개
type MainWindowEntry = {
  // 창 문서의 webContents id (알림 출처·메뉴 대상)
  readonly id: number;
  readonly win: BrowserWindow;
  // 지금 들어가 있는 작업 공간
  readonly active: string;
  // 들어간 기록 (가장 최근이 앞, ⌃Tab)
  readonly history: readonly string[];
};

type MainWindowsOptions = {
  readonly appOrigin: string;
  // 개발 서버 URL 또는 앱 index.html
  readonly pageUrl: string;
  readonly store: ConfigStore;
  readonly envReady: Promise<ShellEnv>;
  // Agent Host 환경 변수 추가분 (첨부 업로드 폴더)
  readonly hostEnv: Readonly<Record<string, string>>;
  // Host가 (재)시작될 때 제어 상태 전송 (신뢰 루트)
  readonly onHostReady: (supervisor: Supervisor, host: HostName) => void;
  readonly onClosed: (id: number) => void;
  // Renderer가 짧은 시간에 연속으로 죽어 다시 불러오기를 멈춤 (사용자에게 알림)
  readonly onRendererGiveUp?: (win: BrowserWindow) => void;
  // 닫기 확인 (네이티브 대화상자): 닫아도 되면 true. 없으면 묻지 않고 닫음
  readonly confirmClose?: (win: BrowserWindow, prompt: ClosePrompt) => boolean;
  // 포커스한 창의 보기 상태 (메뉴 체크 표시)
  readonly onViewState?: (state: ViewState) => void;
  // 작업 공간의 대화 상태가 바뀜 (레일·알림)
  readonly onStatus?: (windowId: number, workspaceId: string, summary: AgentStatusSummary) => void;
  // 들어간 작업 공간이 바뀜 (레일 활성·기록)
  readonly onEntered?: (windowId: number, workspaceId: string, previous: string) => void;
  // 작업 공간 Host를 멈춤 (보관·삭제·떼어내기)
  readonly onSlotClosed?: (windowId: number, workspaceId: string) => void;
  // 작업 공간 Host 환경 변수 (ADE_WORKSPACE_NAME·INDEX)
  readonly hostEnvOf?: (windowId: number, workspaceId: string) => Readonly<Record<string, string>>;
  // 앱 로그 (Host 출력 포함)
  readonly log?: (level: LogLevel, message: string) => void;
  readonly trace?: (step: string) => void;
};

type LogLevel = "info" | "warn" | "error";

// Renderer 크래시 복구 한도: 1분 안에 3번까지 다시 불러옴
const RENDERER_CRASH_WINDOW_MS = 60_000;
const MAX_RENDERER_RECOVERIES = 3;

export type MainWindows = ReturnType<typeof createMainWindows>;

// 한 창에만 Main 이벤트 전달
export const sendTo = (win: BrowserWindow, event: MainEvent): void =>
  void (win.isDestroyed() || win.webContents.send(MAIN_EVENT_CHANNEL, event));

// 새 창 위치: 포커스한 창에서 계단식으로
const nextPosition = (from: BrowserWindow | null): { readonly x: number; readonly y: number } | null => {
  const bounds = from && !from.isDestroyed() ? from.getBounds() : null;
  return cascadePosition(bounds, bounds ? screen.getDisplayMatching(bounds).workArea : null);
};

// 작업 공간 열쇠 ("창id:작업공간id")
const slotKey = (windowId: number, workspaceId: string): string => `${windowId}:${workspaceId}`;

// 보이는지에 따라 줄이는 Host: workspace(감시·TS 서버), agent(유휴 claude CLI)
const VISIBILITY_HOSTS: readonly HostName[] = ["workspace", "agent"];

/**
 * 메인 창 목록 관리 (여러 창 · 창마다 작업 공간 여러 개): 작업 공간별 Host 생성·정리, 열린 폴더 추적, 명령 대상 선택
 */
export const createMainWindows = ({
  appOrigin,
  pageUrl,
  store,
  envReady,
  hostEnv,
  onHostReady,
  onClosed,
  onRendererGiveUp = () => undefined,
  confirmClose = () => true,
  onViewState = () => undefined,
  onStatus = () => undefined,
  onEntered = () => undefined,
  onSlotClosed = () => undefined,
  hostEnvOf = () => ({}),
  log = () => undefined,
  trace = () => undefined,
}: MainWindowsOptions) => {
  const entries = new Map<number, MainWindowEntry>();
  // 그 창이 지금 이 작업 공간을 보여 주는지 (대화 탭 Host는 그 작업 공간을 따름)
  const isVisible = (windowId: number, workspaceId: string): boolean =>
    entries.get(windowId)?.active === workspaceIdOfChat(workspaceId);
  const slots = new Map<string, WorkspaceSlot>();
  const state = { lastFocused: null as number | null };
  // 실행 중인 Host 세트 (앱 종료 시 동기로 정리)
  const live = new Set<Supervisor>();

  const list = (): readonly MainWindowEntry[] => [...entries.values()];
  const slotsOf = (windowId: number): readonly WorkspaceSlot[] =>
    [...slots.values()].filter((slot) => slot.windowId === windowId);
  const slotOf = (windowId: number, workspaceId: string): WorkspaceSlot | undefined =>
    slots.get(slotKey(windowId, workspaceId));
  const updateSlot = (
    windowId: number,
    workspaceId: string,
    patch: Partial<Pick<WorkspaceSlot, "root" | "closeGuard" | "viewState" | "status">>,
  ): void => {
    const slot = slotOf(windowId, workspaceId);
    slot && slots.set(slotKey(windowId, workspaceId), { ...slot, ...patch });
  };
  const updateWindow = (id: number, patch: Partial<Pick<MainWindowEntry, "active" | "history">>): void => {
    const entry = entries.get(id);
    entry && entries.set(id, { ...entry, ...patch });
  };

  // 창 화면에 이벤트 (창이 닫혔으면 버림)
  const sendWindow = (windowId: number, event: MainEvent): void => {
    const entry = entries.get(windowId);
    entry && sendTo(entry.win, event);
  };

  // 이 작업 공간 전용 Host 생성 (창 표시 후, 기다리는 사이 닫혔으면 만들지 않음)
  const createHosts = (win: BrowserWindow, windowId: number, workspaceId: string): Promise<Supervisor | null> =>
    envReady.then((env) => {
      const supervisor: Supervisor | null =
        win.isDestroyed() || !entries.has(windowId)
          ? null
          : createSupervisor({
              env: {
                ...env,
                ...hostEnv,
                // 작업 공간 이름·인덱스 (터미널·dev 서버 포트 분리, 설계 7장)
                ...hostEnvOf(windowId, workspaceId),
              },
              onCrash: (host, exitCode, restarting) => {
                log(restarting ? "warn" : "error", `${host} Host 종료 (코드 ${exitCode}, 재시작 ${restarting})`);
                host === "agent" && agentLost(windowId, workspaceId);
                sendWindow(windowId, { type: "host.crashed", host, workspaceId, exitCode, restarting });
              },
              onReady: (host) => {
                // 새로 뜬(재시작 포함) Host는 보이는 상태로 시작하므로 지금 값을 다시 알림
                VISIBILITY_HOSTS.includes(host) &&
                  supervisor?.sendControl(host, { type: "visibility", visible: isVisible(windowId, workspaceId) });
                supervisor && onHostReady(supervisor, host);
              },
              onReport: (_host, report) => {
                report.type === "agent-status" && updateSlot(windowId, workspaceId, { status: report.summary });
                report.type === "agent-status" && onStatus(windowId, workspaceId, report.summary);
              },
              log: (host, level, line) => log(level, `${host}: ${line}`),
              // 터미널은 처음 열 때 (작업 공간마다 셸 Host를 미리 띄우지 않음, 설계 8.2)
              // 더한 대화 탭은 agent Host만 (파일·Git·터미널은 작업 공간 Host를 같이 씀)
              lazy: isExtraChat(workspaceId) ? ["workspace", "pty"] : ["pty"],
            });
      supervisor?.start();
      supervisor && live.add(supervisor);
      return supervisor;
    });

  // agent Host가 죽음: 진행 중이던 턴·승인·질문은 사라졌으므로 요약에서도 지움
  const agentLost = (windowId: number, workspaceId: string): void => {
    const slot = slotOf(windowId, workspaceId);
    const status = slot ? statusAfterAgentLost(slot.status) : null;
    status && updateSlot(windowId, workspaceId, { status });
    status && onStatus(windowId, workspaceId, status);
  };

  const stopHosts = (slot: Pick<WorkspaceSlot, "supervisor"> | undefined): void =>
    void slot?.supervisor.then((supervisor) => {
      supervisor?.stop();
      supervisor && live.delete(supervisor);
    });

  /**
   * 작업 공간 Host 세트를 띄움 (이미 있으면 그대로)
   * @param ready - Host를 만들기 전에 기다릴 것 (창 표시)
   */
  const ensureSlot = (windowId: number, workspaceId: string, ready: Promise<unknown> = Promise.resolve()) => {
    const entry = entries.get(windowId);
    const existing = slotOf(windowId, workspaceId);
    const created: WorkspaceSlot | undefined =
      existing ??
      (entry
        ? {
            windowId,
            workspaceId,
            supervisor: ready.then(() => createHosts(entry.win, windowId, workspaceId)),
            root: null,
            closeGuard: NO_GUARD,
            viewState: INITIAL_VIEW_STATE,
            status: IDLE_AGENT_STATUS,
          }
        : undefined);
    created && !existing && slots.set(slotKey(windowId, workspaceId), created);
    return created;
  };

  // 창 문서: 문서 로드·크래시 복구
  const watchContents = (win: BrowserWindow): void => {
    const contents = win.webContents;
    // 새로고침 포함, 문서가 로드될 때마다 현재 강조 색·포커스 전달
    contents.on("did-finish-load", () => {
      sendTo(win, { type: "native.accentChanged", color: accentColorOf(store.get().appearance) });
      sendTo(win, { type: "window.focusChanged", focused: win.isFocused() });
      sendTo(win, { type: "window.fullScreenChanged", fullScreen: win.isFullScreen() });
      applyZoom(win, store.get().appearance.zoom);
    });
    // Renderer 크래시(OOM 등): 빈 창으로 두지 않고 다시 불러옴. Host는 그대로 두고 새 문서가 다시 연결
    const rendererCrashes: { times: readonly number[] } = { times: [] };
    contents.on("render-process-gone", (_event, details) => {
      log("error", `Renderer 종료: ${details.reason} (코드 ${details.exitCode})`);
      const crashed = details.reason !== "clean-exit";
      rendererCrashes.times = crashed
        ? recordCrash(rendererCrashes.times, Date.now(), RENDERER_CRASH_WINDOW_MS)
        : rendererCrashes.times;
      const recover = crashed && rendererCrashes.times.length <= MAX_RENDERER_RECOVERIES;
      recover && !contents.isDestroyed() && contents.reload();
      crashed && !recover && onRendererGiveUp(win);
    });
    contents.on("unresponsive", () => log("warn", "Renderer 응답 없음"));
  };

  const focus = (win: BrowserWindow): void => {
    win.isMinimized() && win.restore();
    revealWindow(win, true);
  };

  // 창이 나타내는 폴더 (macOS 창 메뉴의 폴더 아이콘): 들어가 있는 작업 공간의 폴더
  const representActive = (windowId: number): void => {
    const entry = entries.get(windowId);
    const root = entry ? (slotOf(windowId, entry.active)?.root ?? null) : null;
    entry && !entry.win.isDestroyed() && entry.win.setRepresentedFilename?.(root ?? "");
  };

  /**
   * 새 메인 창 열기
   * @param root - 바로 열 프로젝트 (없으면 시작 화면)
   */
  const open = (root: string | null = null): BrowserWindow => {
    const from = state.lastFocused === null ? null : (entries.get(state.lastFocused)?.win ?? null);
    const win = createMainWindow(nextPosition(from));
    const id = win.webContents.id;
    hardenWebContents(win.webContents, appOrigin);
    hardenPreviewAttach(win.webContents, PREVIEW_PRELOAD);
    void win.loadURL(windowUrlOf(pageUrl, root));
    trace("window");
    const shown = new Promise<void>((resolve) => win.once("ready-to-show", () => resolve()));
    void shown.then(() => trace("ready-to-show"));
    entries.set(id, { id, win, active: PRIMARY_WORKSPACE_ID, history: [PRIMARY_WORKSPACE_ID] });
    // 저장소 폴더 작업 공간은 창과 함께 (시작 화면의 프로젝트 열기도 이 Host가 맡음)
    ensureSlot(id, PRIMARY_WORKSPACE_ID, shown);

    // 창 포커스·강조 색은 창마다 구독해 그 창 화면에 전달
    const unwatch = watchNativeState(
      win,
      () => store.get().appearance,
      (event) => sendTo(win, event),
    );
    win.on("focus", () => {
      state.lastFocused = id;
      const entry = entries.get(id);
      onViewState((entry ? slotOf(id, entry.active)?.viewState : undefined) ?? INITIAL_VIEW_STATE);
    });
    watchContents(win);
    // ⌘W·닫기 버튼·⌘Q: 저장 안 한 변경이나 실행 중인 작업을 말없이 잃지 않게 확인 (HIG, 작업 공간 전체 합산)
    win.on("close", (event) => {
      const all = slotsOf(id);
      const statuses = all.map((slot) => slot.status);
      const prompt = workspacesClosePrompt(
        mergeGuards(all.map((slot) => slot.closeGuard)),
        statuses.length,
        statuses.filter((status) => status.running).length,
        statuses.reduce((sum, status) => sum + status.pendingApprovals + status.pendingQuestions, 0),
      );
      prompt && !confirmClose(win, prompt) && event.preventDefault();
    });
    win.on("closed", () => {
      unwatch();
      slotsOf(id).forEach((slot) => {
        stopHosts(slot);
        slots.delete(slotKey(id, slot.workspaceId));
      });
      entries.delete(id);
      state.lastFocused === id && (state.lastFocused = null);
      onClosed(id);
    });
    return win;
  };

  /**
   * 들어가기 (설계 6.0): 화면이 보여 주는 작업 공간만 바꿈 — 아무것도 멈추지 않고 확인도 묻지 않음
   * @returns 들어갔는지 (창이 없으면 false)
   */
  const enter = (windowId: number, workspaceId: string): boolean => {
    const entry = entries.get(windowId);
    const slot = entry ? ensureSlot(windowId, workspaceId) : undefined;
    const previous = entry?.active ?? PRIMARY_WORKSPACE_ID;
    entry && slot && updateWindow(entry.id, { active: workspaceId, history: recordEnter(entry.history, workspaceId) });
    // 보이는 작업 공간만 감시·TS 서버·claude CLI를 온전히 (설계 8.2)
    entry &&
      slot &&
      slotsOf(windowId).forEach(
        (each) =>
          void each.supervisor.then((supervisor) =>
            VISIBILITY_HOSTS.forEach((host) =>
              supervisor?.sendControl(host, {
                type: "visibility",
                visible: workspaceIdOfChat(each.workspaceId) === workspaceId,
              }),
            ),
          ),
      );
    entry && slot && representActive(windowId);
    entry && slot && previous !== workspaceId && onEntered(entry.id, workspaceId, previous);
    entry && slot && onViewState(slot.viewState);
    return entry !== undefined && slot !== undefined;
  };

  // 대화 탭 Host 멈춤 (탭을 닫음): 첫 탭은 작업 공간 Host라 멈추지 않음
  const closeChat = (windowId: number, chatId: string): void => {
    const slot = isExtraChat(chatId) ? slotOf(windowId, chatId) : undefined;
    stopHosts(slot);
    slot && slots.delete(slotKey(windowId, chatId));
    slot && onSlotClosed(windowId, chatId);
  };

  /**
   * 작업 공간 Host 멈춤 (보관·삭제·떼어내기): 그 작업 공간의 대화 탭 Host도 함께
   */
  const closeSlot = (windowId: number, workspaceId: string): void => {
    const entry = entries.get(windowId);
    const slot = slotOf(windowId, workspaceId);
    slotsOf(windowId)
      .filter((each) => each.workspaceId.startsWith(`${workspaceId}${CHAT_TAB_SEPARATOR}`))
      .forEach((each) => closeChat(windowId, each.workspaceId));
    stopHosts(slot);
    slot && slots.delete(slotKey(windowId, workspaceId));
    entry && slot && updateWindow(windowId, { history: entry.history.filter((id) => id !== workspaceId) });
    slot && onSlotClosed(windowId, workspaceId);
  };

  // 창 id 목록에서 명령을 받을 창
  const target = (preferred: number | null): MainWindowEntry | undefined => {
    const id = targetWindowOf(
      list().map((entry) => entry.id),
      preferred,
      state.lastFocused,
    );
    return id === null ? undefined : entries.get(id);
  };

  // BaseWindow(메뉴 클릭 대상) → 메인 창 id
  const idOfWindow = (win: BaseWindow | null | undefined): number | null =>
    list().find((entry) => entry.win === win)?.id ?? null;

  // 화면 → 그 화면의 창 id (설정 창이면 null)
  const windowIdOf = (contents: WebContents): number | null => (entries.has(contents.id) ? contents.id : null);

  return {
    open,
    enter,
    closeSlot,
    closeChat,
    // 설정 창을 제외한 메인 창들
    windows: (): readonly BrowserWindow[] => list().map((entry) => entry.win),
    // 모든 창 화면 (설정 변경 방송·배율)
    allContents: (): readonly WebContents[] => list().map((entry) => entry.win.webContents),
    // 창들에 지금 열린 폴더 (이미지 미리보기 프로토콜의 경로 가드) — 작업 공간 폴더 포함
    roots: (): readonly string[] => [...slots.values()].flatMap((slot) => (slot.root ? [slot.root] : [])),
    count: (): number => entries.size,
    // 요청한 화면의 그 작업 공간 Host (처음이면 띄움). 설정 창이면 null
    supervisorOf: (contents: WebContents, workspaceId: string): Promise<Supervisor | null> => {
      const windowId = windowIdOf(contents);
      return windowId === null
        ? Promise.resolve(null)
        : (ensureSlot(windowId, workspaceId)?.supervisor ?? Promise.resolve(null));
    },
    // 모든 작업 공간의 Host (신뢰 루트 재전송)
    supervisors: async (): Promise<readonly Supervisor[]> =>
      (await Promise.all([...slots.values()].map((slot) => slot.supervisor))).filter((value) => value !== null),
    setCloseGuard: (contents: WebContents, workspaceId: string, closeGuard: CloseGuard): void =>
      updateSlot(contents.id, workspaceId, { closeGuard }),
    // 마지막으로 포커스한 창에서 들어가 있는 작업 공간이면 메뉴에 바로 반영 (메뉴는 앱에 하나)
    setViewState: (contents: WebContents, workspaceId: string, viewState: ViewState): void => {
      updateSlot(contents.id, workspaceId, { viewState });
      const entry = entries.get(contents.id);
      const visible = entry?.active === workspaceId;
      visible && (state.lastFocused === contents.id || entries.size === 1) && onViewState(viewState);
    },
    // 작업 공간이 연 폴더 (창 메뉴의 폴더 아이콘은 들어가 있는 작업 공간)
    setProject: (contents: WebContents, workspaceId: string, root: string | null): void => {
      updateSlot(contents.id, workspaceId, { root });
      representActive(contents.id);
    },
    /**
     * 다른 창에 이미 열린 폴더면 그 창을 앞으로 (작업 공간 폴더면 그 작업 공간에 들어감)
     * @returns 앞으로 가져왔는지
     */
    focusProject: (root: string, exceptWindow: number | null): boolean => {
      const found = [...slots.values()].find(
        (slot) => slot.root === root && slot.windowId !== exceptWindow && entries.has(slot.windowId),
      );
      const entry = found ? entries.get(found.windowId) : undefined;
      entry && focus(entry.win);
      entry && found && enter(entry.id, found.workspaceId);
      return entry !== undefined;
    },
    // 새 창에서 열기: 이미 열린 프로젝트면 그 창으로
    openProject: (root: string | null): void => {
      const id =
        root === null
          ? null
          : windowWithRoot(
              list().map((entry) => ({ id: entry.id, root: slotOf(entry.id, PRIMARY_WORKSPACE_ID)?.root ?? null })),
              root,
            );
      const found = id === null ? undefined : entries.get(id);
      found ? focus(found.win) : open(root);
    },
    idOfWindow,
    windowIdOf,
    // 메뉴 명령을 받을 창 id (지정한 창 → 마지막 포커스 창 → 첫 창)
    targetId: (preferred: number | null): number | null => target(preferred)?.id ?? null,
    // 창의 저장소 폴더 (작업 공간 저장소)
    repoOf: (windowId: number): string | null => slotOf(windowId, PRIMARY_WORKSPACE_ID)?.root ?? null,
    activeOf: (windowId: number): string | null => entries.get(windowId)?.active ?? null,
    // 창에서 agent Host가 있는 대화 (작업 공간 id = 첫 탭, "작업공간id#n" = 더한 탭)
    chatIdsOf: (windowId: number): readonly string[] => slotsOf(windowId).map((slot) => slot.workspaceId),
    // 열린 메인 창 id
    windowIds: (): readonly number[] => list().map((entry) => entry.id),
    historyOf: (windowId: number): readonly string[] => entries.get(windowId)?.history ?? [],
    // 창의 작업 공간별 상태 (Host가 뜬 것만)
    slotsOf: (windowId: number) =>
      slotsOf(windowId).map((slot) => ({
        workspaceId: slot.workspaceId,
        root: slot.root,
        status: slot.status,
        closeGuard: slot.closeGuard,
      })),
    hasSlot: (windowId: number, workspaceId: string): boolean => slotOf(windowId, workspaceId) !== undefined,
    // 창 화면에 (Renderer가 작업 공간별로 나눠 받음)
    sendWindow,
    // 메뉴 명령을 받을 창 (preferredId: 명령을 보낸 창, 설정 창이면 마지막 메인 창). 들어가 있는 작업 공간이 처리
    send: (event: MainEvent, preferredId: number | null = null): void => {
      const entry = target(preferredId);
      entry && sendTo(entry.win, event);
    },
    // 알림 클릭: 알림을 보낸 창을 앞으로 + 그 작업 공간에 들어감 (그 창이 닫혔으면 아무것도 하지 않음)
    reveal: (windowId: number, workspaceId: string, event: MainEvent): void => {
      const entry = entries.get(windowId);
      entry && focus(entry.win);
      entry && enter(entry.id, workspaceId);
      entry && sendTo(entry.win, event);
    },
    // 두 번째 실행·Dock 아이콘: 마지막 창을 앞으로, 없으면 새 창
    focusOrOpen: (): void => {
      const entry = target(null);
      entry ? focus(entry.win) : open();
    },
    stopAll: (): void => {
      live.forEach((supervisor) => supervisor.stop());
      live.clear();
    },
  };
};
