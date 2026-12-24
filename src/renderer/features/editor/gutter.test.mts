import { describe, expect, it } from "vitest";
import type { Hunk } from "#shared/domain/git.mts";
import { GUTTER_CLASS, gutterMarks, hunkAtLine, peekAfterLine, removedLines } from "./gutter.mts";

const hunk = (
  oldStart: number,
  oldLines: number,
  newStart: number,
  newLines: number,
  lines: Hunk["lines"] = [],
): Hunk => ({
  oldStart,
  oldLines,
  newStart,
  newLines,
  lines,
});

describe("gutterMarks", () => {
  it.each([
    { name: "추가", input: hunk(2, 0, 3, 2), mark: { kind: "added", startLine: 3, endLine: 4 } },
    { name: "수정", input: hunk(5, 1, 5, 3), mark: { kind: "modified", startLine: 5, endLine: 7 } },
    { name: "삭제", input: hunk(4, 2, 3, 0), mark: { kind: "deleted", startLine: 3, endLine: 3 } },
    { name: "맨 앞 삭제", input: hunk(1, 1, 0, 0), mark: { kind: "deleted", startLine: 1, endLine: 1 } },
  ])("$name", ({ input, mark }) => {
    expect(gutterMarks([input])).toMatchObject([mark]);
  });

  it("맨 앞 삭제만 위 경계 표시", () => {
    expect(gutterMarks([hunk(1, 1, 0, 0)])[0]?.className).toBe(GUTTER_CLASS.deletedTop);
    expect(gutterMarks([hunk(4, 2, 3, 0)])[0]?.className).toBe(GUTTER_CLASS.deleted);
  });
});

describe("hunkAtLine · peekAfterLine · removedLines", () => {
  const modified = hunk(5, 1, 5, 2, [
    { type: "del", text: "old" },
    { type: "add", text: "new1" },
    { type: "add", text: "new2" },
  ]);
  const hunks = [hunk(1, 0, 1, 1), modified];

  it("줄에 걸친 hunk, 없으면 null", () => {
    expect(hunkAtLine(hunks, 6)).toBe(modified);
    expect(hunkAtLine(hunks, 3)).toBeNull();
  });

  it("펼침 위치와 이전 내용", () => {
    expect(peekAfterLine(modified)).toBe(6);
    expect(peekAfterLine(hunk(1, 1, 0, 0))).toBe(0);
    expect(removedLines(modified)).toEqual(["old"]);
  });
});
