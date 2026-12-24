import type { HighlighterCore } from "shiki/core";
import { LANGUAGE_LOADERS, loadLanguageOnce } from "../editor/monaco-loader.mts";
import { SHIKI_LANGUAGES, languageOf } from "../../theme/shiki-theme.mts";
import { createLru } from "#shared/lru.mts";

// 토큰 하나: 색은 CSS 변수 (var(--shiki-token-*) → tokens.css가 --syn-*에 연결)
export type CodeToken = { readonly content: string; readonly color: string | undefined };

// 펜스 언어 별칭 (확장자 규칙 외)
const FENCE_ALIASES: Readonly<Record<string, string>> = {
  shell: "shellscript",
  console: "shellscript",
  dockerfile: "docker",
  golang: "go",
};

/**
 * 펜스 언어 표기 → Shiki 언어 id ("ts" → typescript)
 * @returns 불러오지 않는 언어면 plaintext
 */
export const fenceLanguageOf = (language: string | null): string => {
  const lower = (language ?? "").toLowerCase();
  return SHIKI_LANGUAGES.includes(lower) ? lower : (FENCE_ALIASES[lower] ?? languageOf(`code.${lower}`));
};

// 채팅 전용 하이라이터 (Monaco 없이, 처음 코드 블록이 보일 때 한 번만 생성)
const cache: { promise: Promise<HighlighterCore> | null } = { promise: null };

const load = async (): Promise<HighlighterCore> => {
  const [shiki, engine] = await Promise.all([import("shiki/core"), import("shiki/engine/javascript")]);
  return shiki.createHighlighterCore({
    // CSS 변수 테마: 라이트·다크·대비 증가 전환 시 다시 칠하지 않아도 됨
    themes: [shiki.createCssVariablesTheme({ name: "claude-ade-vars", variablePrefix: "--shiki-" })],
    langs: SHIKI_LANGUAGES.flatMap((id) => {
      const loader = LANGUAGE_LOADERS[id];
      return loader ? [loader] : [];
    }),
    // WebAssembly 없는 JS 정규식 엔진 (CSP에 wasm-unsafe-eval 없음)
    engine: engine.createJavaScriptRegexEngine(),
  });
};

// 최근 강조 결과: 가상 스크롤로 코드 블록이 다시 마운트될 때 메인 스레드에서 다시 토큰화하지 않게
const HIGHLIGHT_CACHE_LIMIT = 64;
const highlighted = createLru<string, readonly CodeToken[][]>(HIGHLIGHT_CACHE_LIMIT);
const keyOf = (code: string, language: string): string => `${language}\u0000${code}`;

// 이미 강조한 결과 (없으면 undefined): 다시 마운트될 때 첫 그리기부터 색을 입힘
export const cachedHighlight = (code: string, language: string): readonly CodeToken[][] | undefined =>
  highlighted.get(keyOf(code, language));

/**
 * 코드 → 줄별 토큰
 * @returns plaintext이거나 실패하면 null (평문으로 표시)
 */
export const highlightCode = async (code: string, language: string): Promise<readonly CodeToken[][] | null> => {
  const hit = language === "plaintext" ? undefined : cachedHighlight(code, language);
  const lines =
    language === "plaintext" || hit
      ? (hit ?? null)
      : await (cache.promise ??= load())
          .then(async (highlighter) =>
            // 처음부터 싣지 않은 언어(java·vue 등)는 처음 볼 때 불러옴
            (await loadLanguageOnce(highlighter, language))
              ? highlighter
                  .codeToTokensBase(code, { lang: language, theme: "claude-ade-vars" })
                  .map((line) => line.map((token) => ({ content: token.content, color: token.color })))
              : null,
          )
          .catch(() => null);
  // 색이 하나도 없으면 캐시하지 않음 (바쁠 때 줄 토큰화 제한 시간을 넘겨 평문으로 온 결과를 굳히지 않게)
  const colored = lines?.some((line) => line.some((token) => token.color !== undefined)) ?? false;
  lines && !hit && colored && highlighted.set(keyOf(code, language), lines);
  return lines;
};
