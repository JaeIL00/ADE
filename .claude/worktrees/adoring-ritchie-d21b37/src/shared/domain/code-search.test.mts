import { describe, expect, it } from "vitest";
import { findLineMatches } from "./code-search.mts";

describe("findLineMatches", () => {
  it("검색어가 든 줄의 줄·열 번호와 미리보기를 돌려준다", () => {
    const result = findLineMatches("a\nload.tif\r\nnone\n  x.TIF", "tif", false, 10);
    expect(result.count).toBe(2);
    expect(result.lines).toEqual([
      { line: 2, column: 6, preview: "load.tif", start: 5, length: 3 },
      // 앞 공백은 미리보기에서 빼고 start를 맞춤
      { line: 4, column: 5, preview: "x.TIF", start: 2, length: 3 },
    ]);
  });

  it("대소문자 구분이면 정확히 같은 글자만", () => {
    expect(findLineMatches("TIF\ntif", "tif", true, 10).lines.map((line) => line.line)).toEqual([2]);
  });

  it("limit까지만 줄을 담고 count는 전체", () => {
    const result = findLineMatches("x\nx\nx", "x", false, 2);
    expect(result).toMatchObject({ count: 3 });
    expect(result.lines).toHaveLength(2);
  });

  it("긴 줄은 일치 위치 주변으로 잘라도 강조 위치가 맞다", () => {
    const line = `${"a".repeat(500)}needle${"b".repeat(500)}`;
    const [match] = findLineMatches(line, "needle", false, 1).lines;
    expect(match?.preview.startsWith("…")).toBe(true);
    expect(match?.preview.length).toBeLessThanOrEqual(201);
    expect(match?.preview.slice(match.start, match.start + match.length)).toBe("needle");
  });

  it("빈 검색어는 결과 없음", () => {
    expect(findLineMatches("abc", "", false, 10)).toEqual({ count: 0, lines: [] });
  });
});
