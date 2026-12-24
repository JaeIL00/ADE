import { type KeyPress, isGlobalShortcut, matchesAccelerator } from "#shared/shortcuts.mts";

export const IS_MAC = navigator.userAgent.includes("Mac");

/**
 * 키 입력이 정확히 이 조합인지 (수식키가 더 붙으면 아님: ⇧⌘⏎는 ⌘⏎가 아님)
 * @param accelerator - 예: "CmdOrCtrl+Enter"
 */
export const isChord = (press: KeyPress, accelerator: string): boolean =>
  matchesAccelerator(accelerator, press, IS_MAC);

// 앱 전역 단축키인지 (에디터·터미널이 가로채지 않게)
export const isGlobalKey = (press: KeyPress): boolean => isGlobalShortcut(press, IS_MAC);
