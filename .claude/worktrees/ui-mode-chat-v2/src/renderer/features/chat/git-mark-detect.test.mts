import { describe, expect, it } from "vitest";
import { type BranchSnapshot, detectPr, detectPush, pushMarkBy } from "./git-mark-detect.mts";

const branch = (patch: Partial<BranchSnapshot> = {}): BranchSnapshot => ({
  head: "claude/x",
  upstream: "origin/claude/x",
  ahead: 2,
  detached: false,
  ...patch,
});

describe("detectPush", () => {
  it("안 올린 커밋이 0이 되면 푸시", () => {
    expect(detectPush(branch(), branch({ ahead: 0 }))).toEqual({ target: "origin/claude/x", commits: 2 });
  });

  it("upstream이 새로 생기면 게시", () => {
    expect(detectPush(branch({ upstream: undefined }), branch({ ahead: 0 }))).toEqual({
      target: "origin/claude/x",
      commits: 0,
    });
  });

  it("브랜치 전환·처음 관찰·변화 없음은 푸시가 아님", () => {
    expect(detectPush(null, branch({ ahead: 0 }))).toBeNull();
    expect(detectPush(branch({ head: "main" }), branch({ ahead: 0 }))).toBeNull();
    expect(detectPush(branch(), branch())).toBeNull();
    expect(detectPush(branch({ ahead: 0 }), branch({ ahead: 0 }))).toBeNull();
  });
});

describe("pushMarkBy", () => {
  it("앱 푸시 직후 → 나, 응답 중 → Claude, 그 밖 → 터미널", () => {
    expect(pushMarkBy(1000, 5000, true)).toBe("me");
    expect(pushMarkBy(1000, 100_000, true)).toBe("claude");
    expect(pushMarkBy(null, 5000, false)).toBe("terminal");
  });
});

describe("detectPr", () => {
  const open = { number: 43, state: "open" as const };

  it("처음 본 PR은 기준으로만", () => {
    expect(detectPr(null, { head: "x", pr: open })).toBeNull();
  });

  it("PR이 없다가 생기면 열림", () => {
    expect(detectPr({ head: "x", pr: null }, { head: "x", pr: open })).toEqual({ kind: "pr-open", number: 43 });
  });

  it("열림 → 병합됨", () => {
    expect(detectPr({ head: "x", pr: open }, { head: "x", pr: { ...open, state: "merged" } })).toEqual({
      kind: "pr-merged",
      number: 43,
    });
  });

  it("브랜치가 바뀌면 기준만 바꿈", () => {
    expect(detectPr({ head: "y", pr: null }, { head: "x", pr: open })).toBeNull();
  });
});
