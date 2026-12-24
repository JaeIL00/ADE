import { useEffect, useState } from "react";
import type { hostBaseCommands } from "#shared/ipc/host.contract.mts";
import { HOST_LABEL, type HostName, type IpcError } from "#shared/ipc/rpc.mts";
import type { HostClient } from "./ipc/host-client.mts";

export type HostPing = { readonly host: HostName; readonly status: string };

// ping에 필요한 만큼만: 어느 Host 클라이언트든 공통 명령은 보낼 수 있음
type PingClient = Pick<HostClient<typeof hostBaseCommands>, "request">;

export type PingConnection =
  | { readonly status: "unavailable" | "idle" | "connecting" | "reconnecting" }
  | { readonly status: "connected"; readonly client: PingClient }
  | { readonly status: "failed"; readonly error: IpcError };

// 연결 상태별 표시 문구
export const HOST_IDLE_LABEL = "필요할 때 시작";

const STATUS_LABEL = {
  unavailable: "브라우저 미리보기: Host 없음",
  idle: HOST_IDLE_LABEL,
  connecting: "연결 중",
  reconnecting: "재연결 중",
} as const;

/**
 * 상태 바 문구
 * @param pid - ping 응답 ("pid 123" 또는 오류 코드), 응답 전이면 null
 */
export const hostPingStatus = (connection: PingConnection, pid: string | null): string =>
  connection.status === "connected"
    ? (pid ?? "연결 중")
    : connection.status === "failed"
      ? connection.error.code
      : STATUS_LABEL[connection.status];

// 이미 있는 연결로 연결될 때마다 ping (환경 구성 확인용)
const useSingleHostPing = (host: HostName, connection: PingConnection): HostPing => {
  const [pid, setPid] = useState<string | null>(null);
  const client = connection.status === "connected" ? connection.client : null;

  useEffect(() => {
    setPid(null);
    client &&
      void client
        .request("host.ping", {})
        .then((result) => setPid(result.ok ? `pid ${result.value.pid}` : result.error.code));
  }, [client]);

  return { host, status: hostPingStatus(connection, pid) };
};

/**
 * 모든 Host의 연결 상태
 * 작업 화면이 쓰는 연결을 그대로 받음: 따로 연결하면 Host가 스트림 이벤트를 포트 수만큼 보내 모든 이벤트가 두 번 전달됨
 */
export const useHostPing = (connections: Readonly<Record<HostName, PingConnection>>): readonly HostPing[] => [
  useSingleHostPing("agent", connections.agent),
  useSingleHostPing("workspace", connections.workspace),
  useSingleHostPing("pty", connections.pty),
];

// 연결 문제의 짧은 설명: 오류 코드(TIMEOUT 등)·연결 상태 → 사용자 말
const ISSUE_TEXT: Readonly<Record<string, string>> = {
  "연결 중": "연결하는 중…",
  "재연결 중": "다시 연결하는 중…",
  TIMEOUT: "응답 없음",
  HOST_UNAVAILABLE: "연결 끊김",
};

/**
 * 상태 바 Host 문제 항목 문구: 내부 이름·오류 코드("agent: TIMEOUT") 대신 "Claude 연결 · 응답 없음"
 * 원래 코드는 툴팁으로 (진단용)
 */
export const hostIssueText = (host: HostName, status: string): { readonly text: string; readonly title: string } => ({
  text: `${HOST_LABEL[host]} · ${ISSUE_TEXT[status] ?? (status === STATUS_LABEL.unavailable ? status : "연결 오류")}`,
  title: `${host} · ${status}`,
});
