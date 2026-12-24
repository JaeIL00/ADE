import type { MessagePortMain } from "electron";
import type { z } from "zod";
import {
  type CommandMap,
  type IpcResult,
  type RpcEvent,
  type RpcRequest,
  type RpcResponse,
  ipcError,
} from "#shared/ipc/rpc.mts";
import { err } from "#shared/result.mts";

// 핸들러 결과: 실패는 예외 대신 IpcError 코드로 (5.2)
export type HandlerResult<T> = IpcResult<T> | Promise<IpcResult<T>>;

// 계약에서 파생한 핸들러 맵: 입력은 zod 검증 후 값
export type Handlers<M extends CommandMap> = {
  readonly [C in keyof M]: (input: z.output<M[C]["input"]>) => HandlerResult<z.input<M[C]["output"]>>;
};

export type RpcServer<E> = { readonly emit: (event: E) => void };

// 요청 형태 검사 (입력 방향만 검증, 5.2)
const isRequest = (data: unknown): data is RpcRequest =>
  typeof data === "object" &&
  data !== null &&
  (data as { kind?: unknown }).kind === "request" &&
  typeof (data as { requestId?: unknown }).requestId === "number" &&
  typeof (data as { command?: unknown }).command === "string";

// 명령 하나를 검증·실행해 Result로 변환 (예상 못 한 예외는 HANDLER_FAILED)
export const dispatch = async <M extends CommandMap>(
  commands: M,
  handlers: Handlers<M>,
  request: RpcRequest,
): Promise<IpcResult<unknown>> => {
  const spec = Object.hasOwn(commands, request.command) ? commands[request.command] : undefined;
  const handler = spec ? handlers[request.command as keyof M] : undefined;
  const parsed = spec?.input.safeParse(request.input);

  return !spec || !handler
    ? err(ipcError("UNKNOWN_COMMAND", `알 수 없는 명령: ${request.command}`))
    : !parsed?.success
      ? err(ipcError("INVALID_INPUT", parsed?.error.message ?? "입력 검증 실패"))
      : Promise.resolve()
          .then((): Promise<IpcResult<unknown>> | IpcResult<unknown> => handler(parsed.data as never)) // 계약 스키마로 검증을 마친 값
          .catch((error: unknown) =>
            err(ipcError("HANDLER_FAILED", error instanceof Error ? error.message : String(error))),
          );
};

/**
 * 포트에 계약 기반 RPC 서버 연결
 * @returns 스트림 이벤트 전송 함수
 */
export const serveRpc = <M extends CommandMap, E>(
  port: MessagePortMain,
  commands: M,
  handlers: Handlers<M>,
): RpcServer<E> => {
  port.on("message", ({ data }) => {
    isRequest(data) &&
      void dispatch(commands, handlers, data).then((result) =>
        port.postMessage({ kind: "response", requestId: data.requestId, result } satisfies RpcResponse),
      );
  });
  port.start();
  return { emit: (event) => port.postMessage({ kind: "event", event } satisfies RpcEvent<E>) };
};
