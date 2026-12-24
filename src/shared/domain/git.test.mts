import { describe, expect, it } from "vitest";
import { MAX_RECENT_COMMITS, hasMoreCommits, nextCommitCount } from "./git.mts";

describe("최근 커밋 더 보기 (목업 08-16)", () => {
  it("10개씩 늘리고 상한에서 멈춤", () => {
    expect(nextCommitCount(10)).toBe(20);
    expect(nextCommitCount(95)).toBe(MAX_RECENT_COMMITS);
  });

  it("요청한 만큼 다 왔고 상한 전일 때만 더 볼 수 있음", () => {
    expect(hasMoreCommits(10, 10)).toBe(true);
    expect(hasMoreCommits(7, 10)).toBe(false);
    expect(hasMoreCommits(MAX_RECENT_COMMITS, MAX_RECENT_COMMITS)).toBe(false);
  });
});
