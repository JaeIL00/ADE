import { describe, expect, it } from "vitest";
import { collapseHintOf, paneSizeText, splitSizeText, splitTipPosition } from "./split-size.mts";

describe("스플리터 크기 툴팁 (목업 02-03)", () => {
  it("반올림한 px, 최소에 닿으면 (최소)", () => {
    expect(paneSizeText({ label: "검토", px: 619.6, min: 360 })).toBe("검토 620px");
    expect(paneSizeText({ label: "대화", px: 420.2, min: 420 })).toBe("대화 420px (최소)");
  });

  it("왼쪽·위 먼저", () => {
    expect(splitSizeText({ label: "대화", px: 512, min: 420 }, { label: "검토", px: 620, min: 360 })).toBe(
      "대화 512px · 검토 620px",
    );
  });
});

describe("splitTipPosition", () => {
  const view = { width: 1440, height: 900 };
  const edge = { left: 470, right: 476, top: 50, bottom: 860 };
  it("좌우 경계: 경계 오른쪽, 커서가 창 밖이어도 경계 옆·창 안", () => {
    expect(splitTipPosition(edge, { x: -700, y: 400 }, false, view)).toEqual({ left: 490, right: null, top: 414 });
    expect(splitTipPosition(edge, { x: 300, y: 2000 }, false, view).top).toBe(864);
  });

  it("오른쪽 자리가 모자라면 경계 왼쪽, 위아래 경계는 경계 아래(모자라면 위)", () => {
    const right = { left: 1300, right: 1306, top: 50, bottom: 860 };
    expect(splitTipPosition(right, { x: 1300, y: 400 }, false, view)).toMatchObject({ left: null, right: 154 });
    const bottom = { left: 500, right: 1400, top: 600, bottom: 606 };
    expect(splitTipPosition(bottom, { x: 900, y: 600 }, true, view)).toEqual({ left: 914, right: null, top: 620 });
    expect(splitTipPosition({ ...bottom, top: 870, bottom: 876 }, { x: 900, y: 870 }, true, view).top).toBe(828);
  });
});

describe("collapseHintOf (목업 02-05 ④)", () => {
  const edge = { left: 300, right: 306, top: 0, bottom: 800 };
  it("최소에서 경계를 넘어 더 끌면 그쪽, 경계를 따라오거나 접히는 지점을 넘으면 없음", () => {
    expect(collapseHintOf(edge, { x: 260, y: 400 }, false, { before: 90 })).toBe("before");
    // 스플리터 안·바로 옆(잡은 위치 차이)은 예고하지 않음
    expect(collapseHintOf(edge, { x: 297, y: 400 }, false, { before: 90 })).toBeNull();
    // 접히는 지점(최소의 절반)을 넘으면 라이브러리가 이미 접음
    expect(collapseHintOf(edge, { x: 200, y: 400 }, false, { before: 90 })).toBeNull();
    // 접히지 않는 쪽(대화)으로 넘쳐도 없음
    expect(collapseHintOf(edge, { x: 360, y: 400 }, false, { before: 90 })).toBeNull();
    expect(collapseHintOf(edge, { x: 360, y: 400 }, false, { after: 180 })).toBe("after");
  });
  it("위아래 경계는 세로로", () => {
    const row = { left: 0, right: 600, top: 500, bottom: 506 };
    expect(collapseHintOf(row, { x: 10, y: 540 }, true, { before: 60, after: 60 })).toBe("after");
    expect(collapseHintOf(row, { x: 10, y: 470 }, true, { before: 60, after: 60 })).toBe("before");
  });
});
