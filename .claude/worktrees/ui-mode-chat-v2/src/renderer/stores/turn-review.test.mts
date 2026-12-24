import { describe, expect, it, vi } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { endTurnReview, startTurnReview, stepTurnReview, steppedIndex, useTurnReview } from "./turn-review.mts";

const paths = ["a.ts", "b.ts", "c.ts"] as ProjectPath[];

describe("턴 변경 차례 검토 (목업 14-04)", () => {
  it("다음·이전은 끝에서 멈춤", () => {
    expect(steppedIndex(0, 1, 3)).toBe(1);
    expect(steppedIndex(2, 1, 3)).toBeNull();
    expect(steppedIndex(0, -1, 3)).toBeNull();
  });

  it("고른 파일부터 열고, 다음·이전으로 옮기며 열고, 끝에서는 그대로", () => {
    const open = vi.fn();
    startTurnReview({ turnId: "t1", paths, index: 1, open });
    expect(open).toHaveBeenLastCalledWith("b.ts");
    expect(stepTurnReview(1)).toBe("c.ts");
    expect(open).toHaveBeenLastCalledWith("c.ts");
    expect(stepTurnReview(1)).toBeNull();
    expect(useTurnReview.getState().review?.index).toBe(2);
    expect(stepTurnReview(-1)).toBe("b.ts");
    endTurnReview();
    expect(useTurnReview.getState().review).toBeNull();
    expect(stepTurnReview(1)).toBeNull();
  });
});
