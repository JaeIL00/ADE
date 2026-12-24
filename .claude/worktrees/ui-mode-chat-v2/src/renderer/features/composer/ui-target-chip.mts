import { type Attachment, type SentAttachment, uiTargetsOf } from "#shared/domain/attachment.mts";

/**
 * UI 대상 칩 번호 (요청 글 "## 대상 N"과 같은 번호, 지우면 다시 매김)
 * @returns 1부터, UI 대상이 아니면 null
 */
export const uiTargetNumberOf = (attachments: readonly (Attachment | SentAttachment)[], id: string): number | null => {
  const index = uiTargetsOf(attachments).findIndex((attachment) => attachment.id === id);
  return index < 0 ? null : index + 1;
};
