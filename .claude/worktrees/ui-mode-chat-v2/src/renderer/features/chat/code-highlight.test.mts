import { describe, expect, it } from "vitest";
import { cachedHighlight, fenceLanguageOf, highlightCode } from "./code-highlight.mts";

describe("fenceLanguageOf", () => {
  it.each([
    ["ts", "typescript"],
    ["TypeScript", "typescript"],
    ["tsx", "tsx"],
    ["sh", "shellscript"],
    ["bash", "shellscript"],
    ["shell", "shellscript"],
    ["py", "python"],
    ["yml", "yaml"],
    ["dockerfile", "docker"],
    ["brainfuck", "plaintext"],
    [null, "plaintext"],
  ])("%s → %s", (fence, language) => expect(fenceLanguageOf(fence)).toBe(language));
});

describe("highlightCode", () => {
  it("토큰 색은 CSS 변수 (테마 전환 시 다시 칠하지 않음)", async () => {
    const lines = await highlightCode("const a = 1;\n// 끝", "typescript");
    expect(lines).toHaveLength(2);
    const keyword = lines?.[0]?.find((token) => token.content === "const");
    expect(keyword?.color).toMatch(/^var\(--shiki-token-keyword/);
  });

  it("한 번 강조한 코드는 바로 꺼내 씀 (가상 스크롤로 다시 마운트될 때 다시 토큰화하지 않음)", async () => {
    const code = "let cached = 1;";
    expect(cachedHighlight(code, "typescript")).toBeUndefined();
    const lines = await highlightCode(code, "typescript");
    expect(cachedHighlight(code, "typescript")).toBe(lines);
    expect(cachedHighlight(code, "javascript")).toBeUndefined();
  });

  it("plaintext는 강조하지 않음", async () => {
    expect(await highlightCode("hello", "plaintext")).toBeNull();
  });
});
