import { MAX_NUMBERED_WORKSPACES } from "./workspace.mts";

// 작업 공간 사이 이동 순서 (설계 4.3·10장): 최근 사용순 · ⌃Tab 직전 · ⌃1~9 · ⌥⌘↑↓ · ⌥⌘A 다음 주의

// 최근 기록 상한
const MAX_HISTORY = 50;

/**
 * 들어간 기록 (가장 최근이 앞)
 */
export const recordEnter = (history: readonly string[], id: string): readonly string[] =>
  [id, ...history.filter((item) => item !== id)].slice(0, MAX_HISTORY);

/**
 * 최근 사용순 목록: 기록에 있는 것 먼저, 나머지는 레일 순서
 * @param rail - 레일 순서의 id
 */
export const mruOrderOf = (history: readonly string[], rail: readonly string[]): readonly string[] => [
  ...history.filter((id) => rail.includes(id)),
  ...rail.filter((id) => !history.includes(id)),
];

/**
 * ⌃Tab 한 번 = 직전 작업 공간
 * @returns 없으면 null
 */
export const previousOf = (history: readonly string[], rail: readonly string[], current: string): string | null =>
  mruOrderOf(history, rail).find((id) => id !== current) ?? null;

/**
 * ⌃n: 레일 n번째
 */
export const nthOf = (rail: readonly string[], n: number): string | null =>
  n >= 1 && n <= MAX_NUMBERED_WORKSPACES ? (rail[n - 1] ?? null) : null;

/**
 * ⌥⌘↓ / ⌥⌘↑: 레일 순서로 다음·이전 (끝에서 처음으로 돌아감)
 */
export const stepOf = (rail: readonly string[], current: string, direction: 1 | -1): string | null => {
  const index = rail.indexOf(current);
  return rail.length === 0 ? null : (rail[(Math.max(index, 0) + direction + rail.length) % rail.length] ?? null);
};

export type AttentionCandidate = {
  readonly id: string;
  readonly kind: "approval" | "question" | "error" | "unseen" | "other";
  // 기다리기 시작한 시각 (모르면 null → 뒤로)
  readonly since: number | null;
};

const ATTENTION_RANK: Readonly<Record<AttentionCandidate["kind"], number>> = {
  approval: 0,
  question: 1,
  error: 2,
  unseen: 3,
  other: 9,
};

/**
 * ⌥⌘A 다음 주의: 승인 → 질문 → 오류 → 새 결과, 같은 종류면 가장 오래 기다린 것 (지금 작업 공간 포함)
 * @returns 갈 곳이 없으면 null
 */
export const nextAttentionOf = (candidates: readonly AttentionCandidate[]): string | null =>
  candidates
    .filter((candidate) => candidate.kind !== "other")
    .toSorted(
      (a, b) =>
        ATTENTION_RANK[a.kind] - ATTENTION_RANK[b.kind] ||
        (a.since ?? Number.MAX_SAFE_INTEGER) - (b.since ?? Number.MAX_SAFE_INTEGER),
    )[0]?.id ?? null;
