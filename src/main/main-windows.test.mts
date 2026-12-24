import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultConfig } from "#shared/domain/config.mts";
import type { ClosePrompt } from "#shared/domain/close-guard.mts";
import { type AgentStatusSummary, IDLE_AGENT_STATUS } from "#shared/domain/workspace-status.mts";

// 가짜 BrowserWindow: 창 이벤트(ready-to-show·closed)를 테스트가 흉내냄
const createFakeWindow = (id: number) => {
  const win = new EventEmitter();
  const state = { destroyed: false };
  const webContents = Object.assign(new EventEmitter(), {
    id,
    send: vi.fn(),
    reload: vi.fn(),
    focus: vi.fn(),
    isDestroyed: () => state.destroyed,
    setZoomFactor: vi.fn(),
  });
  return Object.assign(win, {
    webContents,
    isDestroyed: () => state.destroyed,
    isFocused: () => false,
    isMinimized: () => false,
    restore: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
    loadURL: vi.fn(async () => undefined),
    getBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }),
    isFullScreen: () => false,
    setRepresentedFilename: vi.fn(),
    close: (): void => {
      state.destroyed = true;
      win.emit("closed");
    },
  });
};

const mocks = vi.hoisted(() => ({
  windows: [] as unknown[],
  supervisors: [] as {
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    sendControl: ReturnType<typeof vi.fn>;
  }[],
  supervisorOptions: [] as {
    onCrash: (host: string, exitCode: number, restarting: boolean) => void;
    onReport: (host: string, report: { type: string; summary: unknown }) => void;
    onReady?: (host: string) => void;
    log?: (host: string, level: string, line: string) => void;
  }[],
}));

vi.mock("electron", () => ({
  screen: { getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) },
}));
vi.mock("./security.mts", () => ({ hardenWebContents: vi.fn() }));
vi.mock("./native-state.mts", () => ({
  watchNativeState: () => () => undefined,
  accentColorOf: () => null,
  applyZoom: () => undefined,
}));
vi.mock("./window.mts", () => ({
  secureWebPreferences: {},
  createMainWindow: () => {
    const win = createFakeWindow(mocks.windows.length + 1);
    mocks.windows.push(win);
    return win;
  },
  // 테스트 환경(일반 모드)의 창 표시: 보이고 포커스
  revealWindow: (win: { show: () => void; focus: () => void }, focus = false) => {
    win.show();
    focus && win.focus();
  },
}));
vi.mock("./hosts/supervisor.mts", () => ({
  createSupervisor: (options: (typeof mocks.supervisorOptions)[number]) => {
    mocks.supervisorOptions.push(options);
    const supervisor = { start: vi.fn(), stop: vi.fn(), connectRenderer: vi.fn(), sendControl: vi.fn() };
    mocks.supervisors.push(supervisor);
    return supervisor;
  },
}));

const { createMainWindows } = await import("./main-windows.mts");

type FakeWindow = ReturnType<typeof createFakeWindow>;
const windowAt = (index: number): FakeWindow =>
  (mocks.windows[index] as FakeWindow | undefined) ?? expect.unreachable(`${index}번 창 없음`);

type SetupOptions = Partial<Parameters<typeof createMainWindows>[0]>;

const setup = (options: SetupOptions = {}) => {
  const onClosed = vi.fn();
  const onRendererGiveUp = vi.fn();
  const log = vi.fn();
  const manager = createMainWindows({
    appOrigin: "app://ade",
    pageUrl: "app://ade/index.html",
    store: { get: defaultConfig } as never,
    envReady: Promise.resolve({ PATH: "/bin" }),
    hostEnv: {},
    onHostReady: vi.fn(),
    onClosed,
    onRendererGiveUp,
    log,
    ...options,
  });
  return { manager, onClosed, onRendererGiveUp, log };
};

// Host 생성·제어 전송 대기 (envReady·supervisor Promise 이후)
const flush = (): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, 0));

// 창 표시 → Host 생성 (envReady 이후)
const show = async (win: FakeWindow): Promise<void> => {
  win.emit("ready-to-show");
  await flush();
};

// 작업 공간 Host 상태 보고 (응답 중·승인 대기)
const reportStatus = (index: number, patch: Partial<AgentStatusSummary>): void =>
  (mocks.supervisorOptions[index] ?? expect.unreachable(`${index}번 Host 옵션 없음`)).onReport("agent", {
    type: "agent-status",
    summary: { ...IDLE_AGENT_STATUS, ...patch },
  });

// 작업 공간 Host에 보낸 보이기 제어 (마지막 값)
const lastVisibility = (index: number, target = "workspace"): unknown =>
  mocks.supervisors[index]?.sendControl.mock.calls.filter(([host]) => host === target).at(-1)?.[1];

describe("createMainWindows", () => {
  beforeEach(() => {
    mocks.windows.length = 0;
    mocks.supervisors.length = 0;
    mocks.supervisorOptions.length = 0;
  });

  it("창이 표시된 뒤에 그 창 전용 Host 세트를 띄움", async () => {
    const { manager } = setup();
    manager.open();
    expect(mocks.supervisors).toHaveLength(0);
    await show(windowAt(0));
    expect(mocks.supervisors).toHaveLength(1);
    expect(mocks.supervisors[0]?.start).toHaveBeenCalledTimes(1);
    expect(await manager.supervisorOf(windowAt(0).webContents as never, "main")).toBe(mocks.supervisors[0]);
    // 메인 창이 아닌 화면(설정 창)은 Host 없음
    expect(await manager.supervisorOf({ id: 999 } as never, "main")).toBeNull();
  });

  it("표시되기 전에 창이 닫히면 Host를 만들지 않음 (고아 방지)", async () => {
    const { manager, onClosed } = setup();
    manager.open();
    windowAt(0).close();
    await show(windowAt(0));
    expect(mocks.supervisors).toHaveLength(0);
    expect(onClosed).toHaveBeenCalledWith(1);
    expect(manager.count()).toBe(0);
  });

  it("창을 닫으면 그 창의 Host만 멈춤 (창의 모든 작업 공간 포함)", async () => {
    const { manager } = setup();
    manager.open();
    manager.open();
    await show(windowAt(0));
    await show(windowAt(1));
    manager.enter(1, "w1");
    await flush();
    windowAt(0).close();
    await flush();
    expect(mocks.supervisors[0]?.stop).toHaveBeenCalledTimes(1);
    expect(mocks.supervisors[2]?.stop).toHaveBeenCalledTimes(1);
    expect(mocks.supervisors[1]?.stop).not.toHaveBeenCalled();
    expect(manager.count()).toBe(1);
    expect(manager.slotsOf(1)).toEqual([]);
  });

  it("이미 열린 프로젝트를 새 창에서 열면 새로 만들지 않고 그 창을 앞으로", () => {
    const { manager } = setup();
    manager.open();
    manager.setProject(windowAt(0).webContents as never, "main", "/proj");
    manager.openProject("/proj");
    expect(mocks.windows).toHaveLength(1);
    expect(windowAt(0).focus).toHaveBeenCalled();
    manager.openProject("/other");
    expect(mocks.windows).toHaveLength(2);
  });

  it("focusProject는 요청한 창 자신은 제외", () => {
    const { manager } = setup();
    manager.open();
    manager.setProject(windowAt(0).webContents as never, "main", "/proj");
    expect(manager.focusProject("/proj", 1)).toBe(false);
    expect(manager.focusProject("/proj", 99)).toBe(true);
  });

  it("focusProject: 작업 공간 폴더면 그 창을 앞으로 + 그 작업 공간에 들어감", async () => {
    const { manager } = setup();
    manager.open();
    manager.open();
    await show(windowAt(0));
    manager.enter(1, "w1");
    manager.setProject(windowAt(0).webContents as never, "w1", "/w/a");
    manager.enter(1, "main");
    expect(manager.focusProject("/w/a", 2)).toBe(true);
    expect(windowAt(0).focus).toHaveBeenCalled();
    expect(manager.activeOf(1)).toBe("w1");
  });

  it("stopAll은 살아 있는 모든 Host를 멈춤", async () => {
    const { manager } = setup();
    manager.open();
    manager.open();
    await show(windowAt(0));
    await show(windowAt(1));
    manager.stopAll();
    expect(mocks.supervisors.every((supervisor) => supervisor.stop.mock.calls.length === 1)).toBe(true);
  });

  it("send는 지정한 창 → 마지막 포커스 창 순으로 한 창에만 보냄", () => {
    const { manager } = setup();
    manager.open();
    manager.open();
    windowAt(1).emit("focus");
    manager.send({ type: "window.focusChanged", focused: true });
    expect(windowAt(1).webContents.send).toHaveBeenCalledTimes(1);
    expect(windowAt(0).webContents.send).not.toHaveBeenCalled();
    manager.send({ type: "window.focusChanged", focused: true }, 1);
    expect(windowAt(0).webContents.send).toHaveBeenCalledTimes(1);
  });

  it("Renderer가 죽으면 기록하고 창을 다시 불러옴 (Host는 그대로)", async () => {
    const { manager, log } = setup();
    manager.open();
    await show(windowAt(0));
    windowAt(0).webContents.emit("render-process-gone", {}, { reason: "crashed", exitCode: 139 });
    expect(windowAt(0).webContents.reload).toHaveBeenCalledTimes(1);
    expect(mocks.supervisors[0]?.stop).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith("error", expect.stringContaining("crashed"));
  });

  it("닫기: 잃을 것이 없으면 묻지 않고, 저장 안 한 파일·실행 중이면 확인해 취소하면 막음", () => {
    const confirmClose = vi.fn<(win: unknown, prompt: ClosePrompt) => boolean>(() => false);
    const { manager } = setup({ confirmClose: confirmClose as never });
    manager.open();
    const closeEvent = () => ({ preventDefault: vi.fn() });
    const first = closeEvent();
    windowAt(0).emit("close", first);
    expect(confirmClose).not.toHaveBeenCalled();
    expect(first.preventDefault).not.toHaveBeenCalled();

    manager.setCloseGuard(windowAt(0).webContents as never, "main", { unsavedFiles: ["a.ts"], running: false });
    const second = closeEvent();
    windowAt(0).emit("close", second);
    expect(confirmClose).toHaveBeenCalledWith(windowAt(0), expect.objectContaining({ confirm: "저장하지 않고 닫기" }));
    expect(second.preventDefault).toHaveBeenCalled();

    confirmClose.mockReturnValue(true);
    const third = closeEvent();
    windowAt(0).emit("close", third);
    expect(third.preventDefault).not.toHaveBeenCalled();
  });

  it("닫기: 작업 공간 전체의 저장 안 한 파일·응답 중·승인 대기를 합산해 한 번 확인", async () => {
    const confirmClose = vi.fn<(win: unknown, prompt: ClosePrompt) => boolean>(() => false);
    const { manager } = setup({ confirmClose: confirmClose as never });
    manager.open();
    await show(windowAt(0));
    manager.enter(1, "w1");
    await flush();
    const contents = windowAt(0).webContents as never;
    manager.setCloseGuard(contents, "main", { unsavedFiles: ["/p/a.ts"], running: false });
    manager.setCloseGuard(contents, "w1", { unsavedFiles: ["/p/b.ts"], running: true });
    // 작업 공간 하나만 응답 중: 기존 문구, 파일은 두 작업 공간 합산
    windowAt(0).emit("close", { preventDefault: vi.fn() });
    expect(confirmClose).toHaveBeenLastCalledWith(
      windowAt(0),
      expect.objectContaining({ detail: expect.stringContaining("a.ts 외 1개 파일") }),
    );
    // 응답 중 2개 + 승인 대기 1개
    reportStatus(0, { running: true });
    reportStatus(1, { running: true, pendingApprovals: 1 });
    const event = { preventDefault: vi.fn() };
    windowAt(0).emit("close", event);
    expect(confirmClose).toHaveBeenLastCalledWith(
      windowAt(0),
      expect.objectContaining({ message: "응답 중 2개, 승인 대기 1개가 있습니다.", confirm: "저장하지 않고 종료" }),
    );
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it("정상 종료(clean-exit)는 다시 불러오지 않음", () => {
    const { manager } = setup();
    manager.open();
    windowAt(0).webContents.emit("render-process-gone", {}, { reason: "clean-exit", exitCode: 0 });
    expect(windowAt(0).webContents.reload).not.toHaveBeenCalled();
  });

  it("1분 안에 4번째로 죽으면 다시 불러오지 않고 사용자에게 맡김", () => {
    const { manager, onRendererGiveUp } = setup();
    manager.open();
    const crash = () => windowAt(0).webContents.emit("render-process-gone", {}, { reason: "oom", exitCode: 1 });
    crash();
    crash();
    crash();
    expect(onRendererGiveUp).not.toHaveBeenCalled();
    crash();
    expect(windowAt(0).webContents.reload).toHaveBeenCalledTimes(3);
    expect(onRendererGiveUp).toHaveBeenCalledWith(windowAt(0));
  });

  it("Host 크래시 알림에 재시작 여부와 작업 공간을 함께 보냄", async () => {
    const { manager } = setup();
    manager.open();
    await show(windowAt(0));
    manager.enter(1, "w1");
    await flush();
    const options = mocks.supervisorOptions[0] ?? expect.unreachable("옵션 없음");
    options.onCrash("agent", 1, false);
    expect(windowAt(0).webContents.send).toHaveBeenCalledWith(expect.any(String), {
      type: "host.crashed",
      host: "agent",
      workspaceId: "main",
      exitCode: 1,
      restarting: false,
    });
    mocks.supervisorOptions[1]?.onCrash("pty", 9, true);
    expect(windowAt(0).webContents.send).toHaveBeenCalledWith(expect.any(String), {
      type: "host.crashed",
      host: "pty",
      workspaceId: "w1",
      exitCode: 9,
      restarting: true,
    });
    options.log?.("agent", "warn", "경고");
    expect(mocks.supervisorOptions).toHaveLength(2);
  });

  it("들어가기: 처음이면 작업 공간 Host를 만들고, 보이는 작업 공간만 알리며 기록을 남김", async () => {
    const onEntered = vi.fn();
    const { manager } = setup({ onEntered });
    manager.open();
    await show(windowAt(0));
    expect(manager.enter(1, "w1")).toBe(true);
    await flush();
    expect(mocks.supervisors).toHaveLength(2);
    expect(mocks.supervisors[1]?.start).toHaveBeenCalledTimes(1);
    expect(manager.hasSlot(1, "w1")).toBe(true);
    expect(manager.activeOf(1)).toBe("w1");
    expect(onEntered).toHaveBeenCalledWith(1, "w1", "main");
    expect(lastVisibility(0)).toEqual({ type: "visibility", visible: false });
    expect(lastVisibility(1)).toEqual({ type: "visibility", visible: true });
    // 메인 체크아웃으로 돌아가면 보이기만 바꿈 (응답·Host는 그대로)
    expect(manager.enter(1, "main")).toBe(true);
    await flush();
    expect(mocks.supervisors[1]?.stop).not.toHaveBeenCalled();
    expect(manager.historyOf(1)).toEqual(["main", "w1"]);
    expect(lastVisibility(0)).toEqual({ type: "visibility", visible: true });
    expect(lastVisibility(1)).toEqual({ type: "visibility", visible: false });
    // 다시 들어가면 새로 만들지 않음
    manager.enter(1, "w1");
    await flush();
    expect(mocks.supervisors).toHaveLength(2);
    expect(manager.slotsOf(1).map((slot) => slot.workspaceId)).toEqual(["main", "w1"]);
    // 메뉴 명령은 창 화면 하나로 (Renderer가 들어가 있는 작업 공간에 전달)
    manager.send({ type: "window.focusChanged", focused: true }, 1);
    expect(windowAt(0).webContents.send).toHaveBeenCalledWith(expect.any(String), {
      type: "window.focusChanged",
      focused: true,
    });
    // 없는 창이면 들어가지 않음
    expect(manager.enter(99, "w1")).toBe(false);
  });

  it("작업 공간 닫기: Host를 멈추고 기록에서 뺌", async () => {
    const onSlotClosed = vi.fn();
    const { manager } = setup({ onSlotClosed });
    manager.open();
    await show(windowAt(0));
    manager.enter(1, "w1");
    await flush();
    manager.closeSlot(1, "w1");
    await flush();
    expect(mocks.supervisors[1]?.stop).toHaveBeenCalledTimes(1);
    expect(mocks.supervisors[0]?.stop).not.toHaveBeenCalled();
    expect(manager.historyOf(1)).toEqual(["main"]);
    expect(manager.slotsOf(1).map((slot) => slot.workspaceId)).toEqual(["main"]);
    expect(manager.hasSlot(1, "w1")).toBe(false);
    expect(onSlotClosed).toHaveBeenCalledWith(1, "w1");
    // 없는 작업 공간은 무시
    manager.closeSlot(1, "w1");
    expect(onSlotClosed).toHaveBeenCalledTimes(1);
  });

  it("작업 공간 Host 상태 보고 → onStatus", async () => {
    const onStatus = vi.fn();
    const { manager } = setup({ onStatus });
    manager.open();
    await show(windowAt(0));
    reportStatus(0, { running: true });
    expect(onStatus).toHaveBeenCalledWith(1, "main", expect.objectContaining({ running: true }));
    expect(manager.slotsOf(1)[0]?.status.running).toBe(true);
  });

  it("보이기 제어는 agent Host에도 (뒤에 있는 작업 공간의 유휴 CLI 정지, 설계 8.2)", async () => {
    const { manager } = setup();
    manager.open();
    await show(windowAt(0));
    manager.enter(1, "w1");
    await flush();
    expect(lastVisibility(0, "agent")).toEqual({ type: "visibility", visible: false });
    expect(lastVisibility(1, "agent")).toEqual({ type: "visibility", visible: true });
  });

  it("Host가 (다시) 준비되면 지금 보이는지를 다시 알림 (재시작·그리드로 생긴 작업 공간)", async () => {
    const { manager } = setup();
    manager.open();
    await show(windowAt(0));
    manager.enter(1, "w1");
    await flush();
    manager.enter(1, "main");
    await flush();
    mocks.supervisors[1]?.sendControl.mockClear();
    mocks.supervisorOptions[1]?.onReady?.("workspace");
    mocks.supervisorOptions[1]?.onReady?.("agent");
    expect(lastVisibility(1, "workspace")).toEqual({ type: "visibility", visible: false });
    expect(lastVisibility(1, "agent")).toEqual({ type: "visibility", visible: false });
  });

  it("agent Host가 죽으면 응답 중·대기 표시를 지우고 알림 (동시 응답 한도·닫기 확인)", async () => {
    const onStatus = vi.fn();
    const { manager } = setup({ onStatus });
    manager.open();
    await show(windowAt(0));
    reportStatus(0, { running: true, pendingApprovals: 1, lastText: "남김" });
    mocks.supervisorOptions[0]?.onCrash("agent", 9, true);
    expect(manager.slotsOf(1)[0]?.status).toMatchObject({ running: false, pendingApprovals: 0, lastText: "남김" });
    expect(onStatus).toHaveBeenLastCalledWith(1, "main", expect.objectContaining({ running: false }));
  });
});
