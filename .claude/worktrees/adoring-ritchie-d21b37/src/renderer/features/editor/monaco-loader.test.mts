import { describe, expect, it } from "vitest";
import { SHIKI_LANGUAGES } from "../../theme/shiki-theme.mts";
import { LANGUAGE_LOADERS, modelPathOf } from "./monaco-loader.mts";

describe("monaco-loader", () => {
  it("판별하는 모든 언어에 불러오기 함수가 있다", () => {
    expect(SHIKI_LANGUAGES.filter((id) => !(id in LANGUAGE_LOADERS))).toEqual([]);
  });

  it("모델 경로는 파일 URI", () => {
    expect(modelPathOf("src/a.ts")).toBe("file:///src/a.ts");
  });
});
