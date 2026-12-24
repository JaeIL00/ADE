import { describe, expect, it } from "vitest";
import { resultCountText } from "./ResultCount.tsx";

describe("resultCountText", () => {
  it("결과 수, 검색어가 있는데 없으면 '결과 없음', 입력 전엔 비움", () => {
    expect(resultCountText(12, "re")).toBe("결과 12개");
    expect(resultCountText(0, "zzz")).toBe("결과 없음");
    expect(resultCountText(0, "")).toBe("");
  });
});
