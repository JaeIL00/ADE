import { describe, expect, it, vi } from "vitest";
import { type WebSocketLike, connectCdp } from "./cdp-client.mts";

// 가짜 WebSocket: 보낸 글 기록, 이벤트는 테스트가 직접 일으킴
const fakeSocket = () => {
  const target = new EventTarget();
  const sent: string[] = [];
  const socket: WebSocketLike = {
    send: (data) => void sent.push(data),
    close: () => void target.dispatchEvent(new Event("close")),
    addEventListener: (type, listener) => target.addEventListener(type, (event) => listener(event as MessageEvent)),
  };
  const emit = (type: string) => target.dispatchEvent(new Event(type));
  const receive = (message: unknown) =>
    target.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
  return { socket, sent, emit, receive };
};

const connected = async () => {
  const fake = fakeSocket();
  const pending = connectCdp("ws://127.0.0.1:9222/devtools/page/A", () => fake.socket);
  fake.emit("open");
  return { ...fake, client: await pending };
};

describe("CDP 클라이언트", () => {
  it("요청/응답을 id로 짝지음", async () => {
    const { client, sent, receive } = await connected();
    const a = client.send("Page.enable");
    const b = client.send("Runtime.evaluate", { expression: "1" });
    expect(sent.map((text) => JSON.parse(text))).toEqual([
      { id: 1, method: "Page.enable", params: {} },
      { id: 2, method: "Runtime.evaluate", params: { expression: "1" } },
    ]);
    receive({ id: 2, result: { value: 1 } });
    receive({ id: 1, result: {} });
    await expect(b).resolves.toEqual({ value: 1 });
    await expect(a).resolves.toEqual({});
  });

  it("error 응답은 reject", async () => {
    const { client, receive } = await connected();
    const call = client.send("Nope.method");
    receive({ id: 1, error: { code: -32601, message: "'Nope.method' wasn't found" } });
    await expect(call).rejects.toThrow("'Nope.method' wasn't found");
  });

  it("이벤트는 구독자에게, 구독 해제 후엔 안 감", async () => {
    const { client, receive } = await connected();
    const seen: string[] = [];
    const off = client.on((method) => void seen.push(method));
    receive({ method: "Page.screencastFrame", params: { sessionId: 1 } });
    off();
    receive({ method: "Page.screencastFrame", params: { sessionId: 2 } });
    expect(seen).toEqual(["Page.screencastFrame"]);
  });

  it("소켓이 닫히면 대기 요청 모두 reject, closed resolve, 이후 요청도 reject", async () => {
    const { client, emit, sent } = await connected();
    const call = client.send("Page.enable");
    emit("close");
    await expect(call).rejects.toThrow();
    await expect(client.closed).resolves.toBeUndefined();
    await expect(client.send("Page.enable")).rejects.toThrow();
    expect(sent).toHaveLength(1);
  });

  it("열리기 전에 실패하면 connect가 reject", async () => {
    const fake = fakeSocket();
    const pending = connectCdp("ws://127.0.0.1:9222/devtools/page/A", () => fake.socket);
    fake.emit("error");
    await expect(pending).rejects.toThrow();
  });

  it("열리지 않고 5초가 지나면 소켓을 닫고 connect가 reject", async () => {
    vi.useFakeTimers();
    const fake = fakeSocket();
    const closes: string[] = [];
    fake.socket.addEventListener("close", () => void closes.push("close"));
    const pending = connectCdp("ws://127.0.0.1:9222/devtools/page/A", () => fake.socket);
    const settled = pending.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(closes).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await expect(settled).resolves.toBeInstanceOf(Error);
    expect(closes).toEqual(["close"]);
    vi.useRealTimers();
  });

  it("깨진 메시지는 무시", async () => {
    const { client, receive } = await connected();
    const call = client.send("Page.enable");
    receive("not json {");
    receive({ id: 1, result: { ok: true } });
    await expect(call).resolves.toEqual({ ok: true });
  });
});
