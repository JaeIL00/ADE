import { describe, expect, it } from "vitest";
import { createLineSplitter } from "./log-lines.mts";

describe("createLineSplitter", () => {
  it("조각으로 들어온 출력을 줄 단위로 나눔 (빈 줄은 버림)", () => {
    const lines: string[] = [];
    const split = createLineSplitter((line) => lines.push(line));
    split.push("첫 줄\n두 ");
    split.push("번째\n\n세");
    expect(lines).toEqual(["첫 줄", "두 번째"]);
    split.flush();
    expect(lines).toEqual(["첫 줄", "두 번째", "세"]);
  });

  it("CRLF도 줄바꿈으로 봄", () => {
    const lines: string[] = [];
    const split = createLineSplitter((line) => lines.push(line));
    split.push("a\r\nb\r\n");
    expect(lines).toEqual(["a", "b"]);
  });

  it("줄바꿈 없이 너무 긴 출력은 상한에서 잘라 내보냄 (메모리 보호)", () => {
    const lines: string[] = [];
    const split = createLineSplitter((line) => lines.push(line), 10);
    split.push("x".repeat(25));
    expect(lines).toEqual(["x".repeat(10), "x".repeat(10)]);
    split.flush();
    expect(lines.at(-1)).toBe("x".repeat(5));
  });
});
