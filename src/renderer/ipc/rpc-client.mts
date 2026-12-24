import type { CommandInput, CommandMap, CommandOutput, IpcResult, RpcMessage, RpcRequest } from "#shared/ipc/rpc.mts";
import { ipcError } from "#shared/ipc/rpc.mts";
import { err } from "#shared/result.mts";

// 요청별 옵션: null이면 제한 시간 없음 (push·hook이 있는 commit 등 긴 명령)
export type RequestOptions = { readonly timeoutMs?: number | null };

export type HostClient<M extends CommandMap, E = unknown> = {
  readonly request: <C extends keyof M & string>(
    command: C,
    input: CommandInput<M, C>,
    options?: RequestOptions,
  ) => Promise<IpcResult<CommandOutput<M, C>>>;
  readonly onEvent: (listener: (event: E) => void) => () => void;
  readonly close: () => void;
};

type Pending = {
  readonly resolve: (result: IpcResult<unknown>) => void;
  readonly timer: ReturnType<typeof setTimeout> | undefined;
};

/**
 * 포트 위 RPC 클라이언트: requestId로 응답 짝짓기, 제한 시간, 종료 시 정리
 * @param port - Host와 연결된 MessagePort
 * @returns 계약 기반 클라이언트
 */
export const createRpcClient = <M extends CommandMap, E>(
  port: MessagePort,
  defaults: { readonly timeoutMs: number } = { timeoutMs: 30_000 },
): HostClient<M, E> => {
  const pending = new Map<number, Pending>();
  const listeners = new Set<(event: E) => void>();
  const counter = { next: 1 };

  // 대기 중인 요청 하나를 결과로 끝냄
  const settle = (requestId: number, result: IpcResult<unknown>): void => {
    const entry = pending.get(requestId);
    pending.delete(requestId);
    clearTimeout(entry?.timer);
    entry?.resolve(result);
  };

  port.addEventListener("message", ({ data }: MessageEvent<RpcMessage>) => {
    data.kind === "response" && settle(data.requestId, data.result);
    data.kind === "event" && listeners.forEach((listener) => listener(data.event as E));
  });
  port.start();

  return {
    request: (command, input, options) =>
      new Promise((resolve) => {
        const requestId = counter.next++;
        const timeoutMs = options?.timeoutMs === undefined ? defaults.timeoutMs : options.timeoutMs;
        const timer =
          timeoutMs === null
            ? undefined
            : setTimeout(
                () =>
                  settle(requestId, err(ipcError("TIMEOUT", `${command} 응답이 ${timeoutMs}ms 안에 오지 않았습니다.`))),
                timeoutMs,
              );
        pending.set(requestId, { resolve: resolve as Pending["resolve"], timer });
        port.postMessage({ kind: "request", requestId, command, input } satisfies RpcRequest);
      }),
    onEvent: (listener) => (listeners.add(listener), () => void listeners.delete(listener)),
    close: () => {
      [...pending.keys()].forEach((id) =>
        settle(id, err(ipcError("HOST_UNAVAILABLE", "앱 내부 연결이 끊어졌습니다."))),
      );
      listeners.clear();
      port.close();
    },
  };
};
