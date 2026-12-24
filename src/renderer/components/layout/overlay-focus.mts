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

/**
 * 패널을 접을 때 포커스를 어디로 (목업 09-01 "다시 ⌃` = 닫고 이전 포커스로"): 접힌 패널은 DOM에 남아 포커스도 남음 —
 * 보이지 않는 터미널·편집기에 글자가 들어가지 않게
 * @param active - 접힌 직후 document.activeElement · panel - 접힌 패널 · back - 패널에 들어오기 전 마지막 포커스
 * @returns 되돌릴 곳 "back" · 갈 곳이 없으면 "composer" · 포커스가 패널 밖이면 null(그대로)
 */
export const collapsedFocusTarget = (
  active: Element | null,
  panel: Pick<Node, "contains"> | null,
  back: { readonly isConnected: boolean } | null,
): "back" | "composer" | null =>
  panel === null || active === null || !panel.contains(active)
    ? null
    : back !== null && back.isConnected && !panel.contains(back as unknown as Node)
      ? "back"
      : "composer";
