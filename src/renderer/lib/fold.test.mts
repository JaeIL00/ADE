import { describe, expect, it } from "vitest";
import { hiddenCount } from "./fold.mts";

describe("hiddenCount", () => {
  it("숨길 양이 최소치 미만이면 접지 않음", () => {
    expect(hiddenCount(30, 24, 8)).toBe(0);
    expect(hiddenCount(8, 6, 3)).toBe(0);
  });

  it("최소치 이상이면 limit 뒤를 숨김", () => {
    expect(hiddenCount(32, 24, 8)).toBe(8);
    expect(hiddenCount(50, 6, 3)).toBe(44);
  });

  it("limit 이하면 0", () => {
    expect(hiddenCount(5, 24, 8)).toBe(0);
  });
});
