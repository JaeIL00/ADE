// 프리뷰 선택 스크립트의 순수 함수: DOM 요소 → 선택 정보 (설계 UI-MODE-PREVIEW 5.2)
// preload 단일 번들에 zod가 들어가지 않게 타입만 가져옴
import type { PickedElement, Rect } from "#shared/domain/preview.mts";

// 실제 Element가 만족하는 모양 (node 테스트 환경에서는 가짜 객체)
export type PickNode = {
  readonly tagName: string;
  readonly classList: Iterable<string>;
  readonly textContent: string | null;
  readonly parentElement: PickNode | null;
  readonly children: ArrayLike<PickNode>;
  readonly getAttribute: (name: string) => string | null;
  readonly getBoundingClientRect: () => Rect;
};

const MAX_CLASSES = 5;
const MAX_TEXT = 80;
const PATH_DEPTH = 5;
export const MAX_AREA_ELEMENTS = 10;
// 빌드 단계 소스 속성 (설계 5.3): 앞의 것이 우선
const SOURCE_ATTRS = ["data-insp-path", "data-ade-src"];

const sourceOf = (el: PickNode): string | null =>
  SOURCE_ATTRS.map((name) => el.getAttribute(name)).find((value) => !!value) ?? null;

// 자기 자신 포함 위로 depth개
const lineageOf = (el: PickNode | null, depth: number): readonly PickNode[] =>
  !el || depth <= 0 ? [] : [...lineageOf(el.parentElement, depth - 1), el];

// DOMRect는 IPC로 그대로 못 보내므로 평범한 객체로
export const plainRect = (rect: Rect): Rect => ({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });

/**
 * 요소 → 선택 정보
 * @param el - 고른 요소
 * @returns PickedElementSchema를 통과하는 값
 */
export const pickedOf = (el: PickNode): PickedElement => ({
  tag: el.tagName.toLowerCase(),
  classes: [...el.classList].slice(0, MAX_CLASSES),
  text: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT),
  path: lineageOf(el, PATH_DEPTH)
    .map((node) => node.tagName.toLowerCase())
    .join(" > "),
  source: sourceOf(el),
  rect: plainRect(el.getBoundingClientRect()),
});

// hover 이름표: "button.primary · LoginForm.tsx:42" (소스는 파일 이름:줄만)
export const labelOf = (el: PickNode): string => {
  const [first] = el.classList;
  const source = sourceOf(el)?.split("/").at(-1)?.split(":").slice(0, 2).join(":");
  return `${el.tagName.toLowerCase()}${first ? `.${first}` : ""}${source ? ` · ${source}` : ""}`;
};

// 넓이가 있는 두 사각형이 겹침 (숨은 요소는 0×0이라 빠짐)
const overlaps = (a: Rect, b: Rect): boolean =>
  a.width > 0 &&
  a.height > 0 &&
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

// 겹치는 요소 중 가장 안쪽 (자손이 걸리면 자기는 뺌)
const innermost = (el: PickNode, rect: Rect): readonly PickNode[] => {
  const inner = Array.from(el.children).flatMap((child) => innermost(child, rect));
  return inner.length > 0 ? inner : overlaps(el.getBoundingClientRect(), rect) ? [el] : [];
};

/**
 * 드래그 사각형과 겹치는 가장 안쪽 요소들
 * @param root - 찾기 시작할 요소 (보통 body)
 * @param rect - 뷰포트 좌표 사각형
 * @returns 최대 10개
 */
export const elementsInRect = (root: PickNode, rect: Rect): readonly PickedElement[] =>
  innermost(root, rect).slice(0, MAX_AREA_ELEMENTS).map(pickedOf);

// 키보드 이동 (U12): ↑ 부모, ↓ 첫 자식, ←→ 형제. 갈 곳이 없으면 null
type Tree<T> = { readonly parentElement: T | null; readonly children: ArrayLike<T> };
export const stepFrom = <T extends Tree<T>>(el: T, key: string): T | null => {
  const siblings = el.parentElement ? Array.from(el.parentElement.children) : [el];
  const index = siblings.indexOf(el);
  const moves: Readonly<Record<string, T | null | undefined>> = {
    ArrowUp: el.parentElement,
    ArrowDown: el.children[0],
    ArrowLeft: siblings[index - 1],
    ArrowRight: siblings[index + 1],
  };
  return moves[key] ?? null;
};
