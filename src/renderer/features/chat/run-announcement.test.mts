import { describe, expect, it } from "vitest";
import { runAnnouncementOf } from "./run-announcement.mts";

describe("runAnnouncementOf", () => {
  it("실행 중이면 비움 (같은 문구가 이어져도 다음 끝을 다시 읽도록)", () => {
    expect(runAnnouncementOf(true, "completed")).toBe("");
  });

  it("끝난 방식별 문구, 오류는 alert가 읽으므로 비움", () => {
    expect(runAnnouncementOf(false, "completed")).toBe("Claude 응답 완료");
    expect(runAnnouncementOf(false, "interrupted")).toBe("중단됨");
    expect(runAnnouncementOf(false, "error")).toBe("");
    expect(runAnnouncementOf(false, null)).toBe("");
  });
});
