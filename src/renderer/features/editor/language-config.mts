import type * as MonacoApi from "monaco-editor/editor/editor.api";

type LanguageConfiguration = MonacoApi.languages.LanguageConfiguration;
type CommentRule = NonNullable<LanguageConfiguration["comments"]>;

// 주석 문법 (VS Code 내장 언어 설정과 같음, 엄격한 JSON은 주석 없음)
const C_STYLE: CommentRule = { lineComment: "//", blockComment: ["/*", "*/"] };
const HASH: CommentRule = { lineComment: "#" };
const MARKUP: CommentRule = { blockComment: ["<!--", "-->"] };

const COMMENTS: Readonly<Record<string, CommentRule>> = {
  typescript: C_STYLE,
  tsx: C_STYLE,
  javascript: C_STYLE,
  jsx: C_STYLE,
  jsonc: C_STYLE,
  go: C_STYLE,
  rust: C_STYLE,
  java: C_STYLE,
  kotlin: C_STYLE,
  swift: C_STYLE,
  c: C_STYLE,
  cpp: C_STYLE,
  csharp: C_STYLE,
  php: C_STYLE,
  scss: C_STYLE,
  less: C_STYLE,
  dart: C_STYLE,
  scala: C_STYLE,
  prisma: { lineComment: "//" },
  ruby: HASH,
  graphql: HASH,
  ini: HASH,
  dotenv: HASH,
  make: HASH,
  lua: { lineComment: "--", blockComment: ["--[[", "]]"] },
  xml: MARKUP,
  vue: MARKUP,
  svelte: MARKUP,
  css: { blockComment: ["/*", "*/"] },
  python: HASH,
  shellscript: HASH,
  yaml: HASH,
  docker: HASH,
  toml: HASH,
  sql: { lineComment: "--", blockComment: ["/*", "*/"] },
  html: MARKUP,
  markdown: MARKUP,
};

const BRACKETS: LanguageConfiguration["brackets"] = [
  ["{", "}"],
  ["[", "]"],
  ["(", ")"],
];

// 문자열·주석 안에서는 따옴표를 자동으로 닫지 않음
const PAIRS: NonNullable<LanguageConfiguration["autoClosingPairs"]> = [
  { open: "{", close: "}" },
  { open: "[", close: "]" },
  { open: "(", close: ")" },
  { open: '"', close: '"', notIn: ["string", "comment"] },
  { open: "'", close: "'", notIn: ["string", "comment"] },
  { open: "`", close: "`", notIn: ["string", "comment"] },
];

/**
 * 언어별 편집 규칙 (주석 토글·괄호 짝·자동 닫기·선택 감싸기)
 * @param id - LANGUAGE_LOADERS의 언어 id
 */
export const languageConfigurationOf = (id: string): LanguageConfiguration => ({
  ...(COMMENTS[id] ? { comments: COMMENTS[id] } : {}),
  brackets: BRACKETS,
  autoClosingPairs: PAIRS,
  surroundingPairs: PAIRS,
});
