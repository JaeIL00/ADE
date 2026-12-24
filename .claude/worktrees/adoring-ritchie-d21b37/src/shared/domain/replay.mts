import type { AgentEvent } from "./agent.mts";

// 지난 대화 재구성 결과 (M3-03): 사용자 프롬프트 + 그 턴의 이벤트
// uuid: JSONL 사용자 메시지 uuid (라이브 턴의 userMessageId와 같은 값, 긴 대화 숨김의 턴 연결 키)
export type ReplayItem =
  | { readonly kind: "prompt"; readonly text: string; readonly uuid?: string }
  | { readonly kind: "event"; readonly event: AgentEvent };

// 재생 범위 (긴 대화 숨김): 마지막 N턴 · 기준 턴 앞 N턴 · 기준 턴 주변 N턴
export type ReplayRange =
  | { readonly last: number }
  | { readonly before: string; readonly limit: number }
  | { readonly around: string; readonly limit: number };

// 범위 재생 결과: 범위 밖에 남은 턴 수
export type ReplayPage = {
  readonly items: readonly ReplayItem[];
  readonly before: number;
  readonly after: number;
  readonly total: number;
  // 세션 첫 프롬프트 (창 밖이어도 브랜치 이름 제안에 씀)
  readonly firstPrompt: string | null;
};

// 프롬프트 목록 항목 (긴 대화 탐색)
export type PromptEntry = { readonly uuid: string; readonly text: string; readonly turn: number };
