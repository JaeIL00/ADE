import { describe, expect, it } from "vitest";
import { imagePathOf, imageTypeOf, imageUrlOf, isImagePath, servableImage } from "./image-file.mts";

describe("image-file", () => {
  it("이미지 확장자만 (대소문자 무시), SVG는 편집기로", () => {
    expect([isImagePath("a/b.PNG"), isImagePath("x.jpeg"), isImagePath("icon.svg"), isImagePath("notes.md")]).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(imageTypeOf("a.webp")).toBe("image/webp");
  });

  it("URL ↔ 경로 왕복 (공백·한글·# 포함)", () => {
    const path = "/Users/me/내 프로젝트/assets/logo #1.png";
    expect(imagePathOf(imageUrlOf(path))).toBe(path);
  });

  it("열린 프로젝트 안 이미지만 제공, 이름만 비슷한 형제 폴더·이미지 아닌 파일은 거부", () => {
    const roots = ["/p/app"];
    expect(servableImage("/p/app/assets/a.png", roots)).toBe(true);
    expect(servableImage("/p/app-secret/a.png", roots)).toBe(false);
    expect(servableImage("/p/app/.env", roots)).toBe(false);
    expect(servableImage("/etc/a.png", roots)).toBe(false);
  });
});
