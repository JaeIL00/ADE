import { PRIMARY_WORKSPACE_ID } from "#shared/domain/workspace.mts";
import type { HighlighterCore, HighlighterGeneric, LanguageInput, ThemeRegistrationRaw } from "shiki";
import type * as MonacoApi from "monaco-editor/editor/editor.api";
import { SHIKI_LANGUAGES, buildShikiTheme, readSyntaxColors } from "../../theme/shiki-theme.mts";
import { languageConfigurationOf } from "./language-config.mts";
import { type ShikiBridge, createShikiBridge } from "./shiki-bridge.mts";

export type Monaco = typeof MonacoApi;

type LoadedMonaco = {
  readonly monaco: Monaco;
  readonly highlighter: HighlighterGeneric<string, string>;
  readonly bridge: ShikiBridge;
  // Shiki 테마 → Monaco 테마
  readonly toMonacoTheme: (theme: ReturnType<HighlighterGeneric<string, string>["getTheme"]>) => MonacoTheme;
};

type MonacoTheme = Parameters<Monaco["editor"]["defineTheme"]>[1];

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
  // 처음 열 때 불러옴 (ensureLanguage): vue·ruby처럼 다른 언어를 품은 문법은 수백 KB~MB라 처음부터 싣지 않음
  java: () => import("shiki/langs/java.mjs"),
  kotlin: () => import("shiki/langs/kotlin.mjs"),
  swift: () => import("shiki/langs/swift.mjs"),
  c: () => import("shiki/langs/c.mjs"),
  cpp: () => import("shiki/langs/cpp.mjs"),
  csharp: () => import("shiki/langs/csharp.mjs"),
  php: () => import("shiki/langs/php.mjs"),
  ruby: () => import("shiki/langs/ruby.mjs"),
  scss: () => import("shiki/langs/scss.mjs"),
  less: () => import("shiki/langs/less.mjs"),
  vue: () => import("shiki/langs/vue.mjs"),
  svelte: () => import("shiki/langs/svelte.mjs"),
  xml: () => import("shiki/langs/xml.mjs"),
  graphql: () => import("shiki/langs/graphql.mjs"),
  dart: () => import("shiki/langs/dart.mjs"),
  lua: () => import("shiki/langs/lua.mjs"),
  ini: () => import("shiki/langs/ini.mjs"),
  dotenv: () => import("shiki/langs/dotenv.mjs"),
  make: () => import("shiki/langs/make.mjs"),
  prisma: () => import("shiki/langs/prisma.mjs"),
  scala: () => import("shiki/langs/scala.mjs"),
};

/**
 * 아직 불러오지 않은 언어 문법을 하이라이터에 추가 (에디터·채팅 코드 블록 공용)
 * @returns 이제 그 언어를 강조할 수 있는지
 */
export const loadLanguageOnce = async (highlighter: HighlighterCore, id: string): Promise<boolean> => {
  const loader = LANGUAGE_LOADERS[id];
  const loaded = highlighter.getLoadedLanguages().includes(id);
  loader && !loaded && (await highlighter.loadLanguage(loader));
  return loaded || loader !== undefined;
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
    // ⌘클릭으로 정의로 이동 (정의 제공자는 TS 진단 서버, use-go-to-definition)
    import("monaco-editor/features/gotoSymbol/register"),
  ]);

const load = async (): Promise<LoadedMonaco> => {
  // 한국어 문구(찾기·바꾸기·우클릭 메뉴): 동작 이름이 모듈을 불러올 때 정해지므로 에디터보다 먼저
  await import("monaco-editor/nls/lang/ko");
  const [monaco, worker, , , react, shiki, shikiMonaco, engine, textmate] = await Promise.all([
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
    import("shiki/textmate"),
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
  // 나중에 불러올 언어도 지금 등록 (토큰 제공자는 문법을 불러온 뒤 연결)
  Object.keys(LANGUAGE_LOADERS).forEach((id) => {
    monaco.languages.register({ id });
    // 주석·괄호 규칙: 없으면 ⌘/ 주석 토글·괄호 짝 강조·자동 닫기가 동작하지 않음
    monaco.languages.setLanguageConfiguration(id, languageConfigurationOf(id));
  });
  const shared = highlighter as HighlighterGeneric<string, string>;
  const bridge = createShikiBridge(monaco, shared, textmate);
  bridge.registerLanguages();
  return {
    monaco,
    highlighter: shared,
    bridge,
    toMonacoTheme: shikiMonaco.textmateThemeToMonacoTheme as LoadedMonaco["toMonacoTheme"],
  };
};

export const loadMonaco = (): Promise<LoadedMonaco> => (cache.promise ??= load());

/**
 * 그 언어 문법을 불러와 에디터 강조 연결 (처음 싣지 않은 언어를 열 때)
 * 실패하면 평문으로 둠
 */
export const ensureLanguage = (id: string): Promise<void> =>
  loadMonaco()
    .then(async ({ highlighter, bridge }) => {
      await loadLanguageOnce(highlighter, id);
      bridge.registerLanguages();
    })
    .catch(() => undefined);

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
export const applyEditorTheme = (loaded: LoadedMonaco): Promise<string> => {
  const root = document.documentElement;
  const type = root.dataset["theme"] === "dark" ? "dark" : "light";
  const colors = readSyntaxColors(root);
  const name = `claude-ade-${type}-${themeKey(Object.values(colors))}`;
  return installEditorTheme(loaded, buildShikiTheme(name, type, colors));
};

/**
 * 테마 등록·적용 (외관을 바꿀 때마다 새 테마)
 * @returns 적용한 테마 이름
 */
export const installEditorTheme = async (
  { highlighter, bridge, toMonacoTheme }: LoadedMonaco,
  theme: { readonly name: string },
): Promise<string> => {
  // 앱 테마 객체는 불변 타입이라 Shiki 입력 타입으로 변환
  highlighter.getLoadedThemes().includes(theme.name) ||
    (await highlighter.loadTheme(theme as unknown as ThemeRegistrationRaw));
  bridge.setTheme(theme.name, toMonacoTheme(highlighter.getTheme(theme.name)));
  return theme.name;
};

/**
 * 파일 경로 → 모델 URI 문자열 (탭 하나 = 모델 하나)
 * Monaco 모델은 창 전체에 하나뿐이라 작업 공간마다 앞에 구분을 둠 — 두 작업 공간이 같은 파일을 열어도 모델을 나눠 쓰지 않게
 * @param workspaceId - 작업 공간 범위 id (저장소 폴더 작업 공간은 구분 없이 예전과 같은 URI)
 */
export const modelPathOf = (path: string, workspaceId: string = PRIMARY_WORKSPACE_ID): string =>
  workspaceId === PRIMARY_WORKSPACE_ID ? `file:///${path}` : `file:///@ws/${workspaceId}/${path}`;

/**
 * diff 편집기 모델 URI (원본·수정본, stage 쪽마다): 파일 모델처럼 작업 공간마다 구분
 * @param workspaceId - 작업 공간 범위 id (저장소 폴더 작업 공간은 구분 없음)
 */
export const diffModelPathOf = (
  kind: "original" | "modified",
  side: string,
  path: string,
  workspaceId: string = PRIMARY_WORKSPACE_ID,
): string =>
  workspaceId === PRIMARY_WORKSPACE_ID
    ? `diff-${kind}:///${side}/${path}`
    : `diff-${kind}:///@ws/${workspaceId}/${side}/${path}`;

// 그 작업 공간의 모델인지 (파일·diff 모델): 보관·삭제 때 해제할 것
export const belongsToWorkspace = (uri: string, workspaceId: string): boolean =>
  workspaceId !== PRIMARY_WORKSPACE_ID &&
  [`file:///@ws/${workspaceId}/`, `diff-original:///@ws/${workspaceId}/`, `diff-modified:///@ws/${workspaceId}/`].some(
    (prefix) => uri.startsWith(prefix),
  );

/**
 * 보관·삭제한 작업 공간의 모델 해제 (탭을 연 채 보관하면 본문·토큰화·마커가 창을 닫을 때까지 남았음)
 * Monaco를 아직 불러오지 않았으면 해제할 모델도 없음
 */
export const disposeWorkspaceModels = (workspaceId: string): void =>
  void cache.promise?.then(({ monaco }) =>
    monaco.editor
      .getModels()
      .filter((model) => belongsToWorkspace(model.uri.toString(true), workspaceId))
      .forEach((model) => model.dispose()),
  );
