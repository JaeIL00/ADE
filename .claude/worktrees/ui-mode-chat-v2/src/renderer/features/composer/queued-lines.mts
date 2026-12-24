import { parsePrRequest } from "#shared/domain/pr-request.mts";
import type { QueuedMessage } from "../../stores/chat.mts";

// 입력창 위에 보일 대기 메시지 수 (넘으면 "+N개 더")
export const QUEUED_VISIBLE = 3;

// 대기 메시지 한 줄: 줄바꿈은 공백으로, 글이 없으면 첨부 수
// Git 패널의 PR 요청은 긴 구조화 글 대신 무엇을 요청했는지 (목업 16-11 "PR 만들기 · head → base")
export const queuedLine = (message: QueuedMessage): string => {
  const request = parsePrRequest(message.text);
  const text = message.text.replace(/\s+/g, " ").trim();
  return request
    ? `${request.mode.kind === "edit" ? `PR #${request.mode.number} 수정` : "PR 만들기"} 요청 · ${request.head} → ${request.base}`
    : text || `첨부 ${message.attachments.length}개`;
};

/**
 * 대기 메시지 표시 내용 (보낸 순서 = 보낼 순서)
 * @returns 머리말, 보일 줄, 숨긴 수
 */
export const queuedSummary = (
  queued: readonly QueuedMessage[],
  // 응답 중이 아니면 순서를 기다리는 게 아니라 세션이 시작되길 기다림
  preparing = false,
): { readonly label: string; readonly lines: readonly string[]; readonly hidden: number } => ({
  label: preparing ? "세션 준비 중" : queued.length > 1 ? `대기 중 ${queued.length}개` : "대기 중",
  lines: queued.slice(0, QUEUED_VISIBLE).map(queuedLine),
  hidden: Math.max(0, queued.length - QUEUED_VISIBLE),
});
