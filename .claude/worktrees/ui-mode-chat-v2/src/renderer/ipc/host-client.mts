import { HOST_PORT_MESSAGE } from "#shared/ipc/main.contract.mts";
import type { CommandMap, HostName, IpcResult } from "#shared/ipc/rpc.mts";
import { err } from "#shared/result.mts";
import { type WorkspaceScope, runInScope } from "../stores/scope.mts";
import { type HostClient, createRpcClient } from "./rpc-client.mts";

export type { HostClient, RequestOptions } from "./rpc-client.mts";

type PortWait = { readonly promise: Promise<MessagePort>; readonly cancel: () => void };
type Waiter = (port: MessagePort) => void;

// 작업 공간·Host별 포트 대기열: 도착한 포트는 가장 먼저 기다린 한 곳에만 전달
// (StrictMode 이중 실행 등으로 대기가 겹쳐도 같은 포트를 두 클라이언트가 나눠 갖지 않음)
const waiters = new Map<string, readonly Waiter[]>();

// 대기열 열쇠 (작업 공간마다 Host 세트가 따로)
const waitKey = (workspaceId: string, host: HostName): string => `${workspaceId}:${host}`;
const listening = { value: false };

// 대기열에서 꺼내고 포트 전달
const deliver = (key: string, first: Waiter, rest: readonly Waiter[], port: MessagePort): void => {
  waiters.set(key, rest);
  first(port);
};

// preload가 전달한 포트를 대기열 맨 앞에 전달
const onPortMessage = (event: MessageEvent<{ type?: string; host?: HostName; workspaceId?: string }>): void => {
  const [port] = event.ports;
  const { host, workspaceId } = event.data;
  const key = host && workspaceId ? waitKey(workspaceId, host) : null;
  const valid =
    event.source === window && event.origin === window.location.origin && event.data.type === HOST_PORT_MESSAGE;
  const [first, ...rest] = (valid && key && waiters.get(key)) || [];
  first && port && key && deliver(key, first, rest, port);
};

// Host 포트 수신 대기 (연결 실패 시 cancel로 대기열에서 제거, K1)
const waitForPort = (key: string): PortWait => {
  const holder: { waiter?: Waiter } = {};
  const promise = new Promise<MessagePort>((resolve) => {
    holder.waiter = resolve;
  });
  const waiter = holder.waiter as Waiter;
  waiters.set(key, [...(waiters.get(key) ?? []), waiter]);
  listening.value || window.addEventListener("message", onPortMessage);
  listening.value = true;
  const cancel = (): void =>
    void waiters.set(
      key,
      (waiters.get(key) ?? []).filter((item) => item !== waiter),
    );
  return { promise, cancel };
};

// Host 이벤트는 그 작업 공간 범위에서 처리 (뒤에 있는 작업 공간의 이벤트가 들어가 있는 작업 공간 스토어로 가지 않게)
export const scopedClient = <M extends CommandMap, E>(
  client: HostClient<M, E>,
  scope: WorkspaceScope,
): HostClient<M, E> => ({
  ...client,
  onEvent: (listener) => client.onEvent((event) => runInScope(scope, () => listener(event))),
});

/**
 * 작업 공간 Host와 MessagePort 연결
 * @param scope - 연결할 작업 공간 범위 (id = 작업 공간 id)
 * @returns 연결된 RPC 클라이언트 또는 오류
 */
export const connectHost = async <M extends CommandMap, E = unknown>(
  host: HostName,
  scope: WorkspaceScope,
): Promise<IpcResult<HostClient<M, E>>> => {
  const wait = waitForPort(waitKey(scope.id, host));
  const result = await window.ade.invoke("streams.connect", { host, workspaceId: scope.id });
  return result.ok
    ? { ok: true, value: scopedClient(createRpcClient<M, E>(await wait.promise), scope) }
    : (wait.cancel(), err(result.error));
};
