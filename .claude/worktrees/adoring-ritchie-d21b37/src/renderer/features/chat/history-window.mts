import type { PromptEntry } from "#shared/domain/replay.mts";

// 긴 대화 숨김 창 크기 (docs/perf/chat-history-results.md: 성능이 아니라 메모리 상한 목적)
// 넘으면 TRIM_TO까지 줄임 (매 턴마다 자르지 않게 여유)
export const MAX_LIVE_TURNS = 200;
export const TRIM_TO = 150;
// "이전 대화 불러오기" 한 번에 붙이는 턴 수
export const LOAD_STEP = 20;
// 프롬프트 목록에서 먼 과거로 이동할 때 불러오는 주변 턴 수
export const JUMP_SPAN = 40;

// 창을 줄일 조건: 바닥을 따라가는 중(읽는 중엔 내용이 사라지면 안 됨)이고 응답·과거 보기 중이 아닐 때
export const shouldTrim = (input: {
  readonly turnCount: number;
  readonly following: boolean;
  readonly running: boolean;
  readonly jumped: boolean;
}): boolean => input.following && !input.running && !input.jumped && input.turnCount > MAX_LIVE_TURNS;

// 가상 스크롤 행: 앞·뒤 숨긴 턴 경계 + 턴 (경계도 행이라 앞에 턴이 붙어도 보던 턴의 측정이 그대로)
export type ChatRow =
  | { readonly kind: "before"; readonly key: string; readonly count: number }
  | { readonly kind: "turn"; readonly key: string; readonly index: number }
  | { readonly kind: "after"; readonly key: string; readonly count: number };

/**
 * 턴 목록 → 가상 스크롤 행
 * @param before - 창 앞에 숨긴 턴 수 (0이면 경계 행 없음)
 * @param after - 과거 보기 중 창 뒤에 숨긴 턴 수 (최신 창이 따로 있으면 0이어도 경계 행)
 */
export const chatRows = (
  turns: readonly { readonly id: string }[],
  history: { readonly before: number; readonly after: number; readonly jumped: boolean } | null,
): readonly ChatRow[] => [
  ...(history && history.before > 0 ? [{ kind: "before" as const, key: "history-before", count: history.before }] : []),
  ...turns.map((turn, index) => ({ kind: "turn" as const, key: turn.id, index })),
  ...(history?.jumped ? [{ kind: "after" as const, key: "history-after", count: history.after }] : []),
];

// 고정 헤더 등 턴 index 계산에 쓰는 앞 경계 행 수
export const leadingRows = (rows: readonly ChatRow[]): number => (rows[0]?.kind === "before" ? 1 : 0);

// 긴 대화 탐색 동작 (Workspace가 대화 컨트롤러로 연결)
export type HistoryActions = {
  // 창 앞에 이전 턴을 붙임. 실패하면 false
  readonly loadOlder: () => Promise<boolean>;
  // 프롬프트 주변을 불러와 과거 보기
  readonly jumpTo: (uuid: string) => Promise<boolean>;
  readonly listPrompts: () => Promise<readonly PromptEntry[]>;
};

/**
 * 프롬프트 목록 필터 (대소문자 무시, 공백으로 나눈 단어 모두 포함)
 * @returns 처음 limit개와 나머지 수
 */
export const filterPrompts = (
  prompts: readonly PromptEntry[],
  query: string,
  limit: number,
): { readonly shown: readonly PromptEntry[]; readonly rest: number } => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matched = prompts.filter((prompt) => words.every((word) => prompt.text.toLowerCase().includes(word)));
  return { shown: matched.slice(0, limit), rest: Math.max(0, matched.length - limit) };
};

/**
 * 대화 끝이 바뀌었는지 알리는 신호 (목업 05-11 "새 응답"): 턴 수 · 마지막 턴의 항목 수 · 글 길이 · 끝난 도구 수 · 끝남
 * 가상 스크롤 높이와 달리 옛 턴을 다시 재도 바뀌지 않음
 */
export const latestSignalOf = (
  turns: readonly {
    readonly items: readonly unknown[];
    readonly blocks: Readonly<Record<string, { readonly text: string }>>;
    readonly tools: Readonly<Record<string, { readonly result: unknown }>>;
    readonly end: unknown;
  }[],
): string => {
  const last = turns.at(-1);
  const text = last ? Object.values(last.blocks).reduce((total, block) => total + block.text.length, 0) : 0;
  const done = last ? Object.values(last.tools).filter((tool) => tool.result !== null).length : 0;
  return last ? `${turns.length}:${last.items.length}:${text}:${done}:${last.end ? 1 : 0}` : "";
};
