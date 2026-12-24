import { describe, expect, it } from "vitest";
import { ZOOM_MAX, ZOOM_MIN, fitScale, stepZoom, zoomText } from "./image-zoom.mts";

describe("이미지 확대 (목업 04-06)", () => {
  it("맞춤은 영역 안에 다 들어오는 배율, 작은 이미지는 100%", () => {
    expect(fitScale({ width: 2000, height: 1000 }, { width: 500, height: 500 })).toBe(0.25);
    expect(fitScale({ width: 100, height: 50 }, { width: 500, height: 500 })).toBe(1);
    expect(fitScale({ width: 0, height: 0 }, { width: 500, height: 500 })).toBe(1);
  });

  it("한 단계 ×1.25, 10~800% 안으로, 표기는 정수 %", () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.8);
    expect(stepZoom(ZOOM_MAX, 1)).toBe(ZOOM_MAX);
    expect(stepZoom(ZOOM_MIN, -1)).toBe(ZOOM_MIN);
    expect([zoomText(0.3125), zoomText(1), zoomText(0.1), zoomText(0.125)]).toEqual(["31%", "100%", "10%", "13%"]);
  });
});
