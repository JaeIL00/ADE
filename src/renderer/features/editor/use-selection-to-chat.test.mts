import { describe, expect, it } from "vitest";
import { isFloatSelection } from "./use-selection-to-chat.mts";

describe("isFloatSelection (목업 04-09 1줄 이상)", () => {
  const line = "  const total = a + b;";
  it("여러 줄이거나 한 줄 전체면 띄움", () => {
    expect(isFloatSelection({ startLine: 3, endLine: 5, text: "a\nb\nc" }, line)).toBe(true);
    expect(isFloatSelection({ startLine: 3, endLine: 3, text: "const total = a + b;" }, line)).toBe(true);
  });

  it("낱말·공백만이면 띄우지 않음 (두 번 클릭할 때마다 뜨는 소음)", () => {
    expect(isFloatSelection({ startLine: 3, endLine: 3, text: "total" }, line)).toBe(false);
    expect(isFloatSelection({ startLine: 3, endLine: 4, text: "  \n" }, line)).toBe(false);
  });
});
