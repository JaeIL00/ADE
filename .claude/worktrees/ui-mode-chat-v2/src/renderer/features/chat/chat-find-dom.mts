import { occurrences } from "./chat-find.mts";

// 찾는 글이 있는 요소: 사용자 말풍선·Claude 본문 (도구 카드·diff는 대상 아님)
const SEARCHED = "[data-component=MessageRow] p, [data-component=Markdown]";

// 요소 안의 글 노드 (DOM 순서)
const textNodes = (node: Node): readonly Text[] =>
  node.nodeType === Node.TEXT_NODE ? [node as Text] : [...node.childNodes].flatMap(textNodes);

// 글 노드 안의 검색어 범위 (노드 경계를 넘는 일치는 강조하지 않음 — 굵게 등으로 나뉜 경우)
const rangesIn = (root: Element, query: string): readonly Range[] =>
  [...root.querySelectorAll(SEARCHED)].flatMap(textNodes).flatMap((text) =>
    occurrences(text.data, query).map((start) => {
      const range = document.createRange();
      range.setStart(text, start);
      range.setEnd(text, start + query.trim().length);
      return range;
    }),
  );

/**
 * 대화에서 찾기 강조 (CSS Custom Highlight, DOM을 바꾸지 않음): 그려진 행의 모든 결과 + 지금 턴의 결과
 * @param current - 지금 턴의 행 요소 (없으면 null)
 */
export const paintFindHighlights = (scroll: Element | null, current: Element | null, query: string): void => {
  const registry = typeof CSS !== "undefined" ? CSS.highlights : undefined;
  const all = scroll && query.trim() !== "" ? rangesIn(scroll, query) : [];
  const now = current && query.trim() !== "" ? rangesIn(current, query) : [];
  registry?.set("chat-find", new Highlight(...all));
  registry?.set("chat-find-current", new Highlight(...now));
};

// 찾기를 닫으면 강조 지움
export const clearFindHighlights = (): void => {
  const registry = typeof CSS !== "undefined" ? CSS.highlights : undefined;
  registry?.delete("chat-find");
  registry?.delete("chat-find-current");
};
