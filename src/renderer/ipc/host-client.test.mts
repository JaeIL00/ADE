import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOST_PORT_MESSAGE } from "#shared/ipc/main.contract.mts";
import { ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { DEFAULT_SCOPE } from "../stores/scope.mts";

const ORIGIN = "app://ade";

// preload가 창에 포트를 보내는 것을 흉내냄
const fakeWindow = new EventTarget() as EventTarget & { location: { origin: string } };
fakeWindow.location = { origin: ORIGIN };
const invoke = vi.fn();

// Node의 MessageEvent는 source로 window를 받지 않아 필요한 필드만 붙인 Event로 흉내냄
const postPort = (
  host: string,
  port: MessagePort,
  overrides: { readonly origin?: string; readonly data?: unknown } = {},
): void => {
  const event = Object.assign(new Event("message"), {
    data: { type: HOST_PORT_MESSAGE, host, workspaceId: DEFAULT_SCOPE.id },
    origin: ORIGIN,
    source: fakeWindow,
    ports: [port],
    ...overrides,
  });
  fakeWindow.dispatchEvent(event);
};

// 연결 결과가 포트 대기 이후에 나오도록 invoke를 먼저 끝냄
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("connectHost", () => {
  beforeEach(() => {
    vi.stubGlobal("window", Object.assign(fakeWindow, { ade: { invoke } }));
    invoke.mockReset();
  });
  afterEach(() => vi.unstubAllGlobals());

  const load = async () => (await import("./host-client.mts")).connectHost;

  it("도착한 포트로 클라이언트를 만듦", async () => {
    const connectHost = await load();
    invoke.mockResolvedValue(ok({ connected: true }));
    const pending = connectHost("pty", DEFAULT_SCOPE);
    await flush();
    const { port1 } = new MessageChannel();
    postPort("pty", port1);
    const result = await pending;
    expect(result.ok).toBe(true);
    result.ok && result.value.close();
  });

  it("같은 Host를 두 곳이 기다리면 포트를 먼저 기다린 곳에만 하나씩 전달", async () => {
    const connectHost = await load();
    invoke.mockResolvedValue(ok({ connected: true }));
    const first = connectHost("agent", DEFAULT_SCOPE);
    const second = connectHost("agent", DEFAULT_SCOPE);
    await flush();
    const a = new MessageChannel();
    const b = new MessageChannel();
    postPort("agent", a.port1);
    const firstResult = await first;
    const secondSettled = vi.fn();
    void second.then(secondSettled);
    await flush();
    expect(firstResult.ok).toBe(true);
    expect(secondSettled).not.toHaveBeenCalled();
    postPort("agent", b.port1);
    const secondResult = await second;
    expect(secondResult.ok).toBe(true);
    firstResult.ok && firstResult.value.close();
    secondResult.ok && secondResult.value.close();
  });

  it("다른 origin이나 다른 종류의 메시지는 무시", async () => {
    const connectHost = await load();
    invoke.mockResolvedValue(ok({ connected: true }));
    const pending = connectHost("workspace", DEFAULT_SCOPE);
    const settled = vi.fn();
    void pending.then(settled);
    await flush();
    postPort("workspace", new MessageChannel().port1, { origin: "https://evil.example" });
    postPort("workspace", new MessageChannel().port1, { data: { type: "other", host: "workspace" } });
    await flush();
    expect(settled).not.toHaveBeenCalled();
    postPort("workspace", new MessageChannel().port1);
    const result = await pending;
    expect(result.ok).toBe(true);
    result.ok && result.value.close();
  });

  it("연결 요청이 실패하면 오류를 돌려주고 대기열에서 빠짐 (다음 대기자가 포트를 받음)", async () => {
    const connectHost = await load();
    invoke.mockResolvedValueOnce(err(ipcError("HOST_UNAVAILABLE", "없음")));
    const failed = await connectHost("pty", DEFAULT_SCOPE);
    expect(failed).toMatchObject({ ok: false, error: { code: "HOST_UNAVAILABLE" } });

    invoke.mockResolvedValueOnce(ok({ connected: true }));
    const next = connectHost("pty", DEFAULT_SCOPE);
    await flush();
    postPort("pty", new MessageChannel().port1);
    const result = await next;
    expect(result.ok).toBe(true);
    result.ok && result.value.close();
  });
});
