import { describe, expect, it } from "vitest";
import { blockLineFor, previewScrollFor, revealScrollFor } from "./markdown-sync.mts";

describe("blockLineFor", () => {
  it("줄 이전에 시작한 블록 중 마지막", () => {
    expect(blockLineFor([1, 3, 7], 1)).toBe(1);
    expect(blockLineFor([1, 3, 7], 5)).toBe(3);
    expect(blockLineFor([1, 3, 7], 7)).toBe(7);
    expect(blockLineFor([1, 3, 7], 40)).toBe(7);
  });

  it("첫 블록보다 앞 줄(빈 줄)·블록 없음 → null", () => {
    expect(blockLineFor([3, 7], 1)).toBeNull();
    expect(blockLineFor([], 4)).toBeNull();
  });
});

describe("previewScrollFor", () => {
  const anchors = [
    { line: 1, top: 0 },
    { line: 5, top: 200 },
    { line: 9, top: 600 },
  ];

  it("블록 시작 줄이면 그 블록 위치", () => {
    expect(previewScrollFor(anchors, 5, 12, 900)).toBe(200);
    expect(previewScrollFor(anchors, 9, 12, 900)).toBe(600);
  });

  it("블록 사이는 줄 비율로 보간", () => {
    expect(previewScrollFor(anchors, 7, 12, 900)).toBe(400);
    expect(previewScrollFor(anchors, 5.5, 12, 900)).toBe(250);
  });

  it("마지막 블록 뒤는 내용 끝까지 보간", () => {
    // 9줄(600) → 13줄(끝 900): 11줄은 절반
    expect(previewScrollFor(anchors, 11, 12, 900)).toBe(750);
  });

  it("첫 블록 앞(문서 맨 위 빈 줄)은 0부터 보간, 음수 없음", () => {
    expect(previewScrollFor([{ line: 3, top: 100 }], 2, 10, 500)).toBe(50);
    expect(previewScrollFor([], 1, 1, 0)).toBe(0);
  });
});

describe("revealScrollFor", () => {
  const view = { top: 100, height: 300 };

  it("이미 다 보이면 움직이지 않음", () => {
    expect(revealScrollFor({ top: 150, bottom: 250 }, view)).toBeNull();
  });

  it("가려지면 위에서 1/3 지점에", () => {
    expect(revealScrollFor({ top: 700, bottom: 760 }, view)).toBe(600);
    expect(revealScrollFor({ top: 50, bottom: 120 }, view)).toBe(0);
  });
});
