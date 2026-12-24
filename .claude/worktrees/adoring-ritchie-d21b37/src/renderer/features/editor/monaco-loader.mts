import type { HighlighterGeneric, LanguageInput, ThemeRegistrationRaw } from "shiki";
import type * as MonacoApi from "monaco-editor/editor/editor.api";
import { SHIKI_LANGUAGES, buildShikiTheme, readSyntaxColors } from "../../theme/shiki-theme.mts";
import { languageConfigurationOf } from "./language-config.mts";

export type Monaco = typeof MonacoApi;

type LoadedMonaco = {
  readonly monaco: Monaco;
  readonly highlighter: HighlighterGeneric<string, string>;
  readonly shikiToMonaco: (highlighter: HighlighterGeneric<string, string>, monaco: Monaco) => void;
};

// 사용하는 언어만 명시적으로 불러옴 (shiki 전체 번들은 수백 개 언어·테마 청크를 만듦)
export const LANGUAGE_LOADERS: Readonly<Record<string, LanguageInput>> = {
  typescript: () => import("shiki/langs/typescript.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  jsonc: () => import("shiki/langs/jsonc.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  shellscript: () => import("shiki/langs/shellscript.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  docker: () => import("shiki/langs/docker.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
};

// 한 번만 불러옴 (검토 패널을 처음 열 때, ARCH 12.3: 첫 화면 3초 목표)
const cache: { promise: Promise<LoadedMonaco> | null } = { promise: null };

// 코어 API에는 편집 기능이 거의 없음 (⌘F·⌘/·⌘D·⌥↑↓·⌥←·우클릭 메뉴·진단 hover 모두 없었음)
// 언어 서비스가 필요 없는 기본 편집 기능만: 자동 완성·심볼 이동·빠른 명령은 제공자가 없어 제외
const loadEditorFeatures = (): Promise<unknown> =>
  Promise.all([
    import("monaco-editor/features/find/register"),
    import("monaco-editor/features/contextmenu/register"),
    import("monaco-editor/features/clipboard/register"),
    import("monaco-editor/features/hover/register"),
    import("monaco-editor/features/comment/register"),
    import("monaco-editor/features/multicursor/register"),
    import("monaco-editor/features/linesOperations/register"),
    import("monaco-editor/features/wordOperations/register"),
    import("monaco-editor/features/bracketMatching/register"),
    import("monaco-editor/features/wordHighlighter/register"),
    import("monaco-editor/features/folding/register"),
    import("monaco-editor/features/smartSelect/register"),
    import("monaco-editor/features/cursorUndo/register"),
    // ⌃G 줄로 이동 (Claude가 "42번 줄"이라 할 때 바로), 보이지 않는·헷갈리는 유니코드 강조 (Claude 편집 검토 — Trojan Source)
    // F8 다음 문제는 hover가 이미 끌어오지만 팔레트 명령이 기대므로 명시
    import("monaco-editor/features/gotoLine/register"),
    import("monaco-editor/features/gotoError/register"),
    import("monaco-editor/features/unicodeHighlighter/register"),
    // ⌘클릭으로 주석·문서의 URL 열기 (Main 창 열기 처리기가 기본 브라우저로), 긴 파일에서 지금 블록 머리를 위에 고정 (VS Code 기본)
    import("monaco-editor/features/links/register"),
    import("monaco-editor/features/stickyScroll/register"),
  ]);

const load = async (): Promise<LoadedMonaco> => {
  // 한국어 문구(찾기·바꾸기·우클릭 메뉴): 동작 이름이 모듈을 불러올 때 정해지므로 에디터보다 먼저
  await import("monaco-editor/nls/lang/ko");
  const [monaco, worker, , , react, shiki, shikiMonaco, engine] = await Promise.all([
    // 코어 에디터 API만: TS·JSON·CSS 언어 워커는 번들하지 않음
    import("monaco-editor/editor/editor.api"),
    import("monaco-editor/editor/editor.worker?worker"),
    // 아이콘 글꼴(codicon): 코어 API에는 없어 접기·diff 되돌리기·찾기 위젯 아이콘이 빈 네모로 나왔음
    import("monaco-editor/features/codicon/register"),
    loadEditorFeatures(),
    import("@monaco-editor/react"),
    import("shiki/core"),
    import("@shikijs/monaco"),
    import("shiki/engine/javascript"),
  ]);
  // 에디터 워커 하나 (diff 계산 등)
  self.MonacoEnvironment = { getWorker: () => new worker.default() };
  // CDN 로더 대신 로컬 번들 (CSP 4.2)
  react.loader.config({ monaco });
  // WebAssembly 없는 JS 정규식 엔진 (CSP에 wasm-unsafe-eval 없음)
  const highlighter = await shiki.createHighlighterCore({
    themes: [],
    langs: SHIKI_LANGUAGES.flatMap((id) => {
      const loader = LANGUAGE_LOADERS[id];
      return loader ? [loader] : [];
    }),
    engine: engine.createJavaScriptRegexEngine(),
  });
  SHIKI_LANGUAGES.forEach((id) => {
    monaco.languages.register({ id });
    // 주석·괄호 규칙: 없으면 ⌘/ 주석 토글·괄호 짝 강조·자동 닫기가 동작하지 않음
    monaco.languages.setLanguageConfiguration(id, languageConfigurationOf(id));
  });
  return {
    monaco,
    highlighter: highlighter as HighlighterGeneric<string, string>,
    shikiToMonaco: shikiMonaco.shikiToMonaco as LoadedMonaco["shikiToMonaco"],
  };
};

export const loadMonaco = (): Promise<LoadedMonaco> => (cache.promise ??= load());

// 색 값으로 만든 짧은 이름 (같은 색이면 같은 테마를 다시 등록하지 않음)
const themeKey = (values: readonly string[]): string =>
  values
    .join("|")
    .split("")
    .reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7)
    .toString(36);

/**
 * 현재 외관(라이트·다크·고대비)의 토큰 색으로 에디터 테마 적용
 * @returns 적용한 테마 이름
 */
export const applyEditorTheme = async ({ monaco, highlighter, shikiToMonaco }: LoadedMonaco): Promise<string> => {
  const root = document.documentElement;
  const type = root.dataset["theme"] === "dark" ? "dark" : "light";
  const colors = readSyntaxColors(root);
  const name = `claude-ade-${type}-${themeKey(Object.values(colors))}`;
  const loaded = highlighter.getLoadedThemes().includes(name);
  // 앱 테마 객체는 불변 타입이라 Shiki 입력 타입으로 변환
  loaded || (await highlighter.loadTheme(buildShikiTheme(name, type, colors) as unknown as ThemeRegistrationRaw));
  loaded || shikiToMonaco(highlighter, monaco);
  monaco.editor.setTheme(name);
  return name;
};

// 파일 경로 → 모델 URI 문자열 (탭 하나 = 모델 하나)
export const modelPathOf = (path: string): string => `file:///${path}`;
