import type { ChatTurn, QueuedMessage } from "../../stores/chat.mts";

// 본문의 @경로 (보낸 글에 붙은 파일 참조, 불러온 지난 대화는 첨부 대신 글에만 남음)
const mentionsOf = (text: string | null): readonly string[] =>
  (text ?? "").split(/\s+/).flatMap((word) => (word.startsWith("@") && word.length > 1 ? [word.slice(1)] : []));

// 보낸 메시지 하나가 Claude에게 건넨 프로젝트 파일 (폴더 참조는 뺌)
const filesOf = (text: string | null, attachments: QueuedMessage["attachments"]): readonly string[] =>
  [
    ...attachments.flatMap((attachment) => (attachment.kind === "project" ? [attachment.path] : [])),
    ...mentionsOf(text),
  ].filter((path) => !path.endsWith("/"));

/**
 * 이 대화에서 이미 보낸 프로젝트 파일 (보고 있는 파일을 다시 담지 않게)
 * 대화를 요약했으면 그 턴까지는 셈하지 않음 — 요약 뒤에는 파일 내용이 Claude 맥락에 없음
 * @param turns - 화면에 있는 턴 (되감기·새 대화면 함께 사라짐)
 * @param queued - 보냈지만 아직 턴이 시작되지 않은 메시지
 */
export const sentFilePaths = (turns: readonly ChatTurn[], queued: readonly QueuedMessage[]): ReadonlySet<string> => {
  const compacted = turns.findLastIndex((turn) => turn.items.some((item) => item.kind === "compact"));
  return new Set([
    ...turns
      .slice(compacted + 1)
      .flatMap((turn) => [
        ...filesOf(turn.userText, turn.userAttachments),
        ...turn.items.flatMap((item) => (item.kind === "message" ? filesOf(item.text, item.attachments) : [])),
      ]),
    ...queued.flatMap((message) => filesOf(message.text, message.attachments)),
  ]);
};
