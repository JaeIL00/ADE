import { EventEmitter } from "node:events";
import type { IpcMainInvokeEvent } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MainEvent } from "#shared/ipc/main.contract.mts";
import type { CdpClient, CdpListener } from "./cdp-client.mts";
import { type DecodedImage, createCdpPreview, sameOriginUrl } from "./cdp-preview.mts";

// 가짜 CDP 클라이언트: 보낸 명령 기록, 응답은 replies로 바꿈, drop은 소켓이 갑자기 닫힘
const fakeClient = (replies: Record<string, () => Promise<unknown>>) => {
  const sent: { method: string; params: object }[] = [];
  const listeners = new Set<CdpListener>();
  const closing: { resolve: () => void } = { resolve: () => undefined };
  const closed = new Promise<void>((resolve) => void (closing.resolve = resolve));
  const client: CdpClient = {
    send: (method, params = {}) => (sent.push({ method, params }), replies[method]?.() ?? Promise.resolve({})),
    on: (listener) => (listeners.add(listener), () => void listeners.delete(listener)),
    close: () => closing.resolve(),
    closed,
  };
  const emit = (method: string, params: unknown) => listeners.forEach((listener) => listener(method, params));
  return { client, sent, emit, drop: () => closing.resolve(), methods: () => sent.map(({ method }) => method) };
};

const page = (id: string, url: string, host = "127.0.0.1") => ({
  type: "page",
  id,
  title: `창 ${id}`,
  url,
  webSocketDebuggerUrl: `ws://${host}:9222/devtools/page/${id}`,
});

// 창(sender)마다 가짜 webContents: 테스트가 destroyed·did-start-navigation·render-process-gone을 직접 일으킴
const senders = new Map<number, EventEmitter & { id: number }>();
const senderOf = (senderId: number) =>
  senders.get(senderId) ??
  ((sender) => (senders.set(senderId, sender), sender))(Object.assign(new EventEmitter(), { id: senderId }));
const eventOf = (senderId: number) => ({ sender: senderOf(senderId) }) as unknown as IpcMainInvokeEvent;

// 주입 소스 앞의 토큰 줄 읽기
const tokensOf = (source: unknown) =>
  /^globalThis\.__adePickToken=("[^"]+");globalThis\.__adePickPrevious=(null|"[^"]+");\n\/\* pick \*\/$/
    .exec(String(source))
    ?.slice(1)
    .map((value) => JSON.parse(value) as string | null) ?? null;
const injectedOf = (fake: { sent: { method: string; params: object }[] }) =>
  tokensOf(
    (fake.sent.find(({ method }) => method === "Runtime.evaluate")?.params as { expression?: string } | undefined)
      ?.expression,
  );

const setup = () => {
  const state = { list: [page("A", "http://localhost:5173/")] as unknown[] | null };
  const replies: Record<string, () => Promise<unknown>> = {
    "Page.getFrameTree": async () => ({ frameTree: { frame: { id: "F" } } }),
    "Page.createIsolatedWorld": async () => ({ executionContextId: 7 }),
  };
  const clients: ReturnType<typeof fakeClient>[] = [];
  const events: MainEvent[] = [];
  const crops: { bytes: Uint8Array; box: unknown }[] = [];
  const imageSize = { width: 3840, height: 2160 };
  const decodeImage = (bytes: Uint8Array): DecodedImage => ({
    size: imageSize,
    crop: (box) => (crops.push({ bytes, box }), { data: "cropped", width: box.width, height: box.height }),
  });
  const deps = {
    fetchJson: vi.fn(async (url: string) =>
      url.endsWith("/json/version")
        ? { "User-Agent": "Mozilla/5.0 Electron/45.0.0" }
        : (state.list ?? Promise.reject(new Error("ECONNREFUSED"))),
    ),
    connect: vi.fn(async () => {
      const fake = fakeClient(replies);
      clients.push(fake);
      return fake.client;
    }),
    now: () => Date.now(),
    setTimer: (run: () => void, ms: number) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    send: (_senderId: number, event: MainEvent) => void events.push(event),
    decodeImage,
    pickSource: "/* pick */",
  };
  const preview = createCdpPreview(deps);
  const { handlers } = preview;
  const connect = async (senderId = 1) => {
    const result = await handlers["preview.cdp.connect"](
      { port: 9222, pageId: null, maxWidth: 1280, maxHeight: 800 },
      eventOf(senderId),
    );
    return result.ok ? result.value.sessionId : expect.unreachable(JSON.stringify(result));
  };
  const click = {
    kind: "mouse",
    type: "mousePressed",
    x: 10,
    y: 20,
    button: "left",
    buttons: 1,
    clickCount: 1,
    modifiers: 0,
  } as const;
  const states = () => events.flatMap((event) => (event.type === "preview.cdp.state" ? [event.state] : []));
  return { state, replies, clients, events, crops, imageSize, deps, preview, handlers, connect, click, states };
};

const FRAME = {
  data: Buffer.from("jpeg").toString("base64"),
  sessionId: 5,
  metadata: { deviceWidth: 1920, deviceHeight: 1080 },
};

describe("CDP 프리뷰 세션", () => {
  beforeEach(() => senders.clear());
  afterEach(() => void vi.useRealTimers());

  it("connectsAndStartsScreencast: 루프백 목록 → 켜는 순서대로(선택 스크립트 주입 포함) → 전송 시작", async () => {
    const { connect, clients, deps } = setup();
    await connect();
    expect(deps.fetchJson).toHaveBeenCalledWith("http://127.0.0.1:9222/json/list");
    expect(deps.connect).toHaveBeenCalledWith("ws://127.0.0.1:9222/devtools/page/A");
    const source = expect.stringMatching(/^globalThis\.__adePickToken=.*\/\* pick \*\/$/s);
    expect(clients[0]?.sent).toEqual([
      { method: "Page.enable", params: {} },
      { method: "Runtime.enable", params: {} },
      { method: "Emulation.setFocusEmulationEnabled", params: { enabled: true } },
      { method: "Runtime.addBinding", params: { name: "__adePick", executionContextName: "ade-pick" } },
      { method: "Page.addScriptToEvaluateOnNewDocument", params: { source, worldName: "ade-pick" } },
      { method: "Page.getFrameTree", params: {} },
      { method: "Page.createIsolatedWorld", params: { frameId: "F", worldName: "ade-pick" } },
      { method: "Runtime.evaluate", params: { expression: source, contextId: 7 } },
      { method: "Page.startScreencast", params: { format: "jpeg", quality: 70, maxWidth: 1280, maxHeight: 800 } },
    ]);
  });

  it("다시 붙을 때도 같은 순서로 주입", async () => {
    vi.useFakeTimers();
    const { connect, clients } = setup();
    await connect();
    clients[0]?.drop();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(clients[1]?.methods()).toEqual(clients[0]?.methods().slice(0, 9));
  });

  it("bindingCalled: 선택 스크립트 context의 올바른 메시지만 MainEvent로", async () => {
    const { connect, clients, events } = setup();
    const sessionId = await connect();
    const call = (payload: string, executionContextId = 7, name = "__adePick") =>
      clients[0]?.emit("Runtime.bindingCalled", { name, payload, executionContextId });
    const select = (count: number) =>
      JSON.stringify({
        kind: "select",
        rect: { x: 1, y: 2, width: 3, height: 4 },
        options: Array(count).fill({ label: "옵션", disabled: false }),
        selectedIndex: 0,
      });
    call("not json");
    call(JSON.stringify({ kind: "element" }));
    call(select(501));
    call(JSON.stringify({ kind: "stale" }), 99);
    call(JSON.stringify({ kind: "stale" }), 7, "other");
    expect(events).toEqual([]);
    call(JSON.stringify({ kind: "mode", on: true }));
    call(select(2));
    expect(events).toEqual([
      { type: "preview.cdp.page", sessionId, message: { kind: "mode", on: true } },
      { type: "preview.cdp.page", sessionId, message: JSON.parse(select(2)) },
    ]);
  });

  it("page 명령: 새 문서의 메인 frame 격리 공간에서 손잡이를 JSON 값으로 부름", async () => {
    const { connect, clients, handlers } = setup();
    const sessionId = await connect();
    await handlers["preview.cdp.page"]({ sessionId, command: { type: "mode", on: true } }, eventOf(1));
    expect(clients[0]?.sent.at(-1)).toEqual({
      method: "Runtime.evaluate",
      params: { expression: "__adePickControl.setMode(true)", contextId: 7 },
    });
    // iframe·다른 이름의 context는 무시, 메인 frame의 ade-pick만 새 context로
    clients[0]?.emit("Runtime.executionContextCreated", {
      context: { id: 8, name: "ade-pick", auxData: { frameId: "IF" } },
    });
    clients[0]?.emit("Runtime.executionContextCreated", { context: { id: 9, name: "", auxData: { frameId: "F" } } });
    clients[0]?.emit("Runtime.executionContextCreated", {
      context: { id: 10, name: "ade-pick", auxData: { frameId: "F" } },
    });
    const rect = { x: 1, y: 2, width: 3, height: 4 };
    await handlers["preview.cdp.page"](
      { sessionId, command: { type: "pin", id: "p1", rect, state: "done" } },
      eventOf(1),
    );
    await handlers["preview.cdp.page"]({ sessionId, command: { type: "selectValue", index: 2 } }, eventOf(1));
    expect(clients[0]?.sent.slice(-2)).toEqual([
      {
        method: "Runtime.evaluate",
        params: {
          expression: `__adePickControl.pin({"id":"p1","rect":${JSON.stringify(rect)},"state":"done"})`,
          contextId: 10,
        },
      },
      { method: "Runtime.evaluate", params: { expression: "__adePickControl.selectValue(2)", contextId: 10 } },
    ]);
  });

  it("forwardsFrameAndAcksOnlyAfterRenderer: 프레임은 MainEvent로, ack는 frameAck 뒤에만", async () => {
    const { connect, clients, events, handlers } = setup();
    const sessionId = await connect();
    clients[0]?.emit("Page.screencastFrame", FRAME);
    expect(events).toEqual([
      {
        type: "preview.cdp.frame",
        sessionId,
        frameId: 5,
        data: Buffer.from("jpeg"),
        width: 1920,
        height: 1080,
      },
    ]);
    expect(clients[0]?.methods()).not.toContain("Page.screencastFrameAck");
    await handlers["preview.cdp.frameAck"]({ sessionId, frameId: 5 }, eventOf(1));
    expect(clients[0]?.sent.at(-1)).toEqual({ method: "Page.screencastFrameAck", params: { sessionId: 5 } });
  });

  it("rejectsOtherSender: 다른 창이 남의 sessionId로 입력 → FORBIDDEN_SENDER (Review Focus 5)", async () => {
    const { connect, clients, handlers, click } = setup();
    const sessionId = await connect(1);
    const result = await handlers["preview.cdp.input"]({ sessionId, input: click }, eventOf(2));
    expect(result.ok ? null : result.error.code).toBe("FORBIDDEN_SENDER");
    expect(clients[0]?.methods()).not.toContain("Input.dispatchMouseEvent");
    await handlers["preview.cdp.input"]({ sessionId, input: click }, eventOf(1));
    expect(clients[0]?.sent.at(-1)).toEqual({
      method: "Input.dispatchMouseEvent",
      params: { type: "mousePressed", x: 10, y: 20, button: "left", buttons: 1, clickCount: 1, modifiers: 0 },
    });
  });

  it("dropsInputWhileReconnecting: 끊기면 입력을 조용히 버리고, 새 page에 같은 sessionId로 (Review Focus 1)", async () => {
    vi.useFakeTimers();
    const { connect, clients, handlers, click, state, states, events } = setup();
    const sessionId = await connect();
    state.list = [];
    clients[0]?.drop();
    await vi.advanceTimersByTimeAsync(0);
    expect(states()).toEqual(["reconnecting"]);
    const sentBefore = clients[0]?.sent.length;
    await expect(handlers["preview.cdp.input"]({ sessionId, input: click }, eventOf(1))).resolves.toEqual({
      ok: true,
      value: {},
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(clients).toHaveLength(1);
    expect(clients[0]?.sent.length).toBe(sentBefore);
    state.list = [page("B", "http://localhost:5173/#/x"), page("C", "http://localhost:5173/")];
    await vi.advanceTimersByTimeAsync(1_000);
    expect(clients).toHaveLength(2);
    expect(clients[1]?.methods().at(-1)).toBe("Page.startScreencast");
    expect(states()).toEqual(["reconnecting", "connected"]);
    // 같은 화면 주소(C)에 붙음
    expect(events.at(-1)).toMatchObject({
      sessionId,
      state: "connected",
      reason: "attach",
      url: "http://localhost:5173/",
      title: "창 C",
    });
    await handlers["preview.cdp.input"]({ sessionId, input: click }, eventOf(1));
    expect(clients[1]?.methods().at(-1)).toBe("Input.dispatchMouseEvent");
  });

  it("connected 까닭: 새 문서는 load, 같은 문서 안 이동은 inPage", async () => {
    const { connect, clients, replies, events } = setup();
    replies["Runtime.evaluate"] = async () => ({ result: { value: ["http://localhost:5173/#/b", "창 B"] } });
    await connect();
    clients[0]?.emit("Page.loadEventFired", {});
    clients[0]?.emit("Page.navigatedWithinDocument", {});
    const reasons = () => events.flatMap((event) => (event.type === "preview.cdp.state" ? [event.reason] : []));
    await vi.waitFor(() => expect(reasons()).toEqual(["load", "inPage"]));
    expect(events.at(-1)).toMatchObject({ state: "connected", url: "http://localhost:5173/#/b", title: "창 B" });
  });

  it("givesUpAfter30s: 30초 동안 page가 없으면 closed, 그 뒤로는 찾지 않음", async () => {
    vi.useFakeTimers();
    const { connect, clients, handlers, click, state, states, deps } = setup();
    const sessionId = await connect();
    state.list = null;
    clients[0]?.drop();
    await vi.advanceTimersByTimeAsync(29_000);
    expect(states()).toEqual(["reconnecting"]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(states()).toEqual(["reconnecting", "closed"]);
    const calls = deps.fetchJson.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(deps.fetchJson.mock.calls.length).toBe(calls);
    // 닫힌 세션에 늦게 온 입력도 오류 없이
    await expect(handlers["preview.cdp.input"]({ sessionId, input: click }, eventOf(1))).resolves.toMatchObject({
      ok: true,
    });
  });

  it("refusesForeignDebuggerUrl: 다른 호스트의 디버거 주소면 붙지 않음", async () => {
    const { handlers, state, deps } = setup();
    state.list = [page("A", "http://localhost:5173/", "10.0.0.5")];
    const result = await handlers["preview.cdp.connect"](
      { port: 9222, pageId: null, maxWidth: 1280, maxHeight: 800 },
      eventOf(1),
    );
    expect(result.ok).toBe(false);
    expect(deps.connect).not.toHaveBeenCalled();
  });

  it("창이 닫히면 정리: 포커스 에뮬레이션 끄기·전송 멈춤·닫기, 재연결 안 함", async () => {
    const { connect, clients, states } = setup();
    await connect(1);
    senderOf(1).emit("destroyed");
    await vi.waitFor(() => expect(clients[0]?.methods()).toEqual(expect.arrayContaining(["Page.stopScreencast"])));
    expect(clients[0]?.sent).toContainEqual({
      method: "Emulation.setFocusEmulationEnabled",
      params: { enabled: false },
    });
    // 선택 스크립트도 걷어냄
    expect(clients[0]?.sent).toContainEqual({
      method: "Runtime.evaluate",
      params: { expression: "__adePickControl.stop()", contextId: 7 },
    });
    await clients[0]?.client.closed;
    expect(states()).toEqual([]);
  });

  it("ADE 창이 새로고침·렌더러 종료되면 정리, 같은 문서 안 이동·iframe 이동은 그대로, 리스너는 창마다 한 벌", async () => {
    const { connect, clients, state, preview } = setup();
    state.list = [page("A", "http://localhost:5173/"), page("B", "http://localhost:5173/b")];
    await connect(1);
    await preview.handlers["preview.cdp.connect"]({ port: 9222, pageId: "B", maxWidth: 1, maxHeight: 1 }, eventOf(1));
    expect(senderOf(1).listenerCount("did-start-navigation")).toBe(1);
    expect(senderOf(1).listenerCount("render-process-gone")).toBe(1);
    expect(senderOf(1).listenerCount("destroyed")).toBe(1);
    senderOf(1).emit("did-start-navigation", { isMainFrame: true, isSameDocument: true });
    senderOf(1).emit("did-start-navigation", { isMainFrame: false, isSameDocument: false });
    expect(clients.map((fake) => fake.methods())).not.toContainEqual(expect.arrayContaining(["Page.stopScreencast"]));
    senderOf(1).emit("did-start-navigation", { isMainFrame: true, isSameDocument: false });
    await Promise.all(clients.map((fake) => fake.client.closed));
    // 렌더러 종료도 같은 정리
    await connect(1);
    senderOf(1).emit("render-process-gone", {}, { reason: "crashed" });
    await clients[2]?.client.closed;
  });

  it("앱 페이지가 응답하지 않으면 5초 뒤 붙기 실패, 소켓을 닫음", async () => {
    vi.useFakeTimers();
    const { handlers, clients, replies } = setup();
    replies["Page.enable"] = () => new Promise(() => undefined);
    const pending = handlers["preview.cdp.connect"](
      { port: 9222, pageId: null, maxWidth: 1, maxHeight: 1 },
      eventOf(1),
    );
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(pending).resolves.toMatchObject({ ok: false });
    await clients[0]?.client.closed;
  });

  it("다시 붙는 중 응답이 없어도 재시도하다 30초에 포기", async () => {
    vi.useFakeTimers();
    const { connect, clients, replies, states } = setup();
    await connect();
    replies["Page.enable"] = () => new Promise(() => undefined);
    clients[0]?.drop();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(clients.length).toBeGreaterThan(2);
    expect(states()).toEqual(["reconnecting", "closed"]);
  });

  it("다시 붙는 중 온 resize 크기로 전송 시작", async () => {
    vi.useFakeTimers();
    const { connect, clients, replies, handlers } = setup();
    const sessionId = await connect();
    const hold: { release: () => void } = { release: () => undefined };
    replies["Page.enable"] = () => new Promise((resolve) => void (hold.release = () => resolve({})));
    clients[0]?.drop();
    await vi.advanceTimersByTimeAsync(1_000);
    await handlers["preview.cdp.resize"]({ sessionId, maxWidth: 640, maxHeight: 400 }, eventOf(1));
    hold.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(clients[1]?.sent.filter(({ method }) => method === "Page.startScreencast").at(-1)?.params).toMatchObject({
      maxWidth: 640,
      maxHeight: 400,
    });
  });

  it("localhost 디버거 주소도 127.0.0.1로 붙음", async () => {
    const { connect, state, deps } = setup();
    state.list = [page("A", "http://localhost:5173/", "localhost")];
    await connect();
    expect(deps.connect).toHaveBeenCalledWith("ws://127.0.0.1:9222/devtools/page/A");
  });

  it("선택 스크립트 토큰: 다시 붙으면 이전 토큰을 넘기고, 같은 page에 새 세션이 열리면 이전 세션을 closed로 닫고 토큰을 이어받음", async () => {
    vi.useFakeTimers();
    const { connect, clients, events } = setup();
    const first = await connect(1);
    const [tokenA, none] = injectedOf(clients[0] ?? { sent: [] }) ?? [];
    expect(tokenA).toEqual(expect.any(String));
    expect(none).toBeNull();
    clients[0]?.drop();
    await vi.advanceTimersByTimeAsync(1_000);
    const [tokenB, previousB] = injectedOf(clients[1] ?? { sent: [] }) ?? [];
    expect(previousB).toBe(tokenA);
    expect(tokenB).not.toBe(tokenA);
    // 다른 창이 같은 page에 붙음
    await connect(2);
    expect(events).toContainEqual(expect.objectContaining({ sessionId: first, state: "closed" }));
    expect(clients[1]?.sent).toContainEqual({
      method: "Runtime.evaluate",
      params: { expression: "__adePickControl.stop()", contextId: 7 },
    });
    expect(injectedOf(clients[2] ?? { sent: [] })?.[1]).toBe(tokenB);
  });

  it("targets: Electron 판별 + page 목록", async () => {
    const { handlers } = setup();
    await expect(handlers["preview.cdp.targets"]({ port: 9222 }, eventOf(1))).resolves.toEqual({
      ok: true,
      value: { electron: true, pages: [{ id: "A", title: "창 A", url: "http://localhost:5173/" }] },
    });
  });

  it("navigate path: 지금 origin 안에서만", async () => {
    const { connect, clients, handlers } = setup();
    const sessionId = await connect();
    await handlers["preview.cdp.navigate"]({ sessionId, path: "/settings?a=1" }, eventOf(1));
    expect(clients[0]?.sent.at(-1)).toEqual({
      method: "Page.navigate",
      params: { url: "http://localhost:5173/settings?a=1" },
    });
    const foreign = await handlers["preview.cdp.navigate"]({ sessionId, path: "//evil.example/x" }, eventOf(1));
    expect(foreign.ok ? null : foreign.error.code).toBe("INVALID_INPUT");
    expect(sameOriginUrl("file:///app/index.html", "/x")).toBeNull();
  });

  it("capture: clip 없이 전체를 찍고 화면 CSS 크기 배율로 자름", async () => {
    const { connect, clients, handlers, replies, crops } = setup();
    replies["Page.captureScreenshot"] = async () => ({ data: Buffer.from("png").toString("base64") });
    const sessionId = await connect();
    clients[0]?.emit("Page.screencastFrame", FRAME);
    const result = await handlers["preview.cdp.capture"](
      { sessionId, rect: { x: 10, y: 20, width: 100, height: 40 } },
      eventOf(1),
    );
    expect(clients[0]?.sent).toContainEqual({ method: "Page.captureScreenshot", params: { format: "png" } });
    expect(crops).toEqual([{ bytes: Buffer.from("png"), box: { x: 20, y: 40, width: 200, height: 80 } }]);
    expect(result).toEqual({ ok: true, value: { data: "cropped", width: 200, height: 80 } });
  });

  it("capture: 3초 넘게 응답이 없으면 마지막 프레임을 자름", async () => {
    vi.useFakeTimers();
    const { connect, clients, handlers, replies, crops, imageSize } = setup();
    replies["Page.captureScreenshot"] = () => new Promise(() => undefined);
    const sessionId = await connect();
    clients[0]?.emit("Page.screencastFrame", FRAME);
    Object.assign(imageSize, { width: 1280, height: 720 });
    const pending = handlers["preview.cdp.capture"](
      { sessionId, rect: { x: 300, y: 150, width: 150, height: 75 } },
      eventOf(1),
    );
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(pending).resolves.toMatchObject({ ok: true });
    expect(crops).toEqual([{ bytes: Buffer.from("jpeg"), box: { x: 200, y: 100, width: 100, height: 50 } }]);
  });
});
