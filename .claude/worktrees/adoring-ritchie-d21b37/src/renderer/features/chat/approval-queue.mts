import type { ChatApproval } from "../../stores/chat.mts";

// 도크 안 승인 하나의 역할: 결정 끝(한 줄) · 지금 결정할 카드 · 순서를 기다리는 한 줄
export type QueueRole = "decided" | "active" | "queued";

export type QueueItem = {
  readonly approval: ChatApproval;
  readonly role: QueueRole;
  // 여러 건일 때만 "1 / 2" (호출 순서, 결정한 건 포함)
  readonly position: string | null;
};

/**
 * 승인 대기열 (목업 06-06): 카드를 동시에 둘 펼치지 않고 호출 순서대로 하나씩
 * @param approvals - 이 턴의 승인 (호출 순서)
 */
export const approvalQueue = (approvals: readonly ChatApproval[]): readonly QueueItem[] => {
  const active = approvals.find((approval) => approval.status === "pending")?.requestId;
  return approvals.map((approval, index) => ({
    approval,
    role: approval.status !== "pending" ? "decided" : approval.requestId === active ? "active" : "queued",
    position: approvals.length > 1 ? `${index + 1} / ${approvals.length}` : null,
  }));
};

// 진행 상태 줄 (목업 06-06 "승인 대기 중 2건"): 한 건이면 숫자 없이
export const approvalWaitLabel = (pending: number): string | null =>
  pending === 0 ? null : pending === 1 ? "승인 대기" : `승인 대기 ${pending}건`;
