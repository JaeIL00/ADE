import type { AgentStatusSummary } from "../domain/workspace-status.mts";
import type { z } from "zod";
import type { Result } from "../result.mts";

// Host 이름 (3.2)
export const HOST_NAMES = ["agent", "workspace", "pty"] as const;
export type HostName = (typeof HOST_NAMES)[number];

// 사용자에게 보여 줄 Host 이름 (내부 이름 agent·workspace·pty·"Host"는 화면에 쓰지 않음)
export const HOST_LABEL: Readonly<Record<HostName, string>> = {
  agent: "Claude 연결",
  workspace: "파일·Git",
  pty: "터미널",
};

// 경계 오류 코드: UI 문구는 이 코드에 매핑 (5.2)
export type IpcErrorCode =
  | "INVALID_INPUT"
  | "UNKNOWN_COMMAND"
  | "HANDLER_FAILED"
  | "FORBIDDEN_SENDER"
  | "HOST_UNAVAILABLE"
  | "TIMEOUT"
  | "PATH_OUTSIDE_WORKSPACE"
  | "PROJECT_NOT_TRUSTED"
  | "NO_WORKSPACE"
  | "FILE_NOT_FOUND"
  | "FILE_CHANGED_EXTERNALLY"
  | "FILE_EXISTS"
  // 디스크에 쓰지 못함 (권한·읽기 전용·공간 부족 등, 원인은 메시지에)
  | "FILE_WRITE_FAILED"
  | "GIT_PUSH_REJECTED"
  | "GIT_NOT_FOUND"
  | "GIT_FAILED"
  | "GIT_AUTH_FAILED"
  | "GIT_HOOK_FAILED"
  | "GIT_NO_UPSTREAM"
  | "GIT_NOTHING_TO_COMMIT"
  | "CLI_NOT_FOUND";

export type IpcError = { readonly code: IpcErrorCode; readonly message: string };

// 모든 명령 결과는 예외 대신 Result로 전달
export type IpcResult<T> = Result<T, IpcError>;

// 명령 계약: 이름 → 입력·출력 스키마
export type CommandSpec = { readonly input: z.ZodType; readonly output: z.ZodType };
export type CommandMap = Readonly<Record<string, CommandSpec>>;
export type CommandInput<M extends CommandMap, C extends keyof M> = z.input<M[C]["input"]>;
export type CommandOutput<M extends CommandMap, C extends keyof M> = z.output<M[C]["output"]>;

// 포트 위 RPC 메시지
export type RpcRequest = {
  readonly kind: "request";
  readonly requestId: number;
  readonly command: string;
  readonly input: unknown;
};
export type RpcResponse = {
  readonly kind: "response";
  readonly requestId: number;
  readonly result: IpcResult<unknown>;
};
export type RpcEvent<E = unknown> = { readonly kind: "event"; readonly event: E };
export type RpcMessage = RpcRequest | RpcResponse | RpcEvent;

// Main ↔ Host 제어 메시지 (parentPort)
export type HostControlMessage =
  | { readonly type: "renderer-port" }
  // Main → Agent Host: 신뢰했고 해시가 현재와 같은 루트 (D8)
  | { readonly type: "trusted-roots"; readonly roots: readonly string[] }
  // Main → Agent Host: 설정의 claude 수동 경로 (null이면 자동 탐지). 업데이트 후에도 다시 보내 캐시를 비움
  | { readonly type: "cli-config"; readonly path: string | null }
  // Main → Workspace·Agent Host: 이 작업 공간이 보이는지 (뒤에 있으면 감시·TS 서버·유휴 CLI를 줄임, 설계 8.2)
  | { readonly type: "visibility"; readonly visible: boolean };

// ready: 제어 메시지 리스너 등록 완료 (이전에 보낸 포트는 유실될 수 있음)
export type HostReportMessage =
  | { readonly type: "ready" }
  | { readonly type: "child-spawned"; readonly pid: number }
  | { readonly type: "child-exited"; readonly pid: number }
  // Agent Host → Main: 대화 상태 요약 (작업 공간 레일·알림, 렌더러가 휴면해도)
  | { readonly type: "agent-status"; readonly summary: AgentStatusSummary };

// 오류 생성 헬퍼
export const ipcError = (code: IpcErrorCode, message: string): IpcError => ({ code, message });
