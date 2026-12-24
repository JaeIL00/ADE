import type { HighlighterCore } from "shiki/core";
import { LANGUAGE_LOADERS } from "../editor/monaco-loader.mts";
import { SHIKI_LANGUAGES, languageOf } from "../../theme/shiki-theme.mts";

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

/**
 * 코드 → 줄별 토큰
 * @returns plaintext이거나 실패하면 null (평문으로 표시)
 */
export const highlightCode = async (code: string, language: string): Promise<readonly CodeToken[][] | null> =>
  language === "plaintext"
    ? null
    : (cache.promise ??= load())
        .then((highlighter) =>
          highlighter
            .codeToTokensBase(code, { lang: language, theme: "claude-ade-vars" })
            .map((line) => line.map((token) => ({ content: token.content, color: token.color }))),
        )
        .catch(() => null);
