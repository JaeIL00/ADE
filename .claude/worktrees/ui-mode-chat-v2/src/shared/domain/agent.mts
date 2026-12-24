import type { AlwaysScope } from "./permission-rules.mts";
import type { IpcError } from "../ipc/rpc.mts";
import type { BlockId, ProjectPath, RequestId, SessionId, ToolUseId, TurnId } from "./brand.mts";
import type { AskQuestion } from "./question.mts";
import type { PonytailLevel } from "./ponytail.mts";
import type { TodoItem, ToolCall } from "./tool.mts";

// 대화 설정 값 목록 (PRD 7.3, CF-02·04)
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

// Plan · 기본 · 편집 자동승인 · Auto · 전체 허용
export const PERMISSION_MODES = ["plan", "default", "acceptEdits", "auto", "bypassPermissions"] as const;
export type PermissionMode = (typeof PERMISSION_MODES)[number];

// 위험도 (DS 10.4): R0 조회 · R1 변경 · R2 실행 · R3 파괴
export type RiskLevel = "R0" | "R1" | "R2" | "R3";

// 새 대화·설정 바 설정 (PRD 7.3, CF-01~04)
export type ChatConfig = {
  readonly cwd: string;
  readonly model: string;
  // effort 미지원 모델이면 null
  readonly effort: Effort | null;
  readonly thinking: boolean;
  readonly permissionMode: PermissionMode;
};

// error: 연결 실패 원인 (다시 연결해 본 뒤 SDK mcpServerStatus가 알려 줄 때만)
export type McpStatus = { readonly name: string; readonly status: string; readonly error?: string };

// 세션 허용 규칙 한 줄 (SDK PermissionRuleValue): 도구 이름 + 범위(예: "npm test:*")
export type SessionRule = { readonly toolName: string; readonly ruleContent: string | null };

// 사용량 (M0-S2: 세션 첫 턴에 한 번 옴, utilization은 0~1)
export type RateLimitWindow = { readonly utilization: number | null; readonly resetsAt: number | null };
export type RateLimitInfo = {
  readonly status: string;
  readonly limitType: string | null;
  readonly fiveHour: RateLimitWindow | null;
  readonly sevenDay: RateLimitWindow | null;
  readonly overageStatus: string | null;
  readonly usingOverage: boolean;
};

// 컨텍스트 사용량 (마지막 API 호출 기준, US-03)
export type TurnContext = { readonly usedTokens: number; readonly windowTokens: number };

export type TurnUsage = {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheCreationTokens: number;
};

// 턴이 끝난 방식 (M0-S5: 중단은 aborted_tools, 미로그인은 api_error)
export type TurnEnding = "completed" | "interrupted" | "error" | "maxTurns";

// 사용자가 할 일이 정해진 API 실패 (SDK assistant error): 로그인 만료·결제·일시 장애·모델 없음 (목업 05 "안내 / 인증 오류")
export type TurnFailure = "auth" | "billing" | "overloaded" | "model";

// images: 결과에 실린 이미지 (스크린샷·이미지 Read) — 대화에 축소본, 누르면 원본
export type ToolResult = {
  readonly isError: boolean;
  readonly text: string;
  readonly images?: readonly ImageAttachment[];
};

// 백그라운드 작업 (M0-S9)
export type BackgroundTask = { readonly taskId: string; readonly description: string; readonly type: string };

// 서브에이전트 작업 사용량 (task_progress·task_notification, M0-S15)
export type TaskUsage = { readonly totalTokens: number; readonly toolUses: number; readonly durationMs: number };

/**
 * Agent Host → Renderer 도메인 이벤트 (ARCH 5.3 + M0 스파이크 결과)
 * SDK 원본 메시지는 Host의 어댑터가 이 형태로 바꿔 보냄
 */
export type AgentEvent =
  // CLI가 바뀌어 모델 목록을 다시 받아야 함 (설정 창 CLI 변경·업데이트)
  | { readonly type: "models.changed" }
  // 프로젝트의 대화 기록(JSONL)이 바뀜 (목업 10-12). external: 앱이 아닌 곳(터미널 claude --resume 등)에서 이어감
  | { readonly type: "sessions.changed"; readonly sessionId: string; readonly external: boolean }
  // 커밋 메시지 생성 중 지금까지의 텍스트 (메인 대화와 무관, Git 패널 입력창이 받음)
  | { readonly type: "commit.partial"; readonly text: string }
  | {
      readonly type: "session.init";
      readonly sessionId: SessionId;
      readonly model: string;
      readonly cwd: string;
      readonly tools: readonly string[];
      readonly slashCommands: readonly string[];
      readonly mcp: readonly McpStatus[];
      readonly cliVersion: string | null;
    }
  // origin auto: 백그라운드 작업 완료 등으로 사용자 입력 없이 시작된 턴 (M0-S9)
  // userMessageId: 사용자 턴이 가져간 보낸 메시지 id (되감기 지점, M4-08)
  | {
      readonly type: "turn.start";
      readonly turnId: TurnId;
      readonly origin: "user" | "auto";
      readonly userMessageId?: string;
    }
  // 이 턴이 첫 메시지 말고도 함께 가져간 보낸 메시지 (합쳐 시작했거나 응답 중 흡수됨, 보낸 순서)
  | { readonly type: "messages.absorbed"; readonly turnId: TurnId; readonly messageIds: readonly string[] }
  | { readonly type: "text.delta"; readonly turnId: TurnId; readonly blockId: BlockId; readonly text: string }
  | {
      readonly type: "thinking.delta";
      readonly turnId: TurnId;
      readonly blockId: BlockId;
      readonly text: string;
      // 받은 시각 (Renderer가 붙임 — "6초 동안 생각함", 목업 05-05). Host는 보내지 않음
      readonly at?: number;
    }
  | { readonly type: "thinking.tokens"; readonly turnId: TurnId; readonly estimated: number }
  | {
      readonly type: "tool.start";
      readonly turnId: TurnId;
      readonly toolUseId: ToolUseId;
      readonly parentToolUseId?: ToolUseId;
      readonly tool: ToolCall;
      // Host가 계산한 위험도 (UI는 다시 판단하지 않음, ARCH 5.3)
      readonly risk: RiskLevel;
    }
  | { readonly type: "tool.result"; readonly toolUseId: ToolUseId; readonly result: ToolResult }
  | {
      readonly type: "approval.request";
      readonly requestId: RequestId;
      readonly toolUseId: ToolUseId | null;
      readonly tool: ToolCall;
      readonly risk: RiskLevel;
      // SDK가 만든 승인 문구 (M0-S5: 앱이 문장을 다시 만들지 않음)
      readonly title: string | null;
      readonly displayName: string | null;
      readonly reason: string | null;
      readonly protectedBranch?: string;
      // Write가 이미 있는 파일을 통째로 바꿈 (새 파일 만들기와 구분)
      readonly overwrite?: true;
      // 한 키로 승인되면 안 되는 요청 (CLI 안전 힌트): 기본 버튼은 거부, 허용 단축키 없음
      readonly defaultToNo?: true;
      // "이 대화에서 항상 허용"을 고르면 바뀌는 것 (비어 있으면 이번만 허용과 같음)
      readonly always?: readonly AlwaysScope[];
    }
  // 묻지 않고 거부됨 (자동 모드 분류기·거부 규칙 등)
  | { readonly type: "permission.denied"; readonly toolUseId: ToolUseId; readonly reason: string }
  // 이 세션에 남은 예약된 프롬프트 수 (/loop·CronCreate·ScheduleWakeup)
  | { readonly type: "session.crons"; readonly count: number }
  // 중단 등으로 대기 중이던 승인이 취소됨 (M0-S5)
  | { readonly type: "approval.cancelled"; readonly requestId: RequestId }
  // Claude의 질문 (AskUserQuestion, M0-S15): 답은 chat.answer로
  | {
      readonly type: "question.request";
      readonly requestId: RequestId;
      readonly toolUseId: ToolUseId | null;
      readonly questions: readonly AskQuestion[];
    }
  | { readonly type: "question.cancelled"; readonly requestId: RequestId }
  | { readonly type: "todo.update"; readonly items: readonly TodoItem[] }
  // 백그라운드 작업 (M0-S9, M3-06): at은 Host가 받은 시각
  | { readonly type: "tasks.update"; readonly tasks: readonly BackgroundTask[]; readonly at: number }
  // 작업 등록 (task_started): 포그라운드로 시작해 나중에 백그라운드로 옮겨질 수 있음 (M0-S15)
  | {
      readonly type: "task.start";
      readonly taskId: string;
      readonly toolUseId: ToolUseId | null;
      readonly description: string;
      readonly taskType: string;
      readonly subagentType: string | null;
      readonly backgrounded: boolean;
      readonly at: number;
    }
  // 작업 상태 변경 (task_updated patch)
  | {
      readonly type: "task.patch";
      readonly taskId: string;
      readonly status: string | null;
      readonly backgrounded: boolean | null;
      readonly at: number;
    }
  // 서브에이전트 진행 (task_progress): 한 줄 요약·사용량
  | {
      readonly type: "task.progress";
      readonly taskId: string;
      readonly summary: string | null;
      readonly lastTool: string | null;
      readonly usage: TaskUsage | null;
    }
  | {
      readonly type: "task.done";
      readonly taskId: string;
      readonly status: string;
      readonly outputFile: string | null;
      readonly summary: string | null;
      readonly usage?: TaskUsage;
      readonly at: number;
    }
  // 훅 진행 (M0-S1: 사용자 훅이 수십 초 걸릴 수 있음)
  | {
      readonly type: "hook.progress";
      readonly hookId: string;
      readonly name: string;
      readonly phase: "started" | "done";
      readonly outcome: string | null;
      // 끝난 훅만 (CH-15): 훅 이벤트(PreToolUse 등)·종료 코드(2 = 막음)·사람이 읽을 이유(stderr 앞부분)
      readonly event?: string | null;
      readonly exitCode?: number | null;
      readonly detail?: string | null;
      // 걸린 시간 (시작을 못 봤으면 null, 목업 14-10 느린 훅)
      readonly durationMs?: number | null;
    }
  // ponytail 훅이 이 세션에 주입한 레벨 (PT-09: SessionStart·/ponytail 명령의 훅 출력)
  | { readonly type: "ponytail.level"; readonly level: PonytailLevel }
  // ponytail 재사용·새 정의·중복 의심·열린 호출자 (PT-17·18: Host가 편집 도구·git grep으로 셈, 세션 누적)
  | {
      readonly type: "ponytail.metrics";
      readonly reused: number;
      readonly created: number;
      readonly dupes: readonly { readonly name: string; readonly like: string }[];
      // 작업 폴더 기준 "파일:줄"
      readonly openCallers: readonly string[];
    }
  // 한 줄 진행 요약 (task_summary.detail, status requesting·compacting), null이면 지움
  | { readonly type: "status"; readonly text: string | null }
  // API 재시도 (SDK system/api_retry): 최대 횟수·HTTP 상태(연결 오류면 null)·오류 종류 (목업 05-08)
  | {
      readonly type: "api.retry";
      readonly attempt: number;
      readonly delayMs: number;
      readonly maxRetries?: number;
      readonly status?: number | null;
      readonly cause?: string | null;
    }
  // "이 대화에서 항상 허용"으로 쌓인 규칙 (CH-17): 세션을 다시 시작하면 사라지므로 비어 있는 목록도 알림
  | { readonly type: "permissions.sessionRules"; readonly rules: readonly SessionRule[] }
  // MCP 서버 상태가 바뀜 (다시 연결한 뒤, 목업 14-13)
  | { readonly type: "session.mcp"; readonly mcp: readonly McpStatus[] }
  // "항상 허용"으로 CLI의 권한 모드가 바뀜 (예: 편집 자동 승인): 설정 바가 실제 모드와 같게
  | { readonly type: "permissions.mode"; readonly mode: PermissionMode }
  // 대화 압축 (compact_boundary): 앞 대화가 요약으로 바뀜 — 자동(컨텍스트 참) 또는 /compact
  | {
      readonly type: "context.compacted";
      readonly trigger: "manual" | "auto";
      // 지난 대화를 다시 열 때(요약 메시지로 알아냄)는 토큰 수를 모름
      readonly preTokens: number | null;
      readonly postTokens: number | null;
    }
  | { readonly type: "rateLimit"; readonly info: RateLimitInfo; readonly receivedAt: number }
  | {
      readonly type: "turn.end";
      readonly turnId: TurnId;
      readonly ending: TurnEnding;
      readonly resultText: string | null;
      readonly usage: TurnUsage;
      // 이 턴의 비용 (세션 누적 아님)
      readonly costUsd: number;
      // 턴에 걸린 시간 (result.duration_ms, 모르면 없음)
      readonly durationMs?: number;
      readonly touchedPaths: readonly ProjectPath[];
      readonly context?: TurnContext;
      readonly failure?: TurnFailure;
    }
  | { readonly type: "error"; readonly error: IpcError };

// 사용자 메시지 입력 (텍스트 + 이미지 첨부, M0-S3)
export type ImageAttachment = {
  readonly mediaType: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
  readonly data: string;
};
export type UserMessageInput = { readonly text: string; readonly images?: readonly ImageAttachment[] | undefined };

// 승인 응답 (M0-S5: 거부 사유는 다음 응답에 그대로 반영됨)
// scope session: "이 대화에서 항상 허용" (SDK suggestions를 updatedPermissions로 돌려줌)
export type ApprovalDecision =
  | { readonly behavior: "allow"; readonly scope?: "once" | "session" | undefined }
  | { readonly behavior: "deny"; readonly message: string };

// 대화 요약 중 상태 글 (SDK status "compacting", 목업 05-13 "대화를 요약하는 중")
export const COMPACTING_STATUS = "대화를 요약하는 중";
