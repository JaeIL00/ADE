// 에디터·채팅 코드 블록 공용 Shiki 테마와 언어 판별 (ARCH 9.4: 같은 하이라이터·같은 색, DS 3.8)

// 처음 불러올 언어 (그 외는 plaintext)
export const SHIKI_LANGUAGES: readonly string[] = [
  "typescript",
  "tsx",
  "javascript",
  "jsx",
  "json",
  "jsonc",
  "markdown",
  "css",
  "html",
  "python",
  "shellscript",
  "yaml",
  "docker",
  "toml",
  "sql",
  "go",
  "rust",
];

const EXTENSION_LANGUAGE: Readonly<Record<string, string>> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  json: "json",
  jsonc: "jsonc",
  md: "markdown",
  mdx: "markdown",
  css: "css",
  html: "html",
  htm: "html",
  py: "python",
  sh: "shellscript",
  zsh: "shellscript",
  bash: "shellscript",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  sql: "sql",
  go: "go",
  rs: "rust",
  // 아래는 처음 열 때 문법을 불러오는 언어 (monaco-loader LANGUAGE_LOADERS)
  java: "java",
  kt: "kotlin",
  kts: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  cs: "csharp",
  php: "php",
  rb: "ruby",
  scss: "scss",
  less: "less",
  vue: "vue",
  svelte: "svelte",
  xml: "xml",
  plist: "xml",
  graphql: "graphql",
  gql: "graphql",
  dart: "dart",
  lua: "lua",
  ini: "ini",
  prisma: "prisma",
  scala: "scala",
};

const FILENAME_LANGUAGE: Readonly<Record<string, string>> = {
  Dockerfile: "docker",
  Makefile: "make",
  Gemfile: "ruby",
};

// 경로 → Shiki 언어 id (.env·.env.local은 점으로 시작해 확장자가 없음)
export const languageOf = (path: string): string => {
  const name = path.split("/").at(-1) ?? path;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  return (
    FILENAME_LANGUAGE[name] ??
    (name === ".env" || name.startsWith(".env.") ? "dotenv" : undefined) ??
    EXTENSION_LANGUAGE[ext] ??
    "plaintext"
  );
};

// --syn-* 토큰 값 (tokens.css)
export type SyntaxColors = {
  readonly background: string;
  readonly plain: string;
  readonly keyword: string;
  readonly string: string;
  readonly function: string;
  readonly type: string;
  readonly number: string;
  readonly comment: string;
  readonly tag: string;
  // 오버레이 스크롤바 막대 (UX 6, #RRGGBBAA)
  readonly scrollThumb: string;
  readonly scrollThumbHover: string;
  // 코드 선택·포커스·위젯 (Monaco 기본 하늘색·파랑 대신 앱 토큰, #RRGGBB(AA))
  readonly selection: string;
  readonly accent: string;
  readonly accentSubtle: string;
  // 반전 글자를 얹는 강조 배경 (다크는 글자용 --accent보다 진한 채움)
  readonly accentFill: string;
  readonly onAccent: string;
  readonly widget: string;
  readonly widgetBorder: string;
  // diff 줄·단어 배경 (DS 3.7, 채팅 diff 미리보기와 같은 색)
  readonly diffAddLine: string;
  readonly diffAddWord: string;
  readonly diffDelLine: string;
  readonly diffDelWord: string;
  // 줄 번호·현재 줄·들여쓰기 안내선 (Monaco 기본 청록 줄 번호·회색 사각 테두리 대신)
  readonly lineNumber: string;
  readonly lineNumberActive: string;
  readonly lineHighlight: string;
  readonly guide: string;
  readonly guideActive: string;
};

/**
 * CSS 색 → Monaco가 읽는 #RRGGBB(AA) (Monaco 테마는 rgba()를 읽지 못함)
 * @returns hex 색, 해석할 수 없으면 입력 그대로
 */
export const toHexColor = (color: string): string => {
  const match = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/.exec(color.trim());
  const hex = (value: number): string => Math.round(value).toString(16).padStart(2, "0").toUpperCase();
  return match
    ? `#${hex(Number(match[1]))}${hex(Number(match[2]))}${hex(Number(match[3]))}${
        match[4] === undefined ? "" : hex(Number(match[4]) * 255)
      }`
    : color;
};

type ThemeSetting = {
  readonly scope?: string | readonly string[];
  readonly settings: { readonly foreground?: string; readonly fontStyle?: string };
};

export type ShikiThemeObject = {
  readonly name: string;
  readonly type: "light" | "dark";
  readonly fg: string;
  readonly bg: string;
  readonly colors: Readonly<Record<string, string>>;
  readonly settings: readonly ThemeSetting[];
};

/**
 * 토큰 색 → Shiki(TextMate) 테마
 * @param name - Monaco에 등록할 테마 이름
 */
export const buildShikiTheme = (name: string, type: "light" | "dark", colors: SyntaxColors): ShikiThemeObject => ({
  name,
  type,
  fg: colors.plain,
  bg: colors.background,
  colors: {
    "editor.background": colors.background,
    "editor.foreground": colors.plain,
    "scrollbar.shadow": "#00000000",
    "scrollbarSlider.background": colors.scrollThumb,
    "scrollbarSlider.hoverBackground": colors.scrollThumbHover,
    "scrollbarSlider.activeBackground": colors.scrollThumbHover,
    "editor.selectionBackground": colors.selection,
    "editor.inactiveSelectionBackground": colors.selection,
    focusBorder: colors.accent,
    "editorCursor.foreground": colors.accent,
    "editorWidget.background": colors.widget,
    "editorSuggestWidget.background": colors.widget,
    "editorHoverWidget.background": colors.widget,
    "editorWidget.border": colors.widgetBorder,
    "editorHoverWidget.border": colors.widgetBorder,
    // 찾기 위젯 옵션 토글(Aa·ab·.*)도 앱 액센트로
    "inputOption.activeBorder": colors.accent,
    "inputOption.activeBackground": colors.accentSubtle,
    // 우클릭 메뉴: 앱 메뉴와 같은 강조 (DS Menu, macOS 메뉴처럼 액센트 배경 + 반전 글자)
    // Monaco 0.56 메뉴는 강조 색을 list.hover*에서 읽음 (불러온 기능 중 목록을 쓰는 곳은 이 메뉴뿐)
    "menu.background": colors.widget,
    "menu.foreground": colors.plain,
    "menu.border": colors.widgetBorder,
    "menu.separatorBackground": colors.widgetBorder,
    "list.hoverBackground": colors.accentFill,
    "list.hoverForeground": colors.onAccent,
    // ⌃G 줄로 이동 입력(quick input): 기본 파란 선택 막대·어두운 테두리 대신 앱 메뉴와 같은 액센트 강조·표면
    "quickInput.background": colors.widget,
    "quickInput.foreground": colors.plain,
    "quickInputList.focusBackground": colors.accentFill,
    "quickInputList.focusForeground": colors.onAccent,
    "input.background": colors.background,
    "input.foreground": colors.plain,
    "input.border": colors.widgetBorder,
    // F8 다음 문제 위젯 배경
    "editorMarkerNavigation.background": colors.widget,
    // 고정된 블록 머리: 편집기와 같은 바탕 + 아래 구분선 (기본 그림자 대신 DS 구분선)
    "editorStickyScroll.background": colors.background,
    "editorStickyScroll.border": colors.widgetBorder,
    "editorStickyScroll.shadow": "#00000000",
    "editorStickyScrollHover.background": colors.lineHighlight,
    "editorLink.activeForeground": colors.accent,
    "diffEditor.insertedLineBackground": colors.diffAddLine,
    "diffEditor.insertedTextBackground": colors.diffAddWord,
    "diffEditor.removedLineBackground": colors.diffDelLine,
    "diffEditor.removedTextBackground": colors.diffDelWord,
    "diffEditorGutter.insertedLineBackground": colors.diffAddLine,
    "diffEditorGutter.removedLineBackground": colors.diffDelLine,
    "editorLineNumber.foreground": colors.lineNumber,
    "editorLineNumber.activeForeground": colors.lineNumberActive,
    "editor.lineHighlightBackground": colors.lineHighlight,
    "editor.lineHighlightBorder": "#00000000",
    "editorIndentGuide.background1": colors.guide,
    "editorIndentGuide.activeBackground1": colors.guideActive,
  },
  settings: [
    { settings: { foreground: colors.plain } },
    { scope: ["comment", "punctuation.definition.comment"], settings: { foreground: colors.comment } },
    { scope: ["keyword", "storage", "storage.type", "keyword.operator.new"], settings: { foreground: colors.keyword } },
    { scope: ["string", "string.template", "punctuation.definition.string"], settings: { foreground: colors.string } },
    {
      scope: ["entity.name.function", "support.function", "meta.function-call"],
      settings: { foreground: colors.function },
    },
    {
      scope: ["entity.name.type", "support.type", "entity.other.inherited-class", "storage.type.class"],
      settings: { foreground: colors.type },
    },
    { scope: ["constant.numeric", "constant.language", "constant.other"], settings: { foreground: colors.number } },
    { scope: ["entity.name.tag", "support.class.component"], settings: { foreground: colors.tag } },
    { scope: ["variable", "meta.definition.variable"], settings: { foreground: colors.plain } },
  ],
});

// 현재 문서의 토큰 값 읽기 (테마 전환 시 다시 호출)
export const readSyntaxColors = (root: HTMLElement): SyntaxColors => {
  const style = getComputedStyle(root);
  const value = (name: string): string => style.getPropertyValue(name).trim();
  return {
    background: value("--bg-surface"),
    plain: value("--syn-plain"),
    keyword: value("--syn-keyword"),
    string: value("--syn-string"),
    function: value("--syn-function"),
    type: value("--syn-type"),
    number: value("--syn-number"),
    comment: value("--syn-comment"),
    tag: value("--syn-tag"),
    scrollThumb: value("--scroll-thumb"),
    scrollThumbHover: value("--scroll-thumb-hover"),
    selection: value("--text-selection"),
    accent: value("--accent"),
    accentSubtle: toHexColor(value("--accent-subtle")),
    accentFill: value("--accent-fill"),
    onAccent: value("--on-accent"),
    widget: value("--bg-surface-raised"),
    widgetBorder: toHexColor(value("--separator")),
    diffAddLine: toHexColor(value("--diff-add-bg")),
    diffAddWord: toHexColor(value("--diff-add-word")),
    diffDelLine: toHexColor(value("--diff-del-bg")),
    diffDelWord: toHexColor(value("--diff-del-word")),
    lineNumber: toHexColor(value("--text-tertiary")),
    lineNumberActive: toHexColor(value("--text-primary")),
    lineHighlight: toHexColor(value("--bg-hover")),
    guide: toHexColor(value("--separator")),
    guideActive: toHexColor(value("--separator-strong")),
  };
};
