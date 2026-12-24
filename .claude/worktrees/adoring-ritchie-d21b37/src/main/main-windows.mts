import type { BrowserWindow } from "electron";
import { type BaseWindow, type WebContents, screen } from "electron";
import { MAIN_EVENT_CHANNEL, type MainEvent } from "#shared/ipc/main.contract.mts";
import type { HostName } from "#shared/ipc/rpc.mts";
import { createSupervisor, type Supervisor } from "./hosts/supervisor.mts";
import { applyZoom, watchNativeState, accentColorOf } from "./native-state.mts";
import { hardenWebContents } from "./security.mts";
import type { ShellEnv } from "./shell-env.mts";
import type { ConfigStore } from "./store.mts";
import { createMainWindow, revealWindow } from "./window.mts";
import { cascadePosition, targetWindowOf, windowUrlOf, windowWithRoot } from "./window-model.mts";
import { recordCrash } from "./crash-policy.mts";
import { type ClosePrompt, type CloseGuard, NO_GUARD, closePromptOf } from "#shared/domain/close-guard.mts";
import { INITIAL_VIEW_STATE, type ViewState } from "#shared/domain/view-state.mts";

// 메인 창 하나: 창마다 Host 세트(agent·workspace·pty)를 따로 둠 (Host 하나 = 창 하나 = 프로젝트 하나)
type MainWindowEntry = {
  readonly id: number;
  readonly win: BrowserWindow;
  // 창 표시 후 생성 (13장), 그 전에 창이 닫히면 null
  readonly supervisor: Promise<Supervisor | null>;
  // Renderer가 알린 열린 프로젝트 (시작 화면이면 null)
  readonly root: string | null;
  // Renderer가 알린 닫기 전 확인 상태 (저장 안 한 파일·실행 중)
  readonly closeGuard: CloseGuard;
  // Renderer가 알린 보기 상태 (포커스하면 메뉴 체크에 반영)
  readonly viewState: ViewState;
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

/**
 * 메인 창 목록 관리 (여러 창): 창별 Host 생성·정리, 열린 프로젝트 추적, 명령 대상 창 선택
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
  log = () => undefined,
  trace = () => undefined,
}: MainWindowsOptions) => {
  const entries = new Map<number, MainWindowEntry>();
  const state = { lastFocused: null as number | null };
  // 실행 중인 Host 세트 (앱 종료 시 동기로 정리)
  const live = new Set<Supervisor>();

  const list = (): readonly MainWindowEntry[] => [...entries.values()];
  const update = (id: number, patch: Partial<Pick<MainWindowEntry, "root" | "closeGuard" | "viewState">>): void => {
    const entry = entries.get(id);
    entry && entries.set(id, { ...entry, ...patch });
  };

  // 창 표시 후 이 창 전용 Host 생성. 기다리는 사이 창이 닫혔으면 만들지 않음
  const startHosts = (win: BrowserWindow): Promise<Supervisor | null> =>
    new Promise((resolve) =>
      win.once(
        "ready-to-show",
        () =>
          void envReady.then((env) => {
            const supervisor: Supervisor | null = win.isDestroyed()
              ? null
              : createSupervisor({
                  env: { ...env, ...hostEnv },
                  onCrash: (host, exitCode, restarting) => {
                    log(restarting ? "warn" : "error", `${host} Host 종료 (코드 ${exitCode}, 재시작 ${restarting})`);
                    sendTo(win, { type: "host.crashed", host, exitCode, restarting });
                  },
                  onReady: (host) => supervisor && onHostReady(supervisor, host),
                  log: (host, level, line) => log(level, `${host}: ${line}`),
                });
            supervisor?.start();
            supervisor && live.add(supervisor);
            resolve(supervisor);
          }),
      ),
    );

  const focus = (win: BrowserWindow): void => {
    win.isMinimized() && win.restore();
    revealWindow(win, true);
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
    void win.loadURL(windowUrlOf(pageUrl, root));
    trace("window");
    win.once("ready-to-show", () => trace("ready-to-show"));
    entries.set(id, { id, win, supervisor: startHosts(win), root: null, closeGuard: NO_GUARD, viewState: INITIAL_VIEW_STATE });

    // 창 포커스·강조 색은 창마다 구독해 그 창에만 전달
    const unwatch = watchNativeState(
      win,
      () => store.get().appearance,
      (event) => sendTo(win, event),
    );
    win.on("focus", () => {
      state.lastFocused = id;
      onViewState(entries.get(id)?.viewState ?? INITIAL_VIEW_STATE);
    });
    // 새로고침 포함, 문서가 로드될 때마다 현재 강조 색·포커스 전달
    win.webContents.on("did-finish-load", () => {
      sendTo(win, { type: "native.accentChanged", color: accentColorOf(store.get().appearance) });
      sendTo(win, { type: "window.focusChanged", focused: win.isFocused() });
      sendTo(win, { type: "window.fullScreenChanged", fullScreen: win.isFullScreen() });
      applyZoom(win, store.get().appearance.zoom);
    });
    // Renderer 크래시(OOM 등): 빈 창으로 두지 않고 다시 불러옴. Host는 그대로 두고 새 문서가 다시 연결
    const rendererCrashes: { times: readonly number[] } = { times: [] };
    win.webContents.on("render-process-gone", (_event, details) => {
      log("error", `Renderer 종료: ${details.reason} (코드 ${details.exitCode})`);
      const crashed = details.reason !== "clean-exit";
      rendererCrashes.times = crashed
        ? recordCrash(rendererCrashes.times, Date.now(), RENDERER_CRASH_WINDOW_MS)
        : rendererCrashes.times;
      const recover = crashed && rendererCrashes.times.length <= MAX_RENDERER_RECOVERIES;
      recover && !win.isDestroyed() && win.webContents.reload();
      crashed && !recover && onRendererGiveUp(win);
    });
    win.webContents.on("unresponsive", () => log("warn", "Renderer 응답 없음"));
    // ⌘W·닫기 버튼·⌘Q: 저장 안 한 변경이나 실행 중인 작업을 말없이 잃지 않게 확인 (HIG)
    win.on("close", (event) => {
      const prompt = closePromptOf(entries.get(id)?.closeGuard ?? NO_GUARD);
      prompt && !confirmClose(win, prompt) && event.preventDefault();
    });
    win.on("closed", () => {
      const entry = entries.get(id);
      entries.delete(id);
      state.lastFocused === id && (state.lastFocused = null);
      unwatch();
      void entry?.supervisor.then((supervisor) => {
        supervisor?.stop();
        supervisor && live.delete(supervisor);
      });
      onClosed(id);
    });
    return win;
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

  return {
    open,
    // 설정 창을 제외한 메인 창들
    windows: (): readonly BrowserWindow[] => list().map((entry) => entry.win),
    // 창들에 지금 열린 프로젝트 루트 (이미지 미리보기 프로토콜의 경로 가드)
    roots: (): readonly string[] => list().flatMap((entry) => (entry.root ? [entry.root] : [])),
    count: (): number => entries.size,
    supervisorOf: (contents: WebContents): Promise<Supervisor | null> =>
      entries.get(contents.id)?.supervisor ?? Promise.resolve(null),
    // 모든 창의 Host (신뢰 루트 재전송)
    supervisors: async (): Promise<readonly Supervisor[]> =>
      (await Promise.all(list().map((entry) => entry.supervisor))).filter((value) => value !== null),
    // 창이 나타내는 폴더를 macOS에 알림 (창 메뉴의 폴더 아이콘, 제목 표시줄 경로 메뉴)
    setCloseGuard: (contents: WebContents, closeGuard: CloseGuard): void => update(contents.id, { closeGuard }),
    // 마지막으로 포커스한 창이면 메뉴에 바로 반영 (메뉴는 앱에 하나)
    setViewState: (contents: WebContents, viewState: ViewState): void => {
      update(contents.id, { viewState });
      (state.lastFocused === contents.id || entries.size === 1) && onViewState(viewState);
    },
    setProject: (contents: WebContents, root: string | null): void => {
      update(contents.id, { root });
      entries.get(contents.id)?.win.setRepresentedFilename?.(root ?? "");
    },
    /**
     * 다른 창에 이미 열린 프로젝트면 그 창을 앞으로
     * @returns 앞으로 가져왔는지
     */
    focusProject: (root: string, exceptId: number | null): boolean => {
      const id = windowWithRoot(list(), root, exceptId);
      const found = id === null ? undefined : entries.get(id);
      found && focus(found.win);
      return found !== undefined;
    },
    // 새 창에서 열기: 이미 열린 프로젝트면 그 창으로
    openProject: (root: string | null): void => {
      const id = root === null ? null : windowWithRoot(list(), root);
      const found = id === null ? undefined : entries.get(id);
      found ? focus(found.win) : open(root);
    },
    idOfWindow,
    // 메뉴 명령을 받을 창 (preferredId: 명령을 보낸 창, 설정 창이면 마지막 메인 창)
    send: (event: MainEvent, preferredId: number | null = null): void => {
      const entry = target(preferredId);
      entry && sendTo(entry.win, event);
    },
    // 알림 클릭: 알림을 보낸 창을 앞으로
    reveal: (id: number, event: MainEvent): void => {
      const entry = target(id);
      entry && focus(entry.win);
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
