import { describe, expect, it } from "vitest";

// 상태색 안내 상자(rounded-lg + bg-{danger|warning|info|success}-subtle)의 안쪽 여백 하한 (MO)
// 보호 브랜치 경고(가로 4·세로 2px)·모델 전환 안내(세로 2px)처럼 글자가 가장자리에 붙던 상자가 다시 생기지 않게
const SOURCES = import.meta.glob<string>("../**/*.tsx", { query: "?raw", import: "default", eager: true });

const classBlocks = (source: string): readonly string[] =>
  [...source.matchAll(/className=\{?\s*(?:cn\(([^)]*?)\)|"([^"]*)")/gs)].map((match) => match[1] ?? match[2] ?? "");

// 가로 8px 이상(px-4 이상 또는 안쪽 여백 토큰), 세로 4px 이상(py-2 이상 또는 p-토큰)
const wideEnough = (block: string): boolean => /\b(px-(4|5|6|7|8|inset-[a-z]+)|p-inset-[a-z]+)\b/.test(block);
const tallEnough = (block: string): boolean => /\b(py-(2|3|4|5|6)|p-inset-[a-z]+)\b/.test(block);

describe("안내 상자 여백", () => {
  it("상태색 둥근 안내 상자는 가로 8px·세로 4px 이상", () => {
    const cramped = Object.entries(SOURCES).flatMap(([file, source]) =>
      classBlocks(source)
        .filter((block) => /\brounded-lg\b/.test(block) && /\bbg-(danger|warning|info|success)-subtle\b/.test(block))
        .filter((block) => !wideEnough(block) || !tallEnough(block))
        .map((block) => `${file}: ${block}`),
    );
    expect(Object.keys(SOURCES).length).toBeGreaterThan(50);
    expect(cramped).toEqual([]);
  });
});
