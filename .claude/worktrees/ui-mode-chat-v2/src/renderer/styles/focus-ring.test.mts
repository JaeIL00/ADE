import { describe, expect, it } from "vitest";

// Tailwind v4: outline-none이 --tw-outline-style을 none으로 두어 focus-visible:outline-2만으로는 링이 그려지지 않음
// 같은 클래스 묶음에 둘이 있으면 focus-visible:outline-solid가 함께 있어야 함 (WCAG 2.4.7)
const SOURCES = import.meta.glob<string>("../**/*.tsx", { query: "?raw", import: "default", eager: true });

const classBlocks = (source: string): readonly string[] =>
  [...source.matchAll(/className=\{?\s*(?:cn\(([^)]*?)\)|"([^"]*)")/gs)].map((match) => match[1] ?? match[2] ?? "");

describe("포커스 링", () => {
  it("outline-none과 focus-visible:outline-N을 함께 쓰면 outline-solid도 있음", () => {
    const broken = Object.entries(SOURCES).flatMap(([file, source]) =>
      classBlocks(source)
        .filter(
          (block) =>
            block.includes("outline-none") &&
            /focus-visible:outline-[12]\b/.test(block) &&
            !block.includes("focus-visible:outline-solid"),
        )
        .map(() => file),
    );
    expect(Object.keys(SOURCES).length).toBeGreaterThan(50);
    expect(broken).toEqual([]);
  });
});
