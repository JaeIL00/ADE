import { describe, expect, it } from "vitest";
import { diffStat, lineDiff } from "./line-diff.mts";

describe("lineDiff", () => {
  it("한 줄 수정", () => {
    expect(lineDiff("a\nb\nc", "a\nB\nc")).toEqual([
      { type: "ctx", text: "a" },
      { type: "del", text: "b" },
      { type: "add", text: "B" },
      { type: "ctx", text: "c" },
    ]);
  });

  it("새 파일(빈 원본)은 전부 추가, 삭제는 전부 삭제", () => {
    expect(lineDiff("", "x\ny\n")).toEqual([
      { type: "add", text: "x" },
      { type: "add", text: "y" },
    ]);
    expect(lineDiff("x\n", "")).toEqual([{ type: "del", text: "x" }]);
  });

  it("중간 삽입·끝 삭제", () => {
    expect(lineDiff("1\n2\n3\n4", "1\n1.5\n2\n3")).toEqual([
      { type: "ctx", text: "1" },
      { type: "add", text: "1.5" },
      { type: "ctx", text: "2" },
      { type: "ctx", text: "3" },
      { type: "del", text: "4" },
    ]);
  });

  it("같은 텍스트는 모두 ctx, 통계", () => {
    const lines = lineDiff("a\nb", "a\nb");
    expect(diffStat(lines)).toEqual({ added: 0, removed: 0 });
    expect(diffStat(lineDiff("a", "b\nc"))).toEqual({ added: 2, removed: 1 });
  });

  it("아주 큰 입력은 전체 삭제 + 전체 추가", () => {
    const big = Array.from({ length: 600 }, (_, index) => `line ${index}`).join("\n");
    const lines = lineDiff(big, `${big}\nmore`);
    expect(diffStat(lines)).toEqual({ added: 601, removed: 600 });
  });

  // 재귀로 한 줄씩 내려가던 구현은 8,000줄 Write에서 스택이 넘쳤음 (감사 3번)
  it("수만 줄 새 파일도 스택 초과 없이 전부 추가", () => {
    const big = Array.from({ length: 50_000 }, (_, index) => `line ${index}`).join("\n");
    const started = performance.now();
    const lines = lineDiff("", big);
    expect(lines).toHaveLength(50_000);
    expect(lines.every((line) => line.type === "add")).toBe(true);
    expect(diffStat(lineDiff(big, ""))).toEqual({ added: 0, removed: 50_000 });
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it("표 상한 바로 아래 크기도 스택 초과 없이 계산", () => {
    const a = Array.from({ length: 499 }, (_, index) => `a${index}`).join("\n");
    const b = Array.from({ length: 499 }, (_, index) => `b${index}`).join("\n");
    expect(diffStat(lineDiff(a, b))).toEqual({ added: 499, removed: 499 });
  });

  // 결과에서 삭제·유지 줄만 모으면 원본, 추가·유지 줄만 모으면 새 본문
  it("결과로 원본과 새 본문을 그대로 되살릴 수 있음", () => {
    // 고정 시드 난수 (LCG): 실행마다 같은 입력
    const seed = { value: 7 };
    const next = (): number => (seed.value = (seed.value * 1_103_515_245 + 12_345) % 2_147_483_648);
    const randomText = (length: number): string => Array.from({ length }, () => `v${next() % 6}`).join("\n");
    Array.from({ length: 40 }, () => [randomText(next() % 40), randomText(next() % 40)] as const).forEach(
      ([before, after]) => {
        const lines = lineDiff(before, after);
        const pick = (drop: "add" | "del"): string =>
          lines
            .filter((line) => line.type !== drop)
            .map((line) => line.text)
            .join("\n");
        expect(pick("add")).toBe(before);
        expect(pick("del")).toBe(after);
      },
    );
  });
});
