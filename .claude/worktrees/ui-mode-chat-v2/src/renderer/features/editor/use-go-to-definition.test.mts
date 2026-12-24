import { describe, expect, it } from "vitest";
import { lineColumnOf } from "./use-go-to-definition.mts";

describe("lineColumnOf", () => {
  it("선택 범위는 시작, 위치는 그대로, 없으면 첫 줄", () => {
    expect(lineColumnOf({ startLineNumber: 3, startColumn: 14, endLineNumber: 3, endColumn: 19 })).toEqual({
      line: 3,
      column: 14,
    });
    expect(lineColumnOf({ lineNumber: 7, column: 2 })).toEqual({ line: 7, column: 2 });
    expect(lineColumnOf(undefined)).toEqual({ line: 1, column: 1 });
  });
});
