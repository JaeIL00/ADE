// 떠 있는 패널을 열면 먼저 받을 곳 (macOS 팝오버·Windows NavigationView 관례): 검색 입력 → 목록 → 긴 입력 → 첫 버튼
const FOCUS_ORDER = [
  "input:not([type=hidden]):not([disabled])",
  "[role=tree], [role=listbox], [role=grid]",
  "textarea:not([disabled])",
  'button:not([disabled]), [tabindex="0"]',
] as const;

/**
 * 오버레이 안 첫 포커스 대상
 * @param root - 오버레이 요소
 * @returns 받을 곳이 없으면 null
 */
export const overlayFocusTarget = (root: Pick<ParentNode, "querySelector">): HTMLElement | null =>
  FOCUS_ORDER.map((selector) => root.querySelector<HTMLElement>(selector)).find((element) => element !== null) ?? null;

/**
 * 닫을 때 연 자리로 돌려줄지: 포커스가 오버레이 안이었거나 사라졌을 때만 (바깥 다른 곳을 눌러 옮겼으면 그대로)
 * @param active - 닫힌 직후 document.activeElement
 */
export const shouldRestoreFocus = (
  active: Element | null,
  body: Element | null,
  overlay: Pick<Node, "contains"> | null,
): boolean => active === null || active === body || (overlay?.contains(active) ?? false);
