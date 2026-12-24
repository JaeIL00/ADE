import { describe, expect, it } from "vitest";
import { restoredText } from "./composer-focus.mts";

describe("되감은 메시지 입력창 복원 (목업 14-07)", () => {
  it("입력창이 비어 있을 때만 넣고, 쓰던 글은 덮지 않음", () => {
    expect(restoredText("", "다시 보낼 글")).toBe("다시 보낼 글");
    expect(restoredText("  \n", "다시 보낼 글")).toBe("다시 보낼 글");
    expect(restoredText("쓰던 글", "다시 보낼 글")).toBeNull();
    expect(restoredText("", null)).toBeNull();
  });
});
