import { workspaceIdOfChat } from "#shared/domain/chat-tabs.mts";
import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  nativeImage,
  Notification,
  session,
  shell,
  systemPreferences,
  webContents,
} from "electron";
import { MAIN_EVENT_CHANNEL, type MainEvent } from "#shared/ipc/main.contract.mts";
import { type HostName, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import type { ShortcutId } from "#shared/shortcuts.mts";
import { type ZoomCommand, nextZoom } from "#shared/domain/zoom.mts";
import type { AppConfig, SettingsScope } from "#shared/domain/config.mts";
import { buildCsp } from "./csp.mts";
import type { Supervisor } from "./hosts/supervisor.mts";
import { registerMainIpc } from "./ipc.mts";
import { applyViewChecks, bringsMainForward, buildAppMenu, closesWindowItself } from "./menu.mts";
import { logger, logsDirOf, setupLogging } from "./log.mts";
import { installProcessErrorHandlers } from "./process-errors.mts";
import { accentColorOf, applyMaterial, applyTheme, applyZoom } from "./native-state.mts";
import { APP_ORIGIN, handleAppScheme, handleFileScheme, registerAppScheme } from "./protocol.mts";
import { hardenSession, hardenWebContents } from "./security.mts";
import { PICK_INJECT_SCRIPT, PREVIEW_PRELOAD, hardenPreviewAttach, hardenPreviewSession } from "./preview.mts";
import { PREVIEW_PARTITION } from "#shared/domain/preview.mts";
import { originOf } from "./origin.mts";
import { loadShellEnv, prependPath } from "./shell-env.mts";
import { inspectTrust } from "../hosts/workspace/trust.mts";
import { type ConfigStore, createConfigStore, createSessionMetaStore, createWorkspaceStore } from "./store.mts";
import { createWorkspaceRegistry } from "./workspaces.mts";
import { type WorkspaceHub, createWorkspaceHub } from "./workspace-hub.mts";
import { createWorkspaceHandlers } from "./workspace-ipc.mts";
import { createSettingsHandlers } from "./settings-ipc.mts";
import { createRsshHandlers } from "./rssh.mts";
import { createRsshWindows } from "./rssh-windows.mts";
import { connectCdp } from "./cdp/cdp-client.mts";
import { createCdpPreview } from "./cdp/cdp-preview.mts";
import { workspaceMenuCommand } from "./workspace-menu.mts";
import { createNotifier, notifySourceKey, parseNotifySource } from "./notify.mts";
import { computeTrustedRoots } from "./trusted-roots.mts";
import { createSettingsWindow, invisibleForE2e, revealWindow } from "./window.mts";
import { type MainWindows, createMainWindows, sendTo } from "./main-windows.mts";

// macOS 창 복원(Persistent UI) 끔: 강제 종료 이력이 있으면 다음 실행 때 "창을 다시 열까요?" 모달이
// 앱 준비 전에 떠서 app.whenReady()를 막음 (16.3 I13). 창·레이아웃 복원은 앱이 config.json으로 직접 함
process.platform === "darwin" && systemPreferences.setUserDefault("ApplePersistenceIgnoreState", "boolean", true);

// 개발 모드에서는 electron-vite가 dev 서버 URL을 주입
const devServerUrl = process.env["ELECTRON_RENDERER_URL"];
const appOrigin = devServerUrl ? originOf(devServerUrl) : APP_ORIGIN;

// 개발 모드는 앱 데이터 폴더를 분리: 설치본과 설정이 섞이지 않고 단일 인스턴스 잠금도 충돌하지 않음
devServerUrl && app.setPath("userData", join(app.getPath("appData"), `${app.getName()}-dev`));

// E2E: 테스트마다 임시 앱 데이터 폴더 (패키징 앱에서는 무시)
const e2eUserData = app.isPackaged ? undefined : process.env["ADE_USER_DATA"];
e2eUserData && app.setPath("userData", e2eUserData);

// 파일 로그: 앱 데이터 폴더가 정해진 뒤 (개발·E2E 폴더 포함)
const logsDir = logsDirOf(app.getPath("userData"));
setupLogging(logsDir);
const mainLog = logger.scope("main");
const openLogs = (): void => void shell.openPath(logsDir);

// 전역 오류: 기록하고 계속 실행. E2E는 대화상자를 띄우지 않음
installProcessErrorHandlers({
  target: process,
  log: (_level, message) => mainLog.error(message),
  notify: (message) =>
    void (
      app.isReady() &&
      import.meta.env.MODE !== "e2e" &&
      dialog
        .showMessageBox({
          type: "error",
          message: "예기치 못한 오류를 기록했습니다. 앱은 계속 실행됩니다.",
          detail: `${message}\n\n자세한 내용은 로그 폴더에 있습니다. 문제가 계속되면 앱을 다시 시작하세요.`,
          buttons: ["로그 폴더 열기", "닫기"],
          defaultId: 1,
          cancelId: 1,
        })
        .then(({ response }) => response === 0 && openLogs())
    ),
});

// 개발 서버 응답에 CSP 헤더 추가 (프로덕션은 protocol.mts에서 처리)
const applyDevCsp = (): void =>
  session.defaultSession.webRequest.onHeadersReceived((details, callback) =>
    callback({
      responseHeaders: { ...details.responseHeaders, "Content-Security-Policy": [buildCsp({ dev: true })] },
    }),
  );

// 모든 창(작업 공간 화면 포함)에 Main 이벤트 전달
const broadcast = (event: MainEvent): void =>
  [...new Set([...BrowserWindow.getAllWindows().map((win) => win.webContents), ...(main.windows?.allContents() ?? [])])]
    .filter((contents) => !contents.isDestroyed())
    .forEach((contents) => contents.send(MAIN_EVENT_CHANNEL, event));

// 설정 창: 하나만 (이미 열려 있으면 앞으로, M5-04). Renderer는 #settings로 설정 화면을 그림
// target: 저장소·작업 공간 범위의 대상 — 마지막으로 설정을 연 메인 창 (목업 12-E)
const settingsWindow: { current: BrowserWindow | null; target: number | null } = { current: null, target: null };
/**
 * @param section - 바로 보여 줄 항목: 새 창이면 주소(#settings/commit)로, 이미 열려 있으면 이벤트로 옮김
 * @param scope - 항목 없이 범위만 (#settings/@repo)
 * @param fromWindow - 연 메인 창 (설정 창 자신이 열면 null → 대상 유지)
 */
const openSettingsWindow = (section?: string, scope?: SettingsScope, fromWindow: number | null = null): void => {
  fromWindow !== null && (settingsWindow.target = fromWindow);
  const existing = settingsWindow.current;
  const open = existing !== null && !existing.isDestroyed();
  open && revealWindow(existing, true);
  // 범위·항목이 없어도 보내 대상(저장소·작업 공간)을 다시 읽게 함
  open &&
    sendTo(existing, {
      type: "settings.navigate",
      ...(section ? { section } : {}),
      ...(scope ? { scope } : {}),
    });
  const win = open ? null : createSettingsWindow();
  const hash = section ? `#settings/${encodeURIComponent(section)}` : scope ? `#settings/@${scope}` : "#settings";
  win && hardenWebContents(win.webContents, appOrigin);
  win && hardenPreviewAttach(win.webContents, PREVIEW_PRELOAD);
  win && void win.loadURL(devServerUrl ? `${devServerUrl}${hash}` : `${APP_ORIGIN}/index.html${hash}`);
  win?.on("focus", () => sendTo(win, { type: "window.focusChanged", focused: true }));
  win?.on("blur", () => sendTo(win, { type: "window.focusChanged", focused: false }));
  win?.webContents.on("did-finish-load", () => applyZoom(win, main.store?.get().appearance.zoom ?? 1));
  win?.on("closed", () => {
    settingsWindow.current = null;
  });
  win && (settingsWindow.current = win);
};

// 메인 창 목록 (여러 창, bootstrap에서 생성)
const main: {
  windows: MainWindows | null;
  store: ConfigStore | null;
  // 작업 공간 허브 (창보다 나중에 만들어짐)
  hub: WorkspaceHub | null;
  // 보기 > 확대·축소·실제 크기 (설정에 저장하고 모든 창에 적용)
  zoom: ((command: ZoomCommand) => void) | null;
} = { windows: null, store: null, hub: null, zoom: null };

// 메뉴 명령: 설정·새 창은 Main이 처리, 나머지는 명령을 보낸(포커스한) 메인 창 Renderer 하나가 처리
const ZOOM_COMMANDS: Readonly<Partial<Record<ShortcutId, ZoomCommand>>> = {
  "view.zoomIn": "in",
  "view.zoomOut": "out",
  "view.zoomReset": "reset",
};

const handleMenuCommand = (command: ShortcutId, preferredId: number | null): void =>
  main.windows && main.hub && workspaceMenuCommand(command, preferredId, main.windows, main.hub)
    ? undefined
    : ZOOM_COMMANDS[command]
      ? main.zoom?.(ZOOM_COMMANDS[command])
      : command === "app.settings"
        ? openSettingsWindow(
            undefined,
            "global",
            main.windows?.allContents().some((contents) => contents.id === preferredId) ? preferredId : null,
          )
        : command === "window.new"
          ? void main.windows?.open()
          : main.windows?.send({ type: "menu.command", command }, preferredId);

// E2E 투명 모드: Dock·앱 전환에 나타나지 않는 보조 앱으로 실행해 앞으로 오거나 포커스를 뺏지 않음
invisibleForE2e() && app.setActivationPolicy("accessory");

// E2E에서 보낸 알림 기록 (실제 알림 대신)
const e2eNotifications: { title: string; body: string; click: () => void; closed: boolean }[] = [];
import.meta.env.MODE === "e2e" &&
  ((globalThis as { __adeNotifications?: unknown }).__adeNotifications = e2eNotifications);

// 첨부 업로드 폴더 (앱 데이터 폴더 아래, ARCH 부록 uploads/)
const uploadsDirOf = (): string => join(app.getPath("userData"), "uploads");
// 리버스 SSH 대화의 작업 폴더 (목업 19): 프로젝트와 분리 — 대화 기록이 프로젝트 대화 목록에 섞이지 않고, 프로젝트 파일·CLAUDE.md도 맥락에 들어가지 않음
const rsshDirOf = (): string => join(app.getPath("userData"), "rssh");

// 시작 단계 시간 기록 (ADE_TRACE=1, E2E main.log에서 기동 지연 진단용, 16.3 I13)
const startedAt = Date.now();
const trace = (step: string): void =>
  void (process.env["ADE_TRACE"] && mainLog.info(`[trace] ${Date.now() - startedAt}ms ${step}`));

const bootstrap = async (): Promise<void> => {
  trace("bootstrap");
  registerAppScheme();
  app.on("second-instance", () => main.windows?.focusOrOpen());
  // 로그인 셸 환경은 앱 준비와 병렬로 읽음 (3.3)
  // E2E 빌드: 가짜 gh 등 테스트 CLI 폴더를 Host PATH 맨 앞에 (일반 빌드는 이 분기가 제거됨)
  const e2eBin = import.meta.env.MODE === "e2e" ? process.env["ADE_E2E_BIN_DIR"] : undefined;
  const envReady = loadShellEnv().then((env) => (e2eBin ? prependPath(env, e2eBin) : env));
  await app.whenReady();
  trace("whenReady");

  hardenSession(session.defaultSession);
  hardenPreviewSession(session.fromPartition(PREVIEW_PARTITION));
  devServerUrl ? applyDevCsp() : handleAppScheme(join(import.meta.dirname, "../renderer"));
  // 로컬 이미지 미리보기: 창이 열어 둔 프로젝트 안 이미지만 (창 목록은 나중에 준비되므로 요청 때 읽음)
  handleFileScheme(() => main.windows?.roots() ?? []);
  const store = await createConfigStore({ file: join(app.getPath("userData"), "config.json") });
  main.store = store;
  // SDK additionalDirectories는 있는 폴더여야 함
  await mkdir(uploadsDirOf(), { recursive: true });
  await mkdir(rsshDirOf(), { recursive: true });
  const sessionMeta = await createSessionMetaStore({ file: join(app.getPath("userData"), "sessions.json") });
  trace("store");
  applyTheme(store.get().appearance);
  // 새로 만드는 창(메인·설정)도 재질 설정을 따름
  app.on("browser-window-created", (_event, created) => applyMaterial(created, store.get().appearance));
  // 메뉴는 누를 때 포커스한 메인 창이 받음
  Menu.setApplicationMenu(
    buildAppMenu(
      (command, target) =>
        // ⌘W·⇧⌘W를 설정 창처럼 메인 창이 아닌 곳에서 누르면 그 창을 닫음
        // (메인 창 명령으로 보내면 보이지 않는 마지막 메인 창의 탭이나 창이 닫혔음)
        closesWindowItself(command, target, main.windows?.idOfWindow(target) ?? null)
          ? target?.close()
          : (bringsMainForward(command, target, main.windows?.idOfWindow(target) ?? null) &&
              main.windows?.focusOrOpen(),
            handleMenuCommand(command, main.windows?.idOfWindow(target) ?? null)),
      openLogs,
    ),
  );

  // Agent·Workspace Host에 신뢰 루트 전송 (준비·재시작·신뢰 변경 시, D8). Workspace는 TS 서버 실행 여부에 사용
  const TRUST_HOSTS = ["agent", "workspace"] as const;
  const sendTrustedRoots = async (supervisor: Supervisor, hosts: readonly HostName[] = TRUST_HOSTS): Promise<void> => {
    // 리버스 SSH 작업 폴더는 앱이 만든 빈 폴더라 늘 신뢰 (프로젝트 hooks·MCP가 없음)
    const roots = [
      ...(await computeTrustedRoots(store.get(), async (root) => (await inspectTrust(root)).hash)),
      rsshDirOf(),
    ];
    hosts.forEach((host) => supervisor.sendControl(host, { type: "trusted-roots", roots }));
  };
  // Agent Host에 claude 수동 경로 전송 (준비·재시작·경로 변경·업데이트 시): 경로 캐시와 모델 목록을 비움
  const sendCliConfig = (supervisor: Supervisor): void =>
    supervisor.sendControl("agent", { type: "cli-config", path: store.get().cli.path });
  const notifier = createNotifier({
    isFocused: () => BrowserWindow.getFocusedWindow() !== null,
    show: (title, body, onClick) => {
      // E2E 빌드: 실제 알림을 띄우지 않고 기록 (테스트가 app.evaluate로 확인)
      const e2e = import.meta.env.MODE === "e2e";
      const record = { title, body, click: onClick, closed: false };
      e2e && e2eNotifications.push(record);
      const notification = e2e ? null : new Notification({ title, body });
      notification?.on("click", onClick);
      // macOS 알림은 서명이 깨지면 조용히 실패함 (Electron 42+ UNNotification): 원인을 로그로 (배지는 그대로 남음)
      notification?.on("failed", (_event, error) => mainLog.warn(`알림을 띄우지 못함: ${error}`));
      notification?.show();
      return () => {
        record.closed = true;
        notification?.close();
      };
    },
    setBadge: (text) => app.dock?.setBadge(text),
    // 알림을 누르면 알림을 보낸 창을 앞으로 가져오고 대상(승인 카드)으로
    onClick: (kind, source) => {
      // 출처는 대화 탭 (작업 공간에 들어가고 그 탭이 받음)
      const { windowId, workspaceId } = parseNotifySource(source);
      main.windows?.reveal(windowId, workspaceIdOfChat(workspaceId), { type: "notify.clicked", kind, workspaceId });
    },
  });
  const windows = createMainWindows({
    appOrigin,
    pageUrl: devServerUrl ?? `${APP_ORIGIN}/index.html`,
    store,
    envReady,
    // 첨부 업로드 폴더를 Agent Host에 알림 (additionalDirectories, UP-03)
    // ADE_TRACE: Host도 이벤트 루프 지연을 기록 (로그인 셸 환경에는 없을 수 있어 직접 넘김)
    // E2E: 셸 정리 유예를 짧게 (새로고침 뒤 고아 셸 정리 시나리오)
    hostEnv: {
      ADE_UPLOADS_DIR: uploadsDirOf(),
      ...(process.env["ADE_TRACE"] ? { ADE_TRACE: "1" } : {}),
      ...(import.meta.env.MODE === "e2e" && process.env["ADE_ORPHAN_GRACE_MS"]
        ? { ADE_ORPHAN_GRACE_MS: process.env["ADE_ORPHAN_GRACE_MS"] }
        : {}),
    },
    onHostReady: (supervisor, host) => {
      TRUST_HOSTS.some((name) => name === host) && void sendTrustedRoots(supervisor, [host]);
      host === "agent" && sendCliConfig(supervisor);
    },
    // 닫힌 창의 승인 대기는 배지에서 제외
    onClosed: (id) => {
      notifier.forgetWindow(id);
      main.hub?.forgetWindow(id);
    },
    // 작업 공간 (설계 PARALLEL-WORKTREE-UX): Host 상태 요약·들어감·화면 닫힘
    onStatus: (windowId, workspaceId, summary) => main.hub?.onStatus(windowId, workspaceId, summary),
    onEntered: (windowId, workspaceId) => main.hub?.onEntered(windowId, workspaceId),
    hostEnvOf: (windowId, workspaceId) => main.hub?.hostEnvOf(windowId, workspaceId) ?? {},
    onSlotClosed: (windowId, workspaceId) => {
      notifier.forget(notifySourceKey(windowId, workspaceId));
      main.hub?.onSlotClosed(windowId, workspaceId);
    },
    onViewState: (state) => applyViewChecks(Menu.getApplicationMenu(), state),
    // 기본 버튼은 취소 (데이터를 잃는 쪽이 아님). E2E 투명 모드는 대화상자가 화면에 뜨므로 묻지 않음
    confirmClose: (win, prompt) =>
      invisibleForE2e() ||
      dialog.showMessageBoxSync(win, {
        type: "warning",
        message: prompt.message,
        detail: prompt.detail,
        buttons: ["취소", prompt.confirm],
        defaultId: 0,
        cancelId: 0,
      }) === 1,
    log: (level, message) => logger.scope("window")[level](message),
    // Renderer가 1분 안에 계속 죽음: 자동으로 다시 불러오지 않고 사용자에게 선택을 맡김
    onRendererGiveUp: (win) =>
      void dialog
        .showMessageBox(win, {
          type: "error",
          message: "창이 계속 종료되어 다시 불러오지 않았습니다.",
          detail: "메모리가 부족하거나 오류가 반복되는 것일 수 있습니다. 로그 폴더에서 원인을 확인할 수 있습니다.",
          buttons: ["다시 불러오기", "로그 폴더 열기", "창 닫기"],
          defaultId: 0,
        })
        .then(({ response }) =>
          win.isDestroyed()
            ? undefined
            : response === 0
              ? win.webContents.reload()
              : response === 1
                ? openLogs()
                : win.close(),
        ),
    trace,
  });
  main.windows = windows;
  // 작업 공간 레지스트리·허브 (설계 13.2)
  const workspaceStore = await createWorkspaceStore({ file: join(app.getPath("userData"), "workspaces.json") });
  const registry = createWorkspaceRegistry({
    store: workspaceStore,
    // E2E: 작업 공간 폴더를 테스트 데이터 폴더 아래로 (사용자 홈에 만들지 않게)
    ...(import.meta.env.MODE === "e2e" && process.env["ADE_E2E_HOME"] ? { home: process.env["ADE_E2E_HOME"] } : {}),
  });
  // 예전 전역 커밋 규칙·보호 브랜치·리뷰 스킬을 열어 본 저장소에 한 번 복사 (config v1 → v2, 목업 12-E)
  const seed = store.get().legacyRepoSeed;
  seed &&
    (await registry
      .seedSettings(
        seed,
        store.get().recentProjects.map((project) => project.root),
      )
      .then(() => store.clearLegacyRepoSeed()));
  const hub = createWorkspaceHub({
    windows,
    registry,
    config: store,
    shellEnv: envReady,
    trustHash: async (root) => (await inspectTrust(root)).hash,
    onTrustChanged: () =>
      void windows
        .supervisors()
        .then((supervisors) => supervisors.forEach((supervisor) => sendTrustedRoots(supervisor))),
    revealPath: (path) => shell.showItemInFolder(path),
    maxRunning: () => store.get().workspaces.maxRunning,
    // 보고 있지 않은 작업 공간의 주의 (설계 9장): 앱 안 Toast는 창 화면에 (들어가 있는 작업 공간이 띄움)
    onAttention: (windowId, workspace, kind, summary) => {
      const active = windows.activeOf(windowId);
      const text = kind === "approval" ? summary.approvalTitle : summary.lastText;
      active !== workspace.id &&
        windows.sendWindow(windowId, {
          type: "workspaces.attention",
          id: workspace.id,
          name: workspace.name,
          kind,
          text,
        });
      // 그 작업 공간 화면을 아직 열지 않았으면 그 화면이 보내던 시스템 알림을 Main이 대신
      const unopened = !windows.slotsOf(windowId).some((slot) => slot.workspaceId === workspace.id && slot.root);
      unopened &&
        (kind === "approval" || kind === "question") &&
        notifier.notify(
          "approval",
          kind === "approval"
            ? `승인 대기 ${summary.pendingApprovals}건 · ${workspace.name}`
            : `Claude가 묻습니다 · ${workspace.name}`,
          text ?? "",
          notifySourceKey(windowId, workspace.id),
        );
    },
  });
  main.hub = hub;
  // 설정이 바뀌면 외관·배율을 모든 창에 (설정 창의 변경·메뉴 확대 공용)
  // 현재 배율은 메모리에서 바로 갱신: 저장이 끝나기 전에 ⌘+를 연달아 누르면 같은 값에서 계산돼 단계를 건너뛰었음
  // saved: 이 메뉴 경로가 마지막으로 저장한 값 — 설정에 다른 값이 오면 설정 창에서 바꾼 것(외부 변경)
  const zoomState = { current: store.get().appearance.zoom, saved: store.get().appearance.zoom };
  const settingsChanged = (config: AppConfig, zoomFromSettings = false): void => {
    // 설정 창이 외관을 바꿨을 때만 배율을 받아들임: 모델 목록 기록 등 다른 경로가 들고 온 설정은 커밋 당시 사본이라
    // 늦게 도착하면 옛 배율(예: 1.25)을 실어 와 메뉴로 바꾼 배율을 되돌렸음 (128·151회차 확대·축소 불안정)
    const external = zoomFromSettings && config.appearance.zoom !== zoomState.saved;
    external && Object.assign(zoomState, { current: config.appearance.zoom, saved: config.appearance.zoom });
    applyTheme(config.appearance);
    BrowserWindow.getAllWindows().forEach((target) => applyMaterial(target, config.appearance));
    BrowserWindow.getAllWindows().forEach((target) => applyZoom(target, zoomState.current));
    // 창들에는 지금 배율로 (옛 사본의 배율을 설정 창에 보이지 않게)
    broadcast({
      type: "settings.changed",
      config: { ...config, appearance: { ...config.appearance, zoom: zoomState.current } },
    });
    broadcast({ type: "native.accentChanged", color: accentColorOf(config.appearance) });
  };
  // 저장은 한 번에 하나씩, 실행 시점의 메모리 값으로 (동시에 저장하면 늦게 끝난 옛 값이 최종이 되거나 메모리를 되돌렸음)
  const zoomSave = { chain: Promise.resolve() };
  main.zoom = (command) => {
    zoomState.current = nextZoom(zoomState.current, command);
    BrowserWindow.getAllWindows().forEach((target) => applyZoom(target, zoomState.current));
    zoomSave.chain = zoomSave.chain.then(async () => {
      // 설정 갱신은 최상위 키를 통째로 바꾸므로 외관 전체를 넘김 (테마·재질 유지)
      const zoom = zoomState.current;
      const result = await store.updateSettings({ appearance: { ...store.get().appearance, zoom } });
      result.ok && (zoomState.saved = zoom);
      // 저장하는 사이 또 눌렀으면 지금 메모리 값이 기준
      result.ok &&
        settingsChanged({ ...result.value, appearance: { ...result.value.appearance, zoom: zoomState.current } });
    });
  };
  // E2E: 작업 공간 허브·창 (스파이크·작업 공간 시나리오에서 Main 상태를 직접 확인)
  import.meta.env.MODE === "e2e" && ((globalThis as { __adeWorkspaces?: unknown }).__adeWorkspaces = { hub, windows });
  // E2E: 첫 창의 Host PID (크래시·재시작 시나리오에서 프로세스를 직접 종료)
  import.meta.env.MODE === "e2e" &&
    ((globalThis as { __adeHostPid?: unknown }).__adeHostPid = async (host: HostName) =>
      (await windows.supervisors())[0]?.pidOf(host));
  // GPU·네트워크 등 Electron 보조 프로세스 비정상 종료 기록
  app.on(
    "child-process-gone",
    (_event, details) =>
      void (details.reason !== "clean-exit" && mainLog.warn(`보조 프로세스 종료: ${details.type} ${details.reason}`)),
  );
  app.on("will-quit", windows.stopAll);
  windows.open();

  // 리버스 SSH 창 (목업 19): 메인 창과 따로인 pty Host, 창이 열리고 닫히면 목록의 "창 열림" 갱신
  const rssh = createRsshWindows({
    envReady,
    appOrigin,
    pageUrl: devServerUrl ?? `${APP_ORIGIN}/index.html`,
    zoom: () => store.get().appearance.zoom,
    onChange: (open) => broadcast({ type: "rssh.windows", open }),
    log: (level, message) => mainLog[level](message),
  });
  app.on("will-quit", rssh.stop);
  // 리버스 SSH 명령: 대화가 쓰는 공유 연결은 마지막 대화가 떠나거나 앱을 끝낼 때 닫음
  const rsshCommands = createRsshHandlers({
    shellEnv: envReady,
    openWindow: rssh.open,
    openAliases: rssh.aliases,
    layout: () => store.get().rssh,
    askpassPath: join(app.getPath("userData"), "ssh-askpass.sh"),
    workdir: rsshDirOf(),
  });
  app.on("will-quit", rsshCommands.closeAll);
  // Electron 앱 프리뷰 (설계 UI-MODE-ELECTRON 5.1): 앱을 끝내면 모든 연결을 닫고 에뮬레이션을 되돌림
  const cdpPreview = createCdpPreview({
    // 리다이렉트로 다른 곳에 가지 않게, 1MB 넘는 응답은 버림
    fetchJson: (url) =>
      fetch(url, { signal: AbortSignal.timeout(2_000), redirect: "error" })
        .then((response) => response.text())
        .then((text): unknown =>
          text.length > 1_000_000 ? Promise.reject(new Error("CDP 목록 응답이 너무 큽니다.")) : JSON.parse(text),
        ),
    connect: (wsUrl) => connectCdp(wsUrl),
    now: Date.now,
    setTimer: (run, ms) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    send: (senderId, event) => {
      const target = webContents.fromId(senderId);
      target && !target.isDestroyed() && target.send(MAIN_EVENT_CHANNEL, event);
    },
    decodeImage: (bytes) => {
      const image = nativeImage.createFromBuffer(Buffer.from(bytes));
      return {
        size: image.getSize(),
        crop: (box) => {
          const cropped = image.crop(box);
          return { data: cropped.toPNG().toString("base64"), ...cropped.getSize() };
        },
      };
    },
    // 빌드 산출물이라 늘 있음 (preview.cjs와 같은 폴더)
    pickSource: readFileSync(PICK_INJECT_SCRIPT, "utf8"),
  });
  app.on("will-quit", cdpPreview.closeAll);

  registerMainIpc({
    appOrigin,
    // SSH 창은 SSH용 Host, 나머지는 그 창의 작업 공간 Host
    supervisorOf: (contents, workspaceId) => rssh.supervisorOf(contents) ?? windows.supervisorOf(contents, workspaceId),
    // 저장소 폴더 작업 공간이 연 프로젝트가 바뀌면 작업 공간 저장소도 (설계 13.2)
    windows: {
      ...windows,
      setProject: (contents, workspaceId, root) => {
        windows.setProject(contents, workspaceId, root);
        void hub
          .attachProject(contents, workspaceId, root)
          .catch((error: unknown) =>
            mainLog.error(`작업 공간 연결 실패: ${error instanceof Error ? error.stack : String(error)}`),
          );
      },
    },
    notifySourceOf: hub.notifySourceOf,
    workspaceHandlers: createWorkspaceHandlers(
      hub,
      // 새 창으로 떼어내기 (P4)
      async (windowId, id) => {
        const result = hub.detach(windowId, id);
        return result.ok ? ok({}) : err(ipcError("HANDLER_FAILED", result.error));
      },
      () => store.get().workspaces.maxRunning,
    ),
    store,
    sessionMeta,
    uploadsDir: uploadsDirOf(),
    notifier,
    shellEnv: envReady,
    log: (level, message) => logger.scope("renderer")[level](message),
    onOpenSettings: (section, scope, sender) =>
      openSettingsWindow(section, scope, sender ? hub.windowOf(sender) : null),
    settingsHandlers: createSettingsHandlers({
      hub,
      registry,
      targetWindow: () => {
        const target = settingsWindow.target;
        // 대상 창이 닫혔으면 지금 남은 메인 창
        return target !== null && windows.allContents().some((contents) => contents.id === target)
          ? target
          : (windows.allContents()[0]?.id ?? null);
      },
      onRepoSettingsChanged: (repo, settings) => broadcast({ type: "repoSettings.changed", repo, settings }),
    }),
    rsshHandlers: rsshCommands.handlers,
    cdpHandlers: cdpPreview.handlers,
    // 설정 창에서 보낸 메인 창 명령(로그인 터미널 등)은 메인 창을 앞으로 (메뉴 클릭과 같은 규칙)
    onMenuCommand: (command, sender) => {
      const from = BrowserWindow.fromWebContents(sender) ?? undefined;
      bringsMainForward(command, from, main.windows?.idOfWindow(from) ?? null) && main.windows?.focusOrOpen();
      handleMenuCommand(command, sender.id);
    },
    onProjectChanged: () =>
      void windows
        .supervisors()
        .then((supervisors) => supervisors.forEach((supervisor) => sendTrustedRoots(supervisor))),
    onCliChanged: () =>
      void windows.supervisors().then((supervisors) => supervisors.forEach((supervisor) => sendCliConfig(supervisor))),
    onSettingsChanged: settingsChanged,
  });

  // macOS: Dock 아이콘 클릭 시 창이 없으면 다시 생성
  app.on("activate", () => windows.count() === 0 && windows.open());
};

// 단일 인스턴스 잠금 (4.1)
trace("lock");
app.requestSingleInstanceLock() ? void bootstrap() : app.quit();

app.on("window-all-closed", () => process.platform !== "darwin" && app.quit());
