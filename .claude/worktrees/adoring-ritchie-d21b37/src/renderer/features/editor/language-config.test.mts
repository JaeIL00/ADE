import { describe, expect, it } from "vitest";
import { SHIKI_LANGUAGES } from "../../theme/shiki-theme.mts";
import { languageConfigurationOf } from "./language-config.mts";

describe("languageConfigurationOf", () => {
  it("불러오는 모든 언어에 괄호 규칙", () => {
    SHIKI_LANGUAGES.forEach((id) => expect(languageConfigurationOf(id).brackets).toHaveLength(3));
  });

  it("엄격한 JSON만 주석 없음, 나머지는 ⌘/로 토글할 주석 문법이 있음", () => {
    const withoutComments = SHIKI_LANGUAGES.filter((id) => !languageConfigurationOf(id).comments);
    expect(withoutComments).toEqual(["json"]);
  });

  it("언어별 주석 기호", () => {
    expect(languageConfigurationOf("typescript").comments?.lineComment).toBe("//");
    expect(languageConfigurationOf("python").comments?.lineComment).toBe("#");
    expect(languageConfigurationOf("sql").comments?.lineComment).toBe("--");
    expect(languageConfigurationOf("css").comments?.lineComment).toBeUndefined();
    expect(languageConfigurationOf("markdown").comments?.blockComment).toEqual(["<!--", "-->"]);
  });
});
