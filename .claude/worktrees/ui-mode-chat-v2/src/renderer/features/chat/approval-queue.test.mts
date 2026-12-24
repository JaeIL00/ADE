import { describe, expect, it } from "vitest";
import type { RequestId } from "#shared/domain/brand.mts";
import { toToolCall } from "#shared/domain/tool.mts";
import type { ChatApproval } from "../../stores/chat.mts";
import { approvalQueue, approvalWaitLabel } from "./approval-queue.mts";

const approval = (id: string, status: ChatApproval["status"] = "pending"): ChatApproval => ({
  requestId: id as RequestId,
  toolUseId: null,
  tool: toToolCall("Bash", { command: "npm test" }),
  risk: "R2",
  title: null,
  displayName: null,
  reason: null,
  protectedBranch: null,
  overwrite: false,
  defaultToNo: false,
  always: [],
  status,
  denyReason: null,
});

describe("approvalQueue (목업 06-06)", () => {
  it("첫 대기만 활성, 뒤는 순서 대기, 번호는 호출 순서(결정한 건 포함)", () => {
    expect(approvalQueue([approval("a"), approval("b")]).map((item) => [item.role, item.position])).toEqual([
      ["active", "1 / 2"],
      ["queued", "2 / 2"],
    ]);
    expect(approvalQueue([approval("a", "allowed"), approval("b")]).map((item) => [item.role, item.position])).toEqual([
      ["decided", "1 / 2"],
      ["active", "2 / 2"],
    ]);
  });

  it("한 건이면 번호 없음", () => {
    expect(approvalQueue([approval("a")])[0]?.position).toBeNull();
  });

  it("진행 상태 줄: 한 건은 숫자 없이, 여러 건은 N건", () => {
    expect([0, 1, 2].map(approvalWaitLabel)).toEqual([null, "승인 대기", "승인 대기 2건"]);
  });
});
