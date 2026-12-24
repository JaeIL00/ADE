import { describe, expect, it } from "vitest";
import { isSvgPath, svgDataUrlOf, svgSizeOf, svgViewBoxOf } from "./svg-preview.mts";

describe("isSvgPath", () => {
  it("확장자 대소문자 무관", () => {
    expect(isSvgPath("icons/logo.svg")).toBe(true);
    expect(isSvgPath("LOGO.SVG")).toBe(true);
    expect(isSvgPath("logo.svgz")).toBe(false);
    expect(isSvgPath("logo.png")).toBe(false);
  });
});

describe("svgViewBoxOf", () => {
  it("공백·쉼표 구분 모두", () => {
    expect(svgViewBoxOf('<svg viewBox="0 0 24 16">')).toEqual({ width: 24, height: 16 });
    expect(svgViewBoxOf("<svg viewBox='0,0,48,48'>")).toEqual({ width: 48, height: 48 });
  });

  it("없거나 잘못되면 null", () => {
    expect(svgViewBoxOf("<svg>")).toBeNull();
    expect(svgViewBoxOf('<svg viewBox="0 0 0 10">')).toBeNull();
    expect(svgViewBoxOf("그림 아님")).toBeNull();
  });
});

describe("svgSizeOf", () => {
  it("width·height(px) 우선", () => {
    expect(svgSizeOf('<svg width="32px" height="20" viewBox="0 0 24 24">')).toEqual({ width: 32, height: 20 });
  });

  it("한쪽만 있으면 viewBox 비율로", () => {
    expect(svgSizeOf('<svg width="100" viewBox="0 0 20 10">')).toEqual({ width: 100, height: 50 });
    expect(svgSizeOf('<svg height="30" viewBox="0 0 20 10">')).toEqual({ width: 60, height: 30 });
  });

  it("%·em 크기는 무시하고 viewBox", () => {
    expect(svgSizeOf('<svg width="100%" height="2em" viewBox="0 0 24 24">')).toEqual({ width: 24, height: 24 });
  });

  it("아무것도 없으면 null", () => {
    expect(svgSizeOf('<svg xmlns="http://www.w3.org/2000/svg">')).toBeNull();
  });
});

describe("svgDataUrlOf", () => {
  it("인코딩한 data URL", () => {
    expect(svgDataUrlOf('<svg a="#"/>')).toBe("data:image/svg+xml;charset=utf-8,%3Csvg%20a%3D%22%23%22%2F%3E");
  });
});
