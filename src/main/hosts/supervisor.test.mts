import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HostName } from "#shared/ipc/rpc.mts";

// 가짜 utilityProcess: 보낸 제어 메시지를 기록하고 ready·종료를 테스트가 흉내냄
const createFakeChild = (name: string, pid: number) => {
  const emitter = new EventEmitter();
  const child = Object.assign(emitter, {
    name,
    pid,
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    sent: [] as { readonly message: unknown; readonly ports: readonly unknown[] }[],
    killed: false,
    postMessage: (message: unknown, ports: readonly unknown[] = []): void => void child.sent.push({ message, ports }),
    kill: (): boolean => (child.killed = true),
    ready: (): boolean => emitter.emit("message", { type: "ready" }),
    exit: (code = 1): boolean => emitter.emit("exit", code),
  });
  return child;
};
type FakeChild = ReturnType<typeof createFakeChild>;

const forked: FakeChild[] = [];

vi.mock("electron", () => ({
  utilityProcess: {
    fork: (path: string) => {
      const child = createFakeChild(path, 1000 + forked.length);
      forked.push(child);
      return child;
    },
  },
  MessageChannelMain: class {
    port1 = { side: 1 };
    port2 = { side: 2 };
  },
}));

const { createSupervisor } = await import("./supervisor.mts");

// Host 이름별 가장 최근에 띄운 프로세스
const latest = (host: HostName): FakeChild => {
  const child = forked.filter((item) => item.name.includes(`/${host}/`)).at(-1);
  return child ?? expect.unreachable(`${host} Host가 없음`);
};
const spawnedCount = (host: HostName): number => forked.filter((item) => item.name.includes(`/${host}/`)).length;
const messageTypes = (child: FakeChild): readonly unknown[] =>
  child.sent.map(({ message }) => (message as { type: string }).type);

const setup = (lazy: readonly HostName[] = []) => {
  const onCrash = vi.fn();
  const onReady = vi.fn();
  const log = vi.fn();
  const supervisor = createSupervisor({ env: { PATH: "/bin" }, onCrash, onReady, log, lazy });
  supervisor.start();
  return { supervisor, onCrash, onReady, log };
};

const allReady = async (): Promise<void> => {
  (["agent", "workspace", "pty"] as const).forEach((host) => latest(host).ready());
  await vi.advanceTimersByTimeAsync(0);
};

describe("createSupervisor", () => {
  beforeEach(() => {
    forked.length = 0;
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("Host 3개를 띄우고, 준비되면 onReady", async () => {
    const { onReady } = setup();
    expect(forked).toHaveLength(3);
    await allReady();
    expect(onReady.mock.calls.map(([host]) => host).sort()).toEqual(["agent", "pty", "workspace"]);
  });

  it("Host끼리 포트를 주고받지 않음 (받아 쓰는 Host가 없어 열린 채 버려졌음)", async () => {
    setup();
    await allReady();
    expect(messageTypes(latest("agent"))).toEqual([]);
    expect(messageTypes(latest("workspace"))).toEqual([]);
  });

  it("지연 Host(pty)는 처음 연결할 때 띄우고, 이후 연결은 같은 프로세스", async () => {
    const { supervisor } = setup(["pty"]);
    expect(forked.map((child) => child.name).filter((name) => name.includes("/pty/"))).toEqual([]);
    expect(supervisor.pidOf("pty")).toBeUndefined();
    const contents = { postMessage: vi.fn() };
    const first = supervisor.connectRenderer("pty", contents as never, "w1");
    expect(spawnedCount("pty")).toBe(1);
    latest("pty").ready();
    expect(await first).toBe(true);
    expect(await supervisor.connectRenderer("pty", contents as never, "w1")).toBe(true);
    expect(spawnedCount("pty")).toBe(1);
  });

  it("재시작을 포기한 지연 Host는 연결 요청으로 되살리지 않음 (restart로만)", async () => {
    const { supervisor } = setup(["pty"]);
    const contents = { postMessage: vi.fn() };
    void supervisor.connectRenderer("pty", contents as never, "w1");
    const crashAndWait = async (): Promise<void> => {
      latest("pty").exit();
      await vi.advanceTimersByTimeAsync(500);
    };
    await crashAndWait();
    await crashAndWait();
    await crashAndWait();
    await crashAndWait();
    expect(spawnedCount("pty")).toBe(4);
    expect(await supervisor.connectRenderer("pty", contents as never, "w1")).toBe(false);
    expect(spawnedCount("pty")).toBe(4);
  });

  it("크래시 뒤 다시 띄우기 전에 stop하면 다시 띄우지 않음 (창을 닫으면 고아 Host가 남았음)", async () => {
    const { supervisor } = setup();
    await allReady();
    latest("pty").exit(1);
    supervisor.stop();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(spawnedCount("pty")).toBe(1);
  });

  it("준비된 Host에만 Renderer 포트를 넘기고, 준비 시간을 넘기면 false", async () => {
    const { supervisor } = setup();
    const contents = { postMessage: vi.fn() };
    latest("pty").ready();
    const connected = supervisor.connectRenderer("pty", contents as never, "w1");
    await vi.advanceTimersByTimeAsync(0);
    expect(await connected).toBe(true);
    expect(messageTypes(latest("pty"))).toEqual(["renderer-port"]);
    // 창 화면 하나가 작업 공간별로 나눠 받게 작업 공간 id를 함께 보냄
    expect(contents.postMessage).toHaveBeenCalledWith(expect.any(String), { host: "pty", workspaceId: "w1" }, [
      { side: 2 },
    ]);

    const timedOut = supervisor.connectRenderer("agent", contents as never, "w1");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await timedOut).toBe(false);
  });

  it("준비 시간을 넘긴 Host는 종료시키고, 종료되면 다시 띄움 (멈춘 채 남지 않게)", async () => {
    const { onCrash } = setup();
    const slow = latest("agent");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(slow.killed).toBe(true);
    slow.exit(null as never);
    await vi.advanceTimersByTimeAsync(500);
    expect(onCrash).toHaveBeenCalledWith("agent", null, true);
    expect(spawnedCount("agent")).toBe(2);
  });

  it("크래시하면 onCrash 후 500ms 뒤 다시 띄움", async () => {
    const { onCrash } = setup();
    await allReady();
    latest("pty").exit(3);
    expect(onCrash).toHaveBeenCalledWith("pty", 3, true);
    await vi.advanceTimersByTimeAsync(499);
    expect(spawnedCount("pty")).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(spawnedCount("pty")).toBe(2);
  });

  it("10초 안에 4번째 크래시하면 더 띄우지 않음", async () => {
    setup();
    const crashAndWait = async (): Promise<void> => {
      latest("pty").exit();
      await vi.advanceTimersByTimeAsync(500);
    };
    await crashAndWait();
    await crashAndWait();
    await crashAndWait();
    expect(spawnedCount("pty")).toBe(4);
    await crashAndWait();
    expect(spawnedCount("pty")).toBe(4);
  });

  it("준비된 뒤 sendControl 전달, 재시작 뒤에는 새 프로세스로", async () => {
    const { supervisor } = setup();
    supervisor.sendControl("agent", { type: "trusted-roots", roots: ["/a"] });
    expect(latest("agent").sent).toHaveLength(0);
    await allReady();
    expect(messageTypes(latest("agent"))).toContain("trusted-roots");

    latest("agent").exit();
    await vi.advanceTimersByTimeAsync(500);
    supervisor.sendControl("agent", { type: "trusted-roots", roots: ["/b"] });
    latest("agent").ready();
    await vi.advanceTimersByTimeAsync(0);
    expect(latest("agent").sent.map(({ message }) => message)).toContainEqual({ type: "trusted-roots", roots: ["/b"] });
  });

  it("stop하면 모두 종료하고 다시 띄우지 않으며 onCrash도 보내지 않음", async () => {
    const { supervisor, onCrash } = setup();
    await allReady();
    const children = [...forked];
    supervisor.stop();
    expect(children.every((child) => child.killed)).toBe(true);
    children.forEach((child) => child.exit(0));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(forked).toHaveLength(3);
    expect(onCrash).not.toHaveBeenCalled();
  });

  it("종료한 Host가 보고한 자식 프로세스를 정리", async () => {
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);
    setup();
    await allReady();
    latest("pty").emit("message", { type: "child-spawned", pid: 111 });
    latest("pty").emit("message", { type: "child-spawned", pid: 222 });
    latest("pty").emit("message", { type: "child-exited", pid: 111 });
    latest("pty").exit();
    expect(kill.mock.calls).toEqual([[222, "SIGTERM"]]);
    kill.mockRestore();
  });

  it("Host 표준 출력·오류를 줄 단위로 로그에 넘김 (stderr는 경고)", async () => {
    const { log } = setup();
    latest("agent").stdout.emit("data", Buffer.from("[agent-host] 시작\n반쪽"));
    latest("agent").stderr.emit("data", Buffer.from("경고 줄\n"));
    expect(log.mock.calls).toEqual([
      ["agent", "info", "[agent-host] 시작"],
      ["agent", "warn", "경고 줄"],
    ]);
    latest("agent").exit(1);
    expect(log.mock.calls).toContainEqual(["agent", "info", "반쪽"]);
  });

  it("크래시 알림에 다시 띄우는지 함께 보냄 (재시작 포기 시 false)", async () => {
    const { onCrash } = setup();
    const crashAndWait = async (): Promise<void> => {
      latest("pty").exit(9);
      await vi.advanceTimersByTimeAsync(500);
    };
    await crashAndWait();
    await crashAndWait();
    await crashAndWait();
    await crashAndWait();
    expect(onCrash.mock.calls.map(([, , restarting]) => restarting)).toEqual([true, true, true, false]);
  });

  it("재시작을 포기한 Host를 restart로 다시 띄움 (크래시 기록 초기화)", async () => {
    const { supervisor } = setup();
    const crashAndWait = async (): Promise<void> => {
      latest("pty").exit();
      await vi.advanceTimersByTimeAsync(500);
    };
    await crashAndWait();
    await crashAndWait();
    await crashAndWait();
    await crashAndWait();
    expect(spawnedCount("pty")).toBe(4);
    expect(supervisor.restart("pty")).toBe(true);
    expect(spawnedCount("pty")).toBe(5);
    // 실행 중인 Host는 다시 띄우지 않음
    expect(supervisor.restart("pty")).toBe(false);
    await crashAndWait();
    expect(spawnedCount("pty")).toBe(6);
  });

  it("pidOf: 실행 중인 Host의 PID, 없으면 undefined", async () => {
    const { supervisor } = setup();
    expect(supervisor.pidOf("agent")).toBe(latest("agent").pid);
    latest("agent").exit();
    expect(supervisor.pidOf("agent")).toBeUndefined();
  });
});
