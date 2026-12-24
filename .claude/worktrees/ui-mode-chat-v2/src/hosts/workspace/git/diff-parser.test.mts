import { describe, expect, it } from "vitest";
import { parseUnifiedDiff } from "./diff-parser.mts";

const HEAD = "diff --git a/a.ts b/a.ts\nindex 1..2 100644\n--- a/a.ts\n+++ b/a.ts\n";

describe("parseUnifiedDiff", () => {
  it.each([
    {
      name: "추가만",
      diff: `${HEAD}@@ -2,0 +3,2 @@\n+x\n+y\n`,
      hunks: [
        {
          oldStart: 2,
          oldLines: 0,
          newStart: 3,
          newLines: 2,
          lines: [
            { type: "add", text: "x" },
            { type: "add", text: "y" },
          ],
        },
      ],
    },
    {
      name: "삭제만",
      diff: `${HEAD}@@ -4 +3,0 @@\n-gone\n`,
      hunks: [{ oldStart: 4, oldLines: 1, newStart: 3, newLines: 0, lines: [{ type: "del", text: "gone" }] }],
    },
    {
      name: "수정 (줄 수 생략 = 1)",
      diff: `${HEAD}@@ -1 +1 @@\n-old\n+new\n`,
      hunks: [
        {
          oldStart: 1,
          oldLines: 1,
          newStart: 1,
          newLines: 1,
          lines: [
            { type: "del", text: "old" },
            { type: "add", text: "new" },
          ],
        },
      ],
    },
    {
      name: "파일 끝 개행 없음 표시는 무시",
      diff: `${HEAD}@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+a\n`,
      hunks: [
        {
          oldStart: 1,
          oldLines: 1,
          newStart: 1,
          newLines: 1,
          lines: [
            { type: "del", text: "a" },
            { type: "add", text: "a" },
          ],
        },
      ],
    },
    { name: "바이너리", diff: "diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n", hunks: [] },
    { name: "빈 diff", diff: "", hunks: [] },
  ])("$name", ({ diff, hunks }) => {
    expect(parseUnifiedDiff(diff)).toEqual(hunks);
  });

  it("여러 hunk와 문맥 줄, 헤더처럼 보이는 삭제 줄", () => {
    const hunks = parseUnifiedDiff(`${HEAD}@@ -1,2 +1,2 @@\n ctx\n--- dash\n+plus\n@@ -10,0 +11 @@ fn()\n+z\n`);
    expect(hunks.map((hunk) => hunk.newStart)).toEqual([1, 11]);
    expect(hunks[0]?.lines).toEqual([
      { type: "ctx", text: "ctx" },
      { type: "del", text: "-- dash" },
      { type: "add", text: "plus" },
    ]);
  });
});

// -U0 diff는 파일 전체가 다시 쓰이면 hunk 하나에 모든 줄: 줄 수에 선형이어야 함 (감사 5번)
describe("parseUnifiedDiff 큰 hunk", () => {
  it("4만 줄짜리 hunk 하나와 뒤따르는 hunk를 빠르게", () => {
    const half = 20_000;
    const lines = Array.from({ length: half * 2 }, (_, index) => `${index < half ? "-" : "+"}line ${index}`);
    const text = [`@@ -1,${half} +1,${half} @@`, ...lines, "@@ -50000 +50000 @@", "-a", "+b"].join("\n");
    const started = performance.now();
    const hunks = parseUnifiedDiff(text);
    expect(performance.now() - started).toBeLessThan(500);
    expect(hunks).toHaveLength(2);
    expect(hunks[0]?.lines).toHaveLength(half * 2);
    expect(hunks[0]?.lines[0]).toEqual({ type: "del", text: "line 0" });
    expect(hunks[1]).toMatchObject({ oldStart: 50_000, oldLines: 1, lines: [{ type: "del" }, { type: "add" }] });
  });
});
