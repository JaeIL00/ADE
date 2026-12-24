import type { ShortcutId } from "../shortcuts.mts";

// 창의 보기 상태 (메뉴 체크 표시): Renderer가 알리고 포커스한 창 기준으로 메뉴에 반영
export type ViewState = {
  readonly side: boolean;
  readonly review: boolean;
  readonly bottom: boolean;
  readonly compact: boolean;
  readonly uiMode: boolean;
};

export const INITIAL_VIEW_STATE: ViewState = {
  side: false,
  review: false,
  bottom: false,
  compact: false,
  uiMode: false,
};

// 켜고 끄는 메뉴 항목 → 보기 상태 키
export const VIEW_TOGGLES: Readonly<Partial<Record<ShortcutId, keyof ViewState>>> = {
  "view.toggleSide": "side",
  "view.toggleReview": "review",
  "view.toggleTerminal": "bottom",
  "chat.compactView": "compact",
  "view.uiMode": "uiMode",
};

/**
 * 메뉴 항목별 체크 여부
 * @returns [메뉴 id, 체크] 목록
 */
export const viewChecksOf = (state: ViewState): readonly (readonly [ShortcutId, boolean])[] =>
  (Object.entries(VIEW_TOGGLES) as [ShortcutId, keyof ViewState][]).map(([id, key]) => [id, state[key]] as const);
