import { describe, expect, it } from "vitest";
import type { GitLogEntry } from "./git.mts";
import {
  type GitMark,
  MAX_GIT_MARKS,
  addGitMark,
  commitMarkBy,
  gitMarkByLabel,
  gitMarkText,
  marksAfterTurn,
  newCommitsOf,
} from "./git-marks.mts";

const mark = (patch: Partial<GitMark> = {}): GitMark => ({
  kind: "commit",
  ref: "a1c9e02aaaaaaaaa",
  title: "[fix] 토큰 갱신",
  detail: "파일 3",
  by: "me",
  at: 100,
  afterTurn: 0,
  ...patch,
});

const entry = (hash: string): GitLogEntry => ({
  hash,
  shortHash: hash.slice(0, 7),
  subject: hash,
  author: "a",
  time: 0,
});

describe("addGitMark", () => {
  it("같은 커밋은 한 번만", () => {
    const once = addGitMark([], mark());
    expect(addGitMark(once, mark({ by: "claude", at: 200 }))).toBe(once);
  });

  it("시각 순으로 정렬", () => {
    const marks = addGitMark(addGitMark([], mark({ ref: "b", at: 300 })), mark({ ref: "c", at: 100 }));
    expect(marks.map((item) => item.ref)).toEqual(["c", "b"]);
  });

  it("푸시는 시각이 다르면 따로 남김", () => {
    const push = mark({ kind: "push", ref: "origin/x" });
    expect(addGitMark(addGitMark([], push), { ...push, at: 500 })).toHaveLength(2);
  });

  it("상한을 넘으면 오래된 것부터 버림", () => {
    const full = Array.from({ length: MAX_GIT_MARKS }, (_, index) => mark({ ref: `r${index}`, at: index }));
    const next = addGitMark(full, mark({ ref: "new", at: 10_000 }));
    expect(next).toHaveLength(MAX_GIT_MARKS);
    expect(next[0]?.ref).toBe("r1");
  });
});

describe("commitMarkBy", () => {
  it("앱 커밋 → 나, 응답 중 → Claude, 그 밖 → 터미널", () => {
    expect(commitMarkBy(true, true)).toBe("me");
    expect(commitMarkBy(false, true)).toBe("claude");
    expect(commitMarkBy(false, false)).toBe("terminal");
  });
});

describe("newCommitsOf", () => {
  const log = [entry("c3"), entry("c2"), entry("c1")];

  it("이전 HEAD 이후 커밋을 오래된 것부터", () => {
    expect(newCommitsOf("c1", log).map((item) => item.hash)).toEqual(["c2", "c3"]);
  });

  it("이전 HEAD를 모르거나 목록에 없으면 지금 HEAD 하나", () => {
    expect(newCommitsOf(null, log).map((item) => item.hash)).toEqual(["c3"]);
    expect(newCommitsOf("zz", log).map((item) => item.hash)).toEqual(["c3"]);
  });

  it("HEAD가 그대로면 없음", () => {
    expect(newCommitsOf("c3", log)).toEqual([]);
  });
});

describe("문구", () => {
  it("종류별 본문", () => {
    expect(gitMarkText(mark())).toBe("커밋 a1c9e02 · [fix] 토큰 갱신 · 파일 3");
    expect(gitMarkText(mark({ kind: "push", ref: "origin/claude/x", detail: "커밋 2" }))).toBe(
      "푸시 → origin/claude/x · 커밋 2",
    );
    expect(gitMarkText(mark({ kind: "pr-open", ref: "43", detail: "claude/x → main" }))).toBe(
      "PR #43 열림 · claude/x → main",
    );
    expect(gitMarkText(mark({ kind: "pr-merged", ref: "43", detail: null }))).toBe("PR #43 병합됨");
  });

  it("누가", () => {
    expect(gitMarkByLabel("me")).toBe("나 · Git 패널");
  });

  it("턴별 고르기", () => {
    expect(marksAfterTurn([mark({ afterTurn: 1 }), mark({ ref: "x", afterTurn: 2 })], 2)).toHaveLength(1);
  });
});
