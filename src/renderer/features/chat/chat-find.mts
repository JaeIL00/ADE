import type { ChatTurn } from "../../stores/chat.mts";

// 찾는 대상: 사용자 메시지 + Claude 본문 (생각·도구 출력은 빼고 — 화면에 펼쳐 보이지 않는 글)
const searchableText = (turn: Pick<ChatTurn, "userText" | "items" | "blocks">): string =>
  [
    turn.userText ?? "",
    ...turn.items.flatMap((item) => {
      const block = item.kind === "block" ? turn.blocks[item.id] : undefined;
      return item.kind === "message" ? [item.text] : block?.kind === "text" ? [block.text] : [];
    }),
  ].join("\n");

/**
 * 검색어가 든 턴 (대화에서 찾기)
 * @returns 턴 index 목록 (대소문자 무시, 빈 검색어면 빈 목록)
 */
export const findTurns = (
  turns: readonly Pick<ChatTurn, "userText" | "items" | "blocks">[],
  query: string,
): readonly number[] => {
  const needle = query.trim().toLocaleLowerCase();
  return needle === ""
    ? []
    : turns.flatMap((turn, index) => (searchableText(turn).toLocaleLowerCase().includes(needle) ? [index] : []));
};

/**
 * 다음·이전 결과 (끝에서 처음으로 돌아감)
 * @param step - 1 다음, -1 이전
 */
export const stepMatch = (current: number, count: number, step: 1 | -1): number =>
  count === 0 ? 0 : (current + step + count) % count;

/**
 * 글에서 검색어 위치 (대소문자 무시)
 * @returns 시작 offset 목록
 */
export const occurrences = (text: string, query: string): readonly number[] => {
  const needle = query.trim().toLocaleLowerCase();
  const haystack = text.toLocaleLowerCase();
  const step = (from: number): readonly number[] => {
    const at = needle === "" ? -1 : haystack.indexOf(needle, from);
    return at < 0 ? [] : [at, ...step(at + needle.length)];
  };
  return step(0);
};
