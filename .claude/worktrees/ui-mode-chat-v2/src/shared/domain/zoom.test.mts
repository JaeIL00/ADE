import { describe, expect, it } from "vitest";
import { nextZoom, trafficLightYOf } from "./zoom.mts";

describe("nextZoom", () => {
  it("단계별로 확대·축소, 끝에서는 그대로, 실제 크기는 100%", () => {
    expect(nextZoom(1, "in")).toBe(1.1);
    expect(nextZoom(1.1, "in")).toBe(1.25);
    expect(nextZoom(1.5, "in")).toBe(1.5);
    expect(nextZoom(1, "out")).toBe(0.9);
    expect(nextZoom(0.9, "out")).toBe(0.9);
    expect(nextZoom(1.25, "reset")).toBe(1);
  });

  it("단계 사이 값은 가장 가까운 단계에서 시작", () => {
    expect(nextZoom(1.12, "in")).toBe(1.25);
  });
});

describe("trafficLightYOf", () => {
  it("100%에서 13 (기존 위치), 확대하면 커진 타이틀 바 가운데로", () => {
    expect(trafficLightYOf(1)).toBe(13);
    expect(trafficLightYOf(1.25)).toBe(19);
  });
});
