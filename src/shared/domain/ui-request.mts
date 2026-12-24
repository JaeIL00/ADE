// UI 모드에서 고른 요소·영역을 고쳐 달라는 요청 글 (설계 UI-MODE-PREVIEW 4장)
import type { PickMessage, PickedElement } from "./preview.mts";

export type UiRequestInput = {
  readonly prompt: string;
  readonly url: string;
  readonly viewport: { width: number; height: number };
  readonly pick: Extract<PickMessage, { kind: "element" | "area" }>;
  // Electron 앱 대상이면 연결한 창 제목 (설계 UI-MODE-ELECTRON 5.4)
  readonly app?: { readonly title: string };
};

export type UiRequestSummary = {
  readonly kind: "element" | "area";
  readonly url: string;
  readonly source: string | null;
  // 영역 크기 "320×160", 요소면 null
  readonly size: string | null;
  // 첫 요소 태그 (소스가 없을 때 출처 칩), 요소가 없으면 null
  readonly tag: string | null;
  readonly prompt: string;
};

export const UI_REQUEST_TITLE_ELEMENT = "화면에서 고른 요소를 고쳐 주세요.";
export const UI_REQUEST_TITLE_AREA = "화면에서 고른 영역을 고쳐 주세요.";
const NO_SOURCE = "- 소스 위치를 모르니 요소 정보와 스크린샷으로 찾아 주세요.";

const sizeOf = (width: number, height: number): string => `${Math.round(width)}×${Math.round(height)}`;

// 페이지 값의 줄바꿈이 요청 글의 절을 흉내 내지 못하게 한 줄로
const oneLine = (value: string): string => value.replace(/\s+/g, " ").trim();

// 요소 한 줄: button.primary "로그인" · 경로 main > form > button
const elementLine = (el: PickedElement): string => {
  const text = oneLine(el.text);
  return `- 요소: ${oneLine([el.tag, ...el.classes].join("."))}${text ? ` "${text}"` : ""} · 경로 ${oneLine(el.path)}`;
};

const elementLines = (el: PickedElement): readonly string[] => [
  ...(el.source ? [`- 소스: ${oneLine(el.source)} (<${oneLine(el.tag)}>)`] : []),
  elementLine(el),
];

// 화면 줄: 웹 `<url> (프리뷰 W×H)` / Electron `Electron 앱 · <제목> · <url> (창 W×H)` (제목이 비면 뺌)
const screenLine = ({ url, viewport, app }: UiRequestInput): string => {
  const size = sizeOf(viewport.width, viewport.height);
  const title = app ? oneLine(app.title) : "";
  return app
    ? `- 화면: Electron 앱 · ${title ? `${title} · ` : ""}${url} (창 ${size})`
    : `- 화면: ${url} (프리뷰 ${size})`;
};

/**
 * Claude에 보낼 UI 선택 요청 글
 * @returns 제목 · ## 요청 · ## 대상 · ## 조건
 */
export const buildUiRequest = (input: UiRequestInput): string => {
  const { pick } = input;
  const elements = pick.kind === "element" ? [pick.element] : pick.elements.slice(0, 10);
  const kind =
    pick.kind === "element"
      ? "요소"
      : `영역 ${sizeOf(pick.rect.width, pick.rect.height)} @ (${Math.round(pick.rect.x)}, ${Math.round(pick.rect.y)})`;
  const sections: readonly (readonly string[])[] = [
    [pick.kind === "element" ? UI_REQUEST_TITLE_ELEMENT : UI_REQUEST_TITLE_AREA],
    ["## 요청", input.prompt.trim()],
    ["## 대상", screenLine(input), `- 종류: ${kind}`, ...elements.flatMap(elementLines)],
    [
      "## 조건",
      "- 고친 뒤 파일을 저장하면 HMR로 화면이 바뀝니다. dev 서버를 다시 띄우지 마세요.",
      "- 같은 컴포넌트를 쓰는 다른 화면도 바뀌는지 알려 주세요.",
      ...(elements.some((el) => el.source) ? [] : [NO_SOURCE]),
    ],
  ];
  return sections.map((lines) => lines.join("\n")).join("\n\n");
};

// 요청 글은 여러 줄일 수 있어 마지막 "## 대상" 앞까지 (탐욕 매칭)
const REQUEST = /^(.+)\n\n## 요청\n([\s\S]*)\n\n## 대상\n([\s\S]*)$/;

/**
 * buildUiRequest가 만든 글 → 요약 (아니면 null)
 */
export const parseUiRequest = (text: string): UiRequestSummary | null => {
  const match = REQUEST.exec(text);
  const title = match?.[1];
  const target = match?.[3] ?? "";
  const screen = /^- 화면: (?:(\S+) \(프리뷰 \d+×\d+\)|Electron 앱 · (?:.* · )?(\S+) \(창 \d+×\d+\))$/m.exec(target);
  const url = screen?.[1] ?? screen?.[2];
  const kind = /^- 종류: (요소|영역 (\d+×\d+) @ \(-?\d+, -?\d+\))$/m.exec(target);
  const titleOk =
    (title === UI_REQUEST_TITLE_ELEMENT && kind?.[1] === "요소") ||
    (title === UI_REQUEST_TITLE_AREA && kind?.[2] !== undefined);
  return titleOk && url && match?.[2] !== undefined
    ? {
        kind: title === UI_REQUEST_TITLE_AREA ? "area" : "element",
        url,
        source: /^- 소스: (.+) \(<[^>]+>\)$/m.exec(target)?.[1] ?? null,
        size: kind?.[2] ?? null,
        tag: /^- 요소: ([^.\s]+)/m.exec(target)?.[1] ?? null,
        prompt: match[2],
      }
    : null;
};

// "src/a/LoginForm.tsx:42:7" → "LoginForm.tsx:42"
const shortSource = (source: string): string => {
  const name = source.split("/").at(-1) ?? source;
  const parts = /^(.+?):(\d+)(?::\d+)?$/.exec(name);
  return parts ? `${parts[1]}:${parts[2]}` : name;
};

const pathOf = (url: string): string => (URL.canParse(url) ? new URL(url).pathname : url);

/**
 * 대화 요청 블록 출처 칩 (설계 3.6)
 * @returns "UI 선택 · LoginForm.tsx:42" / "UI 선택 · <button>" / "UI 영역 · /login 320×160"
 */
export const uiRequestSource = (parsed: UiRequestSummary): string =>
  parsed.kind === "area"
    ? `UI 영역 · ${pathOf(parsed.url)} ${parsed.size ?? ""}`.trimEnd()
    : `UI 선택 · ${parsed.source ? shortSource(parsed.source) : `<${parsed.tag ?? "?"}>`}`;

// 소스 위치 연결 요청 (설계 5.3·U17): 플러그인 선택은 받는 Claude에게 맡김 — 특정 패키지 이름을 넣지 않음
export const SOURCE_LINK_TITLE = "프리뷰에서 고른 요소의 소스 위치를 알 수 있게 dev 전용 Vite 플러그인을 넣어 주세요.";

/**
 * 소스 위치 연결 요청 글
 * @returns 제목 · ## 조건
 */
export const buildSourceLinkRequest = (): string =>
  [
    SOURCE_LINK_TITLE,
    "",
    "## 조건",
    "- dev 서버에서만 동작",
    "- 요소에 `파일:줄:열` 속성(`data-insp-path` 또는 `data-ade-src`)",
    "- 프로덕션 빌드에 흔적 없음",
    "- vite.config와 devDependency만 바꿈",
    "- 변경은 커밋해도 됨",
  ].join("\n");
