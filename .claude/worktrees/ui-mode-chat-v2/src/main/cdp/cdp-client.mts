// CDP WebSocket JSON-RPC 클라이언트 (설계 UI-MODE-ELECTRON 5.1, 소켓 생성자 주입)

// 쓰는 부분만 (Node 내장 WebSocket·테스트 가짜)
export type WebSocketLike = {
  send: (data: string) => void;
  close: () => void;
  addEventListener: (
    type: "open" | "message" | "close" | "error",
    listener: (event: { data?: unknown }) => void,
  ) => void;
};

export type CdpListener = (method: string, params: unknown) => void;

export type CdpClient = {
  send: (method: string, params?: object) => Promise<unknown>;
  // 이벤트 구독, 반환값은 해제
  on: (listener: CdpListener) => () => void;
  close: () => void;
  closed: Promise<void>;
};

type Pending = { readonly resolve: (value: unknown) => void; readonly reject: (error: Error) => void };

type Incoming = {
  id?: number;
  result?: unknown;
  error?: { message?: string };
  method?: string;
  params?: unknown;
};

const parseMessage = (data: unknown): Incoming | null => {
  try {
    const value: unknown = typeof data === "string" ? JSON.parse(data) : null;
    return typeof value === "object" && value !== null ? (value as Incoming) : null;
  } catch {
    return null;
  }
};

const closedError = () => new Error("CDP 연결이 닫혔어요");

// 앱이 응답하지 않아 소켓이 열리지 않을 때 포기하는 시간
const CONNECT_TIMEOUT_MS = 5_000;

// 열린 뒤 resolve, 열리기 전에 실패하거나 시간이 지나면 reject (시간 초과면 소켓도 닫음)
export const connectCdp = (
  wsUrl: string,
  make: (url: string) => WebSocketLike = (url) => new WebSocket(url),
  timeoutMs = CONNECT_TIMEOUT_MS,
): Promise<CdpClient> =>
  new Promise((resolveConnect, rejectConnect) => {
    const socket = make(wsUrl);
    // 연결 하나의 수명 동안만 쓰는 상태라 클로저 안에서 갱신
    const pending = new Map<number, Pending>();
    const listeners = new Set<CdpListener>();
    const state = { nextId: 0, open: false, closed: false };
    const timer = setTimeout(
      () => void (state.open || (rejectConnect(new Error(`CDP 연결 시간 초과: ${wsUrl}`)), socket.close())),
      timeoutMs,
    );
    const closed = new Promise<void>((resolveClosed) => {
      socket.addEventListener("close", () => {
        clearTimeout(timer);
        state.closed = true;
        pending.forEach(({ reject }) => reject(closedError()));
        pending.clear();
        listeners.clear();
        resolveClosed();
        state.open || rejectConnect(new Error(`CDP 연결 실패: ${wsUrl}`));
      });
    });
    socket.addEventListener("error", () => void (state.open || rejectConnect(new Error(`CDP 연결 실패: ${wsUrl}`))));
    // 응답: 대기 요청 끝내기
    const settle = (id: number, message: Incoming) => {
      const waiting = pending.get(id);
      pending.delete(id);
      waiting &&
        (message.error
          ? waiting.reject(new Error(message.error.message ?? "CDP 오류"))
          : waiting.resolve(message.result));
    };
    // 이벤트: 구독자에게
    const emit = (method: string, params: unknown) => listeners.forEach((listener) => listener(method, params));
    socket.addEventListener("message", (event) => {
      const message = parseMessage(event.data);
      return typeof message?.id === "number"
        ? settle(message.id, message)
        : typeof message?.method === "string" && emit(message.method, message.params);
    });

    const send = (method: string, params: object = {}): Promise<unknown> =>
      state.closed
        ? Promise.reject(closedError())
        : new Promise((resolve, reject) => {
            state.nextId += 1;
            pending.set(state.nextId, { resolve, reject });
            socket.send(JSON.stringify({ id: state.nextId, method, params }));
          });

    const on = (listener: CdpListener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    };

    socket.addEventListener("open", () => {
      clearTimeout(timer);
      state.open = true;
      resolveConnect({ send, on, close: () => socket.close(), closed });
    });
  });
