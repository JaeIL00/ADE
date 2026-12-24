import { describe, expect, it } from "vitest";
import { chatWorkOf, pendingWorkOf } from "./ProjectSwitcher.tsx";

describe("pendingWorkOf", () => {
  it("잃을 수 있는 작업이 없으면 null", () => {
    expect(pendingWorkOf(false, 0, 0)).toBeNull();
  });

  it("응답 중·승인 대기·대기 메시지·저장 안 한 파일을 모아 안내, 결과는 실제로 잃는 것만", () => {
    expect(pendingWorkOf(true, 2, 1, 1)).toBe(
      "Claude가 응답 중입니다, 승인을 기다리는 요청 2개, 보내기를 기다리는 메시지 1개, 저장하지 않은 파일 1개. 전환하면 응답이 중단되고, 승인 요청이 취소되고, 대기 메시지가 사라지고, 저장하지 않은 변경이 사라집니다.",
    );
    // 저장 안 한 파일만: 응답이 중단된다고 쓰지 않음
    expect(pendingWorkOf(false, 0, 1)).toBe("저장하지 않은 파일 1개. 전환하면 저장하지 않은 변경이 사라집니다.");
    expect(pendingWorkOf(true, 0, 0)).toBe("Claude가 응답 중입니다. 전환하면 응답이 중단됩니다.");
  });
});

describe("chatWorkOf", () => {
  it("보이지 않는 탭이 응답 중이어도 진행 중으로 셈 (탭 여러 개 합산)", () => {
    const idle = { running: false, approvals: [], queued: [] };
    const busy = {
      running: true,
      approvals: [{ status: "pending" }, { status: "allowed" }],
      queued: [{ text: "a", attachments: [] }],
    } as never;
    expect(chatWorkOf([idle, busy])).toEqual({ running: true, approvals: 1, queued: 1 });
    expect(chatWorkOf([idle, idle])).toEqual({ running: false, approvals: 0, queued: 0 });
  });
});
