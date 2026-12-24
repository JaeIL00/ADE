import type { ApprovalDecision } from "#shared/domain/agent.mts";
import type { Attachment } from "#shared/domain/attachment.mts";
import type { RequestId } from "#shared/domain/brand.mts";
import type { QuestionAnswer } from "#shared/domain/question.mts";
import { createChatScoped } from "./scope.mts";

// 대화 결정 다리 (설계 v0.4 그리드): 모든 작업 공간 그리드 칸에서 그 작업 공간의 승인·질문에 답함
// 작업 화면(Workspace)이 자기 대화 제어를 걸어 두고, 칸은 같은 범위에서 꺼내 씀
type ChatActions = {
  readonly decide: ((requestId: RequestId, decision: ApprovalDecision) => void) | null;
  readonly answer: ((requestId: RequestId, answer: QuestionAnswer | null) => void) | null;
};

export const useChatActions = createChatScoped<ChatActions>(() => ({ decide: null, answer: null }));

// 작업 공간 화면(대화 목록·Git 패널·팔레트·하단 작업 탭)이 보이는 대화 탭에 시키는 일: 대화 탭 화면이 자기 제어를 걸어 둠
export type ChatCommands = {
  // 대화 목록에서 고른 대화 이어 열기
  readonly resume: (sessionId: string) => Promise<boolean>;
  // 새 대화 (응답 중이면 확인), 시작했으면 true
  readonly newChat: () => Promise<boolean>;
  readonly send: (text: string, attachments?: readonly Attachment[]) => Promise<void>;
  readonly stopJob: (taskId: string) => Promise<void>;
  readonly jobOutput: (taskId: string) => Promise<string | null>;
  // 확인 없이 지금 대화를 멈추고 비움 (첫 탭을 닫을 때)
  readonly reset: () => Promise<void>;
  // MCP 서버 다시 연결 (상태 바 MCP 항목): 실패하면 이유
  readonly reconnectMcp: (name: string) => Promise<string | null>;
};

// 작업 계획 (목업 24-08): 단계에 붙은 탭이 대화를 새로 시작할 때 작업 맥락을 시스템 프롬프트에 붙임
// prepare: 덧붙일 맥락 (계획 밖이면 null). 대화 탭마다 PlanStepRecorder가 걸어 둠
export const usePlanStart = createChatScoped<{ readonly prepare: (() => string | null) | null }>(() => ({
  prepare: null,
}));

export const useChatCommands = createChatScoped<{ readonly commands: ChatCommands | null }>(() => ({
  commands: null,
}));
