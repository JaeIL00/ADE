import { describe, expect, it } from "vitest";
import { recordCrash } from "./crash-policy.mts";

describe("recordCrash", () => {
  it("창 안의 기록만 남기고 이번 시각을 더함", () => {
    expect(recordCrash([1_000, 5_000], 12_000, 10_000)).toEqual([5_000, 12_000]);
  });

  it("상한 이하이면 복구, 넘으면 포기", () => {
    const three = recordCrash(recordCrash(recordCrash([], 0, 10_000), 1, 10_000), 2, 10_000);
    expect(three.length <= 3).toBe(true);
    expect(recordCrash(three, 3, 10_000).length <= 3).toBe(false);
  });
});
