import { useEffect, useRef } from "react";

type Focusable = { readonly isConnected: boolean; readonly focus: () => void };

/**
 * 모달을 닫은 뒤 돌아갈 곳: 연 직전 포커스가 있던 요소가 아직 화면에 있으면 그곳, 없으면 기본 동작
 * @returns Base UI finalFocus 값 (요소 또는 true = 기본)
 */
export const pickReturnFocus = <T extends Focusable>(last: T | null): T | true =>
  last && last.isConnected ? last : true;

/**
 * 상태로 여는 시트·대화상자의 닫힘 포커스 (DS 키보드 원칙: 포커스가 body로 사라지지 않게)
 * Base UI 기본은 "연 순간 포커스가 있던 곳"인데, ⌘K 팔레트처럼 연 곳이 먼저 닫히면 그 요소가 사라져 body로 감
 * → 모달·메뉴 밖에서 마지막으로 포커스를 받은 요소를 기억해 두고, 닫을 때 남아 있으면 그리로
 */
export const useReturnFocus = (): (() => HTMLElement | true) => {
  const last = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const onFocusIn = (event: FocusEvent): void => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      // 모달·메뉴·목록 팝업 안은 곧 사라지므로 기억하지 않음 (메뉴 항목으로 연 확인창은 메뉴를 연 버튼으로)
      target &&
        !target.closest("[role=dialog], [role=alertdialog], [role=menu], [role=listbox]") &&
        (last.current = target);
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, []);
  return () => pickReturnFocus(last.current);
};
