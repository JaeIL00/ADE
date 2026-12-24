import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultConfig } from "#shared/domain/config.mts";

// 가짜 BrowserWindow: 창 이벤트(ready-to-show·closed)를 테스트가 흉내냄
const createFakeWindow = (id: number) => {
  const win = new EventEmitter();
  const state = { destroyed: false };
  const webContents = Object.assign(new EventEmitter(), { id, send: vi.fn(), reload: vi.fn() });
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
    close: (): void => {
      state.destroyed = true;
      win.emit("closed");
    },
  });
};

const mocks = vi.hoisted(() => ({
  windows: [] as unknown[],
  supervisors: [] as { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[],
  supervisorOptions: [] as {
    onCrash: (host: string, exitCode: number, restarting: boolean) => void;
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

const setup = (confirmClose?: (win: unknown, prompt: { readonly confirm: string }) => boolean) => {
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
    ...(confirmClose ? { confirmClose } : {}),
  });
  return { manager, onClosed, onRendererGiveUp, log };
};

// 창 표시 → Host 생성 (envReady 이후)
const show = async (win: FakeWindow): Promise<void> => {
  win.emit("ready-to-show");
  await new Promise((resolve) => setTimeout(resolve, 0));
};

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
    expect(await manager.supervisorOf(windowAt(0).webContents as never)).toBe(mocks.supervisors[0]);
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

  it("창을 닫으면 그 창의 Host만 멈춤", async () => {
    const { manager } = setup();
    manager.open();
    manager.open();
    await show(windowAt(0));
    await show(windowAt(1));
    windowAt(0).close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.supervisors[0]?.stop).toHaveBeenCalledTimes(1);
    expect(mocks.supervisors[1]?.stop).not.toHaveBeenCalled();
    expect(manager.count()).toBe(1);
  });

  it("이미 열린 프로젝트를 새 창에서 열면 새로 만들지 않고 그 창을 앞으로", () => {
    const { manager } = setup();
    manager.open();
    manager.setProject(windowAt(0).webContents as never, "/proj");
    manager.openProject("/proj");
    expect(mocks.windows).toHaveLength(1);
    expect(windowAt(0).focus).toHaveBeenCalled();
    manager.openProject("/other");
    expect(mocks.windows).toHaveLength(2);
  });

  it("focusProject는 요청한 창 자신은 제외", () => {
    const { manager } = setup();
    manager.open();
    manager.setProject(windowAt(0).webContents as never, "/proj");
    expect(manager.focusProject("/proj", 1)).toBe(false);
    expect(manager.focusProject("/proj", 99)).toBe(true);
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
    const confirmClose = vi.fn(() => false);
    const { manager } = setup(confirmClose);
    manager.open();
    const closeEvent = () => ({ preventDefault: vi.fn() });
    const first = closeEvent();
    windowAt(0).emit("close", first);
    expect(confirmClose).not.toHaveBeenCalled();
    expect(first.preventDefault).not.toHaveBeenCalled();

    manager.setCloseGuard(windowAt(0).webContents as never, { unsavedFiles: ["a.ts"], running: false });
    const second = closeEvent();
    windowAt(0).emit("close", second);
    expect(confirmClose).toHaveBeenCalledWith(windowAt(0), expect.objectContaining({ confirm: "저장하지 않고 닫기" }));
    expect(second.preventDefault).toHaveBeenCalled();

    confirmClose.mockReturnValue(true);
    const third = closeEvent();
    windowAt(0).emit("close", third);
    expect(third.preventDefault).not.toHaveBeenCalled();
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

  it("Host 크래시 알림에 재시작 여부를 함께 보냄", async () => {
    const { manager } = setup();
    manager.open();
    await show(windowAt(0));
    const options = mocks.supervisorOptions[0] ?? expect.unreachable("옵션 없음");
    options.onCrash("agent", 1, false);
    expect(windowAt(0).webContents.send).toHaveBeenCalledWith(expect.any(String), {
      type: "host.crashed",
      host: "agent",
      exitCode: 1,
      restarting: false,
    });
    options.log?.("agent", "warn", "경고");
    expect(mocks.supervisorOptions).toHaveLength(1);
  });
});
