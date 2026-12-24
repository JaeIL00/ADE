import { describe, expect, it } from "vitest";

// 입력란의 Enter 처리는 한글 조합을 끝내는 Enter를 제외해야 함 (macOS Chromium은 조합 Enter와 일반 Enter를 둘 다 보냄)
const SOURCES = import.meta.glob<string>("../**/*.tsx", { query: "?raw", import: "default", eager: true });

// Enter를 판정하는 문장 (같은 줄 또는 이어지는 줄까지)
const enterStatements = (source: string): readonly string[] =>
  [...source.matchAll(/[^\n;]*(?:key === "Enter"|isChord\(event, "Enter"\))[^;]*/g)].map((match) => match[0]);

describe("한글 조합 Enter", () => {
  it("tsx의 Enter 판정은 모두 isComposing을 함께 봄", () => {
    const missing = Object.entries(SOURCES).flatMap(([file, source]) =>
      enterStatements(source)
        .filter((statement) => !statement.includes("isComposing"))
        .map((statement) => `${file}: ${statement.trim()}`),
    );
    expect(Object.values(SOURCES).flatMap(enterStatements).length).toBeGreaterThan(5);
    expect(missing).toEqual([]);
  });
});
