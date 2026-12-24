import { useEffect, useRef } from "react";

// 포커스가 있던 요소가 사라져 body로 떨어졌는지
export const focusLost = (): boolean => document.activeElement === null || document.activeElement === document.body;

/**
 * 다음 프레임에 포커스가 사라져 있으면 대체 위치로 (다른 요소가 이미 받았으면 그대로)
 * @param fallback - 포커스를 줄 함수
 */
export const afterFocusLoss = (fallback: () => void): void =>
  void requestAnimationFrame(() => focusLost() && fallback());

/**
 * 진행 중이던 것(승인·질문 카드)이 끝나 포커스된 버튼이 사라지면 대체 위치로
 * @param active - 진행 중 여부 (true → false가 될 때 확인)
 */
export const useFocusFallbackOnEnd = (active: boolean, fallback: () => void): void => {
  const was = useRef(active);
  useEffect(() => {
    was.current && !active && afterFocusLoss(fallback);
    was.current = active;
  }, [active, fallback]);
};
