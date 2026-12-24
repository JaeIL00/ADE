import type { ChatTurn } from "../../stores/chat.mts";

/**
 * 턴의 응답 본문 (마크다운): 도착한 순서대로 텍스트 블록만, 생각·도구는 빼고 빈 줄로 이음
 * @returns 본문이 없으면 빈 문자열
 */
export const turnText = (turn: Pick<ChatTurn, "items" | "blocks">): string =>
  turn.items
    .flatMap((item) => {
      const block = item.kind === "block" ? turn.blocks[item.id] : undefined;
      return block?.kind === "text" && block.text.trim() !== "" ? [block.text.trim()] : [];
    })
    .join("\n\n");
