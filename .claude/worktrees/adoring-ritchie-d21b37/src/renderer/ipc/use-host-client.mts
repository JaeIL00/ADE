import { useEffect, useState } from "react";
import { type CommandMap, HOST_LABEL, type HostName, type IpcError } from "#shared/ipc/rpc.mts";
import { hasAdeBridge } from "../lib/runtime.mts";
import { type HostClient, connectHost } from "./host-client.mts";
import { retryWithBackoff } from "./retry.mts";

// 재연결 대기 시간: 250ms → 500ms → 1s (최대 3회)
const RECONNECT_DELAYS = [250, 500, 1000] as const;

export type HostConnection<M extends CommandMap, E> =
  | { readonly status: "unavailable" }
  | { readonly status: "connecting" | "reconnecting" }
  | { readonly status: "connected"; readonly client: HostClient<M, E> }
  | { readonly status: "failed"; readonly error: IpcError };

/**
 * Host 연결 유지 훅: host.crashed를 받으면 기존 클라이언트를 닫고 재연결 (재시작을 멈췄으면 host.restarted까지 대기)
 * @param host - 연결할 Host
 * @returns 현재 연결 상태
 */
export const useHostClient = <M extends CommandMap, E = unknown>(host: HostName): HostConnection<M, E> => {
  const bridged = hasAdeBridge();
  const [connection, setConnection] = useState<HostConnection<M, E>>(
    bridged ? { status: "connecting" } : { status: "unavailable" },
  );

  useEffect(() => {
    // 미리보기 패널에서는 preload가 없어 연결하지 않음
    const state: { disposed: boolean; client: HostClient<M, E> | null } = { disposed: false, client: null };

    // 연결 결과를 상태에 반영 (정리 후 도착한 클라이언트는 바로 닫음)
    const connect = async (status: "connecting" | "reconnecting"): Promise<void> => {
      setConnection({ status });
      const result = await retryWithBackoff(() => connectHost<M, E>(host), RECONNECT_DELAYS);
      const stale = state.disposed;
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

    const unsubscribe = bridged
      ? window.ade.onMainEvent((event) => {
          const mine = "host" in event && event.host === host;
          mine && event.type === "host.crashed" && (event.restarting ? reconnect() : stop());
          mine && event.type === "host.restarted" && reconnect();
        })
      : () => undefined;
    bridged && void connect("connecting");

    return () => {
      state.disposed = true;
      unsubscribe();
      state.client?.close();
    };
  }, [bridged, host]);

  return connection;
};
