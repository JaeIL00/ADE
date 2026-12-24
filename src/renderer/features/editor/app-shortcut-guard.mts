import { isGlobalKey } from "../../lib/keys.mts";

/**
 * 앱 전역 단축키(⌘K·⌘L·⇧⌘⏎ 등)를 Monaco가 가로채지 못하게 함
 * 막지 않고(preventDefault 없음) 전파만 끊어 앱 메뉴 accelerator가 받음
 * @returns 해제 함수
 */
export const guardAppShortcuts = (node: HTMLElement): (() => void) => {
  const onKey = (event: KeyboardEvent): void => void (isGlobalKey(event) && event.stopPropagation());
  node.addEventListener("keydown", onKey, true);
  return () => node.removeEventListener("keydown", onKey, true);
};
