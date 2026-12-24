import { HOST_PORT_MESSAGE } from "#shared/ipc/main.contract.mts";
import type { CommandMap, HostName, IpcResult } from "#shared/ipc/rpc.mts";
import { err } from "#shared/result.mts";
import { type HostClient, createRpcClient } from "./rpc-client.mts";

export type { HostClient, RequestOptions } from "./rpc-client.mts";

type PortWait = { readonly promise: Promise<MessagePort>; readonly cancel: () => void };
type Waiter = (port: MessagePort) => void;

// Host별 포트 대기열: 도착한 포트는 가장 먼저 기다린 한 곳에만 전달
// (StrictMode 이중 실행 등으로 대기가 겹쳐도 같은 포트를 두 클라이언트가 나눠 갖지 않음)
const waiters = new Map<HostName, readonly Waiter[]>();
const listening = { value: false };

// 대기열에서 꺼내고 포트 전달
const deliver = (host: HostName, first: Waiter, rest: readonly Waiter[], port: MessagePort): void => {
  waiters.set(host, rest);
  first(port);
};

// preload가 전달한 포트를 대기열 맨 앞에 전달
const onPortMessage = (event: MessageEvent<{ type?: string; host?: HostName }>): void => {
  const [port] = event.ports;
  const host = event.data.host;
  const valid =
    event.source === window && event.origin === window.location.origin && event.data.type === HOST_PORT_MESSAGE;
  const [first, ...rest] = (valid && host && waiters.get(host)) || [];
  first && port && host && deliver(host, first, rest, port);
};

// Host 포트 수신 대기 (연결 실패 시 cancel로 대기열에서 제거, K1)
const waitForPort = (host: HostName): PortWait => {
  const holder: { waiter?: Waiter } = {};
  const promise = new Promise<MessagePort>((resolve) => {
    holder.waiter = resolve;
  });
  const waiter = holder.waiter as Waiter;
  waiters.set(host, [...(waiters.get(host) ?? []), waiter]);
  listening.value || window.addEventListener("message", onPortMessage);
  listening.value = true;
  const cancel = (): void =>
    void waiters.set(
      host,
      (waiters.get(host) ?? []).filter((item) => item !== waiter),
    );
  return { promise, cancel };
};

/**
 * Host와 MessagePort 연결
 * @returns 연결된 RPC 클라이언트 또는 오류
 */
export const connectHost = async <M extends CommandMap, E = unknown>(
  host: HostName,
): Promise<IpcResult<HostClient<M, E>>> => {
  const wait = waitForPort(host);
  const result = await window.ade.invoke("streams.connect", { host });
  return result.ok
    ? { ok: true, value: createRpcClient<M, E>(await wait.promise) }
    : (wait.cancel(), err(result.error));
};
