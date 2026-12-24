import type { HighlighterGeneric } from "shiki";
import type * as Textmate from "shiki/textmate";
import type * as MonacoApi from "monaco-editor/editor/editor.api";

type Monaco = typeof MonacoApi;
type MonacoTheme = Parameters<Monaco["editor"]["defineTheme"]>[1];
type TokenState = MonacoApi.languages.IState & { readonly stack: Textmate.StateStack };

// 너무 긴 줄·느린 줄은 토큰화를 멈춤 (@shikijs/monaco 기본값과 같음)
const MAX_LINE_LENGTH = 20_000;
const TIME_LIMIT_MS = 500;

// FontStyle 비트 → Monaco 규칙의 fontStyle 문자열 (같은 순서)
const FONT_STYLES: readonly (readonly [number, string])[] = [
  [1, "italic"],
  [2, "bold"],
  [4, "underline"],
  [8, "strikethrough"],
];

const fontStyleOf = (bits: number): string =>
  FONT_STYLES.filter(([bit]) => bits > 0 && (bits & bit) !== 0)
    .map(([, name]) => name)
    .join(" ");

// #RGB·#RRGGBB(AA) → 소문자 rrggbb(aa)
export const normalizeColor = (color: string | undefined): string => {
  const hex = (color ?? "").replace(/^#/, "").toLowerCase();
  return hex.length === 3 || hex.length === 4
    ? hex
        .split("")
        .map((char) => char + char)
        .join("")
    : hex;
};

/**
 * Monaco 테마 규칙 → "색|글꼴 모양" 별 scope (같은 색이면 먼저 나온 규칙)
 * 토큰에 scope 이름을 붙여야 테마를 바꿀 때 Monaco가 새 색으로 다시 칠함
 */
export const scopeIndexOf = (rules: MonacoTheme["rules"]): ReadonlyMap<string, string> =>
  new Map(
    rules
      .filter((rule) => rule.foreground)
      .map((rule) => [`${normalizeColor(rule.foreground)}|${rule.fontStyle ?? ""}`, rule.token] as const)
      .toReversed(),
  );

/**
 * Shiki 문법 → Monaco 토큰 제공자 (@shikijs/monaco의 shikiToMonaco 대신)
 * shikiToMonaco는 처음 연결할 때의 테마·언어만 알아, 외관을 바꾸면 색이 모두 빠지고 나중에 불러온 언어는 강조되지 않았음
 */
export const createShikiBridge = (
  monaco: Monaco,
  highlighter: HighlighterGeneric<string, string>,
  textmate: Pick<typeof Textmate, "INITIAL" | "EncodedTokenMetadata">,
) => {
  const palette: { colorMap: readonly string[]; scopes: ReadonlyMap<string, string> } = {
    colorMap: [],
    scopes: new Map(),
  };
  const registered = new Set<string>();
  const stateOf = (stack: Textmate.StateStack): TokenState => ({
    stack,
    clone: () => stateOf(stack),
    equals: (other) => (other as TokenState).stack?.equals(stack) ?? false,
  });
  const scopeOf = (metadata: number): string => {
    const color = normalizeColor(palette.colorMap[textmate.EncodedTokenMetadata.getForeground(metadata)]);
    const style = fontStyleOf(textmate.EncodedTokenMetadata.getFontStyle(metadata));
    return color === "" ? "" : (palette.scopes.get(`${color}|${style}`) ?? "");
  };
  const tokenize =
    (lang: string) =>
    (line: string, state: MonacoApi.languages.IState): MonacoApi.languages.ILineTokens => {
      const result =
        line.length >= MAX_LINE_LENGTH
          ? null
          : highlighter.getLanguage(lang).tokenizeLine2(line, (state as TokenState).stack, TIME_LIMIT_MS);
      return result
        ? {
            endState: stateOf(result.ruleStack),
            tokens: Array.from({ length: result.tokens.length / 2 }, (_, index) => ({
              startIndex: result.tokens[index * 2] ?? 0,
              scopes: scopeOf(result.tokens[index * 2 + 1] ?? 0),
            })),
          }
        : { endState: state, tokens: [{ startIndex: 0, scopes: "" }] };
    };
  return {
    // 불러온 문법 중 아직 제공자가 없는 Monaco 언어에 연결 (끼워 넣은 하위 문법은 Monaco 언어가 아니라 건너뜀)
    registerLanguages: (): void => {
      const known = new Set(monaco.languages.getLanguages().map((language) => language.id));
      highlighter
        .getLoadedLanguages()
        .filter((lang) => known.has(lang) && !registered.has(lang))
        .forEach((lang) => {
          registered.add(lang);
          monaco.languages.setTokensProvider(lang, {
            getInitialState: () => stateOf(textmate.INITIAL),
            tokenize: tokenize(lang),
          });
        });
    },
    // 테마 적용: Shiki 색표와 scope 찾기를 그 테마로 바꾸고 Monaco 테마 등록
    setTheme: (name: string, theme: MonacoTheme): void => {
      palette.colorMap = highlighter.setTheme(name).colorMap;
      palette.scopes = scopeIndexOf(theme.rules);
      monaco.editor.defineTheme(name, theme);
      monaco.editor.setTheme(name);
    },
  };
};

export type ShikiBridge = ReturnType<typeof createShikiBridge>;
