// UI 모드에서 고른 요소·영역을 고쳐 달라는 요청 글 (설계 UI-MODE-PREVIEW 4장)
import type { PickMessage, PickedElement } from "./preview.mts";

// 고른 대상 하나 (고를 때 정해짐 — 대상마다 화면이 다를 수 있음, 설계 UI-MODE-CHAT-V2 5.1)
export type UiTarget = {
  readonly pick: Extract<PickMessage, { kind: "element" | "area" }>;
  readonly url: string;
  readonly viewport: { width: number; height: number };
  // Electron 앱 대상이면 연결한 창 제목 (설계 UI-MODE-ELECTRON 5.4)
  readonly app?: { readonly title: string };
  // 메모, 없으면 ""
  readonly note: string;
  // 스크린샷이 붙었는지 (이미지 순서 표기용)
  readonly screenshot: boolean;
};

export type UiRequestInput = {
  readonly prompt: string;
  // 1~UI_TARGETS_MAX개, 순서 = 칩 번호 = 이미지 순서
  readonly targets: readonly UiTarget[];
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
  // 대상 수, 대상 순서 주소(중복 포함), 영역 대상 수 — 나머지 값은 대상 1 기준
  readonly count: number;
  readonly urls: readonly string[];
  readonly areas: number;
};

export const UI_TARGETS_MAX = 5;
export const UI_REQUEST_TITLE_ELEMENT = "화면에서 고른 요소를 고쳐 주세요.";
export const UI_REQUEST_TITLE_AREA = "화면에서 고른 영역을 고쳐 주세요.";
export const uiRequestTitleMany = (count: number): string => `화면에서 고른 대상 ${count}개를 고쳐 주세요.`;
const TITLE_MANY = /^화면에서 고른 대상 (\d+)개를 고쳐 주세요\.$/;
export const UI_REQUEST_EMPTY_PROMPT = "대상별 메모와 스크린샷을 보고 고쳐 주세요.";
const NO_SOURCE = "- 소스 위치를 모르니 요소 정보와 스크린샷으로 찾아 주세요.";

const sizeOf = (width: number, height: number): string => `${Math.round(width)}×${Math.round(height)}`;

// 페이지 값·메모의 줄바꿈이 요청 글의 절을 흉내 내지 못하게 한 줄로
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
const screenLine = ({ url, viewport, app }: UiTarget): string => {
  const size = sizeOf(viewport.width, viewport.height);
  const title = app ? oneLine(app.title) : "";
  return app
    ? `- 화면: Electron 앱 · ${title ? `${title} · ` : ""}${url} (창 ${size})`
    : `- 화면: ${url} (프리뷰 ${size})`;
};

const elementsOf = ({ pick }: UiTarget): readonly PickedElement[] =>
  pick.kind === "element" ? [pick.element] : pick.elements.slice(0, 10);

const kindOf = ({ pick }: UiTarget): string =>
  pick.kind === "element"
    ? "요소"
    : `영역 ${sizeOf(pick.rect.width, pick.rect.height)} @ (${Math.round(pick.rect.x)}, ${Math.round(pick.rect.y)})`;

// 대상 블록 줄 (shot: 여러 대상일 때 스크린샷 줄, 1개면 null)
const targetLines = (target: UiTarget, shot: string | null): readonly string[] => {
  const note = oneLine(target.note);
  return [
    screenLine(target),
    ...(note ? [`- 메모: ${note}`] : []),
    `- 종류: ${kindOf(target)}`,
    ...(shot ? [`- 스크린샷: ${shot}`] : []),
    ...elementsOf(target).flatMap(elementLines),
  ];
};

// 스크린샷 있는 대상끼리 1부터 번호 (없는 대상은 번호를 건너뛰지 않음)
const shotLabels = (targets: readonly UiTarget[]): readonly string[] =>
  targets.reduce<{ readonly labels: readonly string[]; readonly next: number }>(
    (acc, target) =>
      target.screenshot
        ? { labels: [...acc.labels, `${acc.next}번째 이미지`], next: acc.next + 1 }
        : { labels: [...acc.labels, "없음"], next: acc.next },
    { labels: [], next: 1 },
  ).labels;

/**
 * Claude에 보낼 UI 선택 요청 글 (대상 1개는 기존 형식 그대로, 2개 이상은 ## 대상 N 블록)
 * @returns 제목 · ## 요청 · ## 대상 · ## 조건
 */
export const buildUiRequest = (input: UiRequestInput): string => {
  const { targets } = input;
  const first = targets.length === 1 ? targets[0] : undefined;
  const title = !first
    ? uiRequestTitleMany(targets.length)
    : first.pick.kind === "area"
      ? UI_REQUEST_TITLE_AREA
      : UI_REQUEST_TITLE_ELEMENT;
  const shots = shotLabels(targets);
  const blocks = first
    ? [["## 대상", ...targetLines(first, null)]]
    : targets.map((target, index) => [`## 대상 ${index + 1}`, ...targetLines(target, shots[index] ?? "없음")]);
  const sections: readonly (readonly string[])[] = [
    [title],
    ["## 요청", input.prompt.trim() || UI_REQUEST_EMPTY_PROMPT],
    ...blocks,
    [
      "## 조건",
      "- 고친 뒤 파일을 저장하면 HMR로 화면이 바뀝니다. dev 서버를 다시 띄우지 마세요.",
      "- 같은 컴포넌트를 쓰는 다른 화면도 바뀌는지 알려 주세요.",
      ...(targets.every((target) => elementsOf(target).some((el) => el.source)) ? [] : [NO_SOURCE]),
    ],
  ];
  return sections.map((lines) => lines.join("\n")).join("\n\n");
};

// 요청 글은 여러 줄일 수 있어 마지막 "## 대상( 1)" 앞까지 (탐욕 매칭)
const REQUEST = /^(.+)\n\n## 요청\n([\s\S]*)\n\n## 대상( 1)?\n([\s\S]*)$/;

type TargetSummary = Pick<UiRequestSummary, "kind" | "url" | "source" | "size" | "tag">;

// 대상 블록 하나 → 요약 (화면·종류 줄이 없으면 null)
const parseTarget = (block: string): TargetSummary | null => {
  const screen = /^- 화면: (?:(\S+) \(프리뷰 \d+×\d+\)|Electron 앱 · (?:.* · )?(\S+) \(창 \d+×\d+\))$/m.exec(block);
  const url = screen?.[1] ?? screen?.[2];
  const kind = /^- 종류: (요소|영역 (\d+×\d+) @ \(-?\d+, -?\d+\))$/m.exec(block);
  return url && kind
    ? {
        kind: kind[2] === undefined ? "element" : "area",
        url,
        source: /^- 소스: (.+) \(<[^>]+>\)$/m.exec(block)?.[1] ?? null,
        size: kind[2] ?? null,
        tag: /^- 요소: ([^.\s]+)/m.exec(block)?.[1] ?? null,
      }
    : null;
};

/**
 * buildUiRequest가 만든 글 → 요약 (아니면 null)
 */
export const parseUiRequest = (text: string): UiRequestSummary | null => {
  const match = REQUEST.exec(text);
  const title = match?.[1] ?? "";
  const many = Number(TITLE_MANY.exec(title)?.[1] ?? 0);
  // 여러 대상이면 "## 대상 1" 머리, 1개면 "## 대상" 머리
  const headOk = match !== null && many > 0 === (match[3] !== undefined);
  const targets = headOk ? (match[4] ?? "").split(/\n\n## 대상 \d+\n/).map(parseTarget) : [];
  const first = targets[0];
  const titleOk =
    many > 0
      ? many === targets.length
      : targets.length === 1 &&
        ((title === UI_REQUEST_TITLE_ELEMENT && first?.kind === "element") ||
          (title === UI_REQUEST_TITLE_AREA && first?.kind === "area"));
  const parsed = targets.flatMap((target) => (target ? [target] : []));
  return titleOk && first && parsed.length === targets.length && match?.[2] !== undefined
    ? {
        ...first,
        prompt: match[2],
        count: parsed.length,
        urls: parsed.map((target) => target.url),
        areas: parsed.filter((target) => target.kind === "area").length,
      }
    : null;
};

// "src/a/LoginForm.tsx:42:7" → "LoginForm.tsx:42"
const shortSource = (source: string): string => {
  const name = source.split("/").at(-1) ?? source;
  const parts = /^(.+?):(\d+)(?::\d+)?$/.exec(name);
  return parts ? `${parts[1]}:${parts[2]}` : name;
};

export const pathOf = (url: string): string => (URL.canParse(url) ? new URL(url).pathname : url);

/**
 * 대화 요청 블록 출처 칩 (설계 3.6)
 * @returns "UI 선택 · LoginForm.tsx:42" / "UI 선택 · <button>" / "UI 영역 · /login 320×160" / "UI 선택 3개 · LoginForm.tsx:42 외 2"
 */
export const uiRequestSource = (parsed: UiRequestSummary): string => {
  const chip = parsed.source ? shortSource(parsed.source) : `<${parsed.tag ?? "?"}>`;
  return parsed.count > 1
    ? `UI 선택 ${parsed.count}개 · ${chip} 외 ${parsed.count - 1}`
    : parsed.kind === "area"
      ? `UI 영역 · ${pathOf(parsed.url)} ${parsed.size ?? ""}`.trimEnd()
      : `UI 선택 · ${chip}`;
};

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
