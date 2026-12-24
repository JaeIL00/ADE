import { describe, expect, it } from "vitest";
import { focusOf } from "./use-cursor-line.mts";

const range = (startLineNumber: number, startColumn: number, endLineNumber: number, endColumn: number) => ({
  startLineNumber,
  startColumn,
  endLineNumber,
  endColumn,
});

describe("focusOf (보고 있는 파일의 줄)", () => {
  it("커서만 있으면 줄 없음 (파일만 담김)", () => {
    expect(focusOf(range(1, 1, 1, 1))).toBeNull();
    expect(focusOf(range(42, 5, 42, 5))).toBeNull();
  });
  it("한 줄 안의 선택은 그 줄", () => expect(focusOf(range(42, 5, 42, 9))).toEqual({ startLine: 42, endLine: 42 }));
  it("줄 단위 선택은 다음 줄 첫 칸을 빼고 셈", () =>
    expect(focusOf(range(10, 1, 21, 1))).toEqual({ startLine: 10, endLine: 20 }));
});
