import { useEffect, useState } from "react";
import { type CommandMap, HOST_LABEL, type HostName, type IpcError } from "#shared/ipc/rpc.mts";
import { hasAdeBridge } from "../lib/runtime.mts";
import { type WorkspaceScope, useScope } from "../stores/scope.mts";
import { type HostClient, connectHost } from "./host-client.mts";
import { onScopeEvent } from "./main-events.mts";
import { retryWithBackoff } from "./retry.mts";

// 재연결 대기 시간: 250ms → 500ms → 1s (최대 3회)
const RECONNECT_DELAYS = [250, 500, 1000] as const;

export type HostConnection<M extends CommandMap, E> =
  | { readonly status: "unavailable" }
  // 아직 필요 없어 연결하지 않음 (pty: 터미널을 처음 열 때 연결하고 그때 Host가 뜸)
  | { readonly status: "idle" }
  | { readonly status: "connecting" | "reconnecting" }
  | { readonly status: "connected"; readonly client: HostClient<M, E> }
  | { readonly status: "failed"; readonly error: IpcError };

/**
 * 이 작업 공간 Host 연결 유지 훅 (컴포넌트가 속한 작업 공간 범위의 Host): host.crashed를 받으면 기존 클라이언트를 닫고 재연결 (재시작을 멈췄으면 host.restarted까지 대기)
 * @param host - 연결할 Host
 * @param enabled - false면 연결하지 않고 기다림 (true가 되면 연결)
 * @param target - 연결할 범위 (대화 탭의 agent Host, 없으면 컴포넌트의 작업 공간)
 * @returns 현재 연결 상태
 */
export const useHostClient = <M extends CommandMap, E = unknown>(
  host: HostName,
  enabled = true,
  target?: WorkspaceScope,
): HostConnection<M, E> => {
  const bridged = hasAdeBridge();
  const live = bridged && enabled;
  const workspace = useScope();
  const scope = target ?? workspace;
  const [connection, setConnection] = useState<HostConnection<M, E>>(
    !bridged ? { status: "unavailable" } : enabled ? { status: "connecting" } : { status: "idle" },
  );

  useEffect(() => {
    // 미리보기 패널에서는 preload가 없어 연결하지 않음
    // generation: 연결 시도 차례 (재연결이 겹치면 늦게 끝난 옛 시도의 클라이언트를 닫음)
    const state: { disposed: boolean; client: HostClient<M, E> | null; generation: number } = {
      disposed: false,
      client: null,
      generation: 0,
    };

    // 연결 결과를 상태에 반영 (정리 후·더 새 시도가 있으면 도착한 클라이언트는 바로 닫음)
    const connect = async (status: "connecting" | "reconnecting"): Promise<void> => {
      state.generation += 1;
      const generation = state.generation;
      setConnection({ status });
      const result = await retryWithBackoff(() => connectHost<M, E>(host, scope), RECONNECT_DELAYS);
      const stale = state.disposed || generation !== state.generation;
      stale && result.ok && result.value.close();
      state.client = !stale && result.ok ? result.value : null;
      !stale &&
        setConnection(
          result.ok ? { status: "connected", client: result.value } : { status: "failed", error: result.error },
        );
    };

    // 크래시한 Host의 포트를 닫고 새 포트로 다시 연결
    const reconnect = (): void => {
      state.client?.close();
      state.client = null;
      void connect("reconnecting");
    };

    // 재시작을 멈춘 Host: 연결을 닫고 사용자가 다시 시작할 때까지 기다림 (host.restarted에 다시 연결)
    const stop = (): void => {
      state.client?.close();
      state.client = null;
      setConnection({
        status: "failed",
        error: {
          code: "HOST_UNAVAILABLE",
          message: `${HOST_LABEL[host]} 프로세스가 계속 종료되어 다시 시작하지 않았습니다.`,
        },
      });
    };

    const unsubscribe = live
      ? onScopeEvent(scope, (event) => {
          const mine = "host" in event && event.host === host;
          mine && event.type === "host.crashed" && (event.restarting ? reconnect() : stop());
          mine && event.type === "host.restarted" && reconnect();
        })
      : () => undefined;
    live && void connect("connecting");

    return () => {
      state.disposed = true;
      unsubscribe();
      state.client?.close();
    };
  }, [live, host, scope]);

  return connection;
};
