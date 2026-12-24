import { describe, expect, it } from "vitest";
import { SHIKI_LANGUAGES, buildShikiTheme, languageOf, toHexColor } from "./shiki-theme.mts";

describe("languageOf", () => {
  it.each([
    ["src/App.tsx", "tsx"],
    ["src/a.mts", "typescript"],
    ["a.ts", "typescript"],
    ["a.jsx", "jsx"],
    ["a.mjs", "javascript"],
    ["package.json", "json"],
    ["tsconfig.jsonc", "jsonc"],
    ["README.md", "markdown"],
    ["styles/theme.css", "css"],
    ["a.py", "python"],
    ["Dockerfile", "docker"],
    ["src/Main.java", "java"],
    ["App.vue", "vue"],
    ["lib/a.hpp", "cpp"],
    ["Makefile", "make"],
    [".env", "dotenv"],
    [".env.local", "dotenv"],
    [".gitignore", "plaintext"],
    ["noext", "plaintext"],
  ])("%s → %s", (path, lang) => expect(languageOf(path)).toBe(lang));

  it("plaintext 외의 결과는 모두 불러올 언어 목록에 있다", () => {
    const paths = ["a.tsx", "a.ts", "a.jsx", "a.js", "a.json", "a.md", "a.css", "a.py", "Dockerfile", "a.sh", "a.yaml"];
    expect(paths.map(languageOf).filter((lang) => lang !== "plaintext" && !SHIKI_LANGUAGES.includes(lang))).toEqual([]);
  });
});

describe("toHexColor", () => {
  it("rgba()를 #RRGGBBAA로", () => {
    expect(toHexColor("rgba(26, 127, 55, 0.10)")).toBe("#1A7F371A");
    expect(toHexColor("rgba(241,76,76,0.3)")).toBe("#F14C4C4D");
  });

  it("rgb()는 #RRGGBB, 이미 hex면 그대로", () => {
    expect(toHexColor("rgb(255, 0, 16)")).toBe("#FF0010");
    expect(toHexColor("#C6613F3D")).toBe("#C6613F3D");
  });
});

describe("buildShikiTheme", () => {
  const colors = {
    background: "#ffffff",
    plain: "#1f2328",
    keyword: "#cf222e",
    string: "#0a3069",
    function: "#8250df",
    type: "#953800",
    number: "#0550ae",
    comment: "#6e7781",
    tag: "#116329",
    scrollThumb: "#00000047",
    scrollThumbHover: "#00000073",
    selection: "#0078D440",
    accent: "#3794FF",
    accentSubtle: "#0078D438",
    accentFill: "#0078D4",
    onAccent: "#FFFFFF",
    widget: "#FFFFFF",
    widgetBorder: "#0000001A",
    diffAddLine: "#1A7F371A",
    diffAddWord: "#1A7F3740",
    diffDelLine: "#CF222E1A",
    diffDelWord: "#CF222E40",
    lineNumber: "#0000008C",
    lineNumberActive: "#000000E0",
    lineHighlight: "#0000000D",
    guide: "#0000001A",
    guideActive: "#0000002E",
  };

  it("토큰 색을 TextMate 범위에 연결하고 이름·종류를 지정한다", () => {
    const theme = buildShikiTheme("claude-ade", "dark", colors);
    expect(theme).toMatchObject({ name: "claude-ade", type: "dark", fg: "#1f2328", bg: "#ffffff" });
    const scopeColor = (scope: string) =>
      theme.settings.find((setting) => [setting.scope].flat().includes(scope))?.settings.foreground;
    expect(scopeColor("keyword")).toBe("#cf222e");
    expect(scopeColor("string")).toBe("#0a3069");
    expect(scopeColor("entity.name.function")).toBe("#8250df");
    expect(scopeColor("comment")).toBe("#6e7781");
  });

  it("선택·포커스·커서·위젯은 Monaco 기본 하늘색·파랑 대신 앱 토큰 (DS 15.3)", () => {
    const theme = buildShikiTheme("claude-ade", "light", colors);
    expect(theme.colors).toMatchObject({
      "editor.selectionBackground": "#0078D440",
      focusBorder: "#3794FF",
      "editorCursor.foreground": "#3794FF",
      "editorWidget.background": "#FFFFFF",
    });
  });

  it("우클릭 메뉴 강조는 앱 메뉴와 같은 채움 액센트 배경 + 반전 글자 (흰 글자 대비는 채움 색 기준)", () => {
    const theme = buildShikiTheme("claude-ade", "light", colors);
    expect(theme.colors).toMatchObject({
      "menu.background": "#FFFFFF",
      "list.hoverBackground": "#0078D4",
      "list.hoverForeground": "#FFFFFF",
      "inputOption.activeBorder": "#3794FF",
    });
  });

  it("줄로 이동 입력은 앱 메뉴와 같은 액센트 강조·표면 (Monaco 기본 파란 선택 막대 대신)", () => {
    const theme = buildShikiTheme("claude-ade", "light", colors);
    expect(theme.colors).toMatchObject({
      "quickInput.background": "#FFFFFF",
      "quickInputList.focusBackground": "#0078D4",
      "quickInputList.focusForeground": "#FFFFFF",
    });
  });

  it("diff 줄·단어 배경은 DS 3.7 토큰 (Monaco 기본 분홍·연두 대신)", () => {
    const theme = buildShikiTheme("claude-ade", "light", colors);
    expect(theme.colors).toMatchObject({
      "diffEditor.insertedLineBackground": "#1A7F371A",
      "diffEditor.removedTextBackground": "#CF222E40",
    });
  });

  it("줄 번호·현재 줄은 토큰 색, 현재 줄 테두리 없음", () => {
    const theme = buildShikiTheme("claude-ade", "light", colors);
    expect(theme.colors).toMatchObject({
      "editorLineNumber.foreground": "#0000008C",
      "editor.lineHighlightBackground": "#0000000D",
      "editor.lineHighlightBorder": "#00000000",
    });
  });

  it("스크롤바 막대는 토큰 색, 그림자 없음 (UX 6)", () => {
    const theme = buildShikiTheme("claude-ade", "light", colors);
    expect(theme.colors).toMatchObject({
      "scrollbar.shadow": "#00000000",
      "scrollbarSlider.background": "#00000047",
      "scrollbarSlider.hoverBackground": "#00000073",
    });
  });
});
