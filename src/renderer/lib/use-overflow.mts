import { useEffect, useState } from "react";

// 가로 스크롤 목록의 넘침 상태
export type OverflowState = {
  readonly overflowing: boolean;
  readonly hiddenLeft: boolean;
  readonly hiddenRight: boolean;
};

/**
 * 탭 바 넘침 (목업 04 "탭 바 / 넘침"): 넘치는지, 왼쪽·오른쪽에 가려진 항목이 있는지
 * @param el - 가로로 스크롤되는 목록 (콜백 ref로 받은 요소 — 다시 그려져 바뀌어도 따라감)
 * @param count - 항목 수 (바뀌면 다시 잼)
 */
export const useOverflow = (el: HTMLElement | null, count: number): OverflowState => {
  const [state, setState] = useState<OverflowState>({ overflowing: false, hiddenLeft: false, hiddenRight: false });
  useEffect(() => {
    const measure = (): void => {
      const overflowing = el !== null && el.scrollWidth > el.clientWidth + 1;
      const hiddenLeft = overflowing && el.scrollLeft > 1;
      const hiddenRight = overflowing && el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setState((current) =>
        current.overflowing === overflowing && current.hiddenLeft === hiddenLeft && current.hiddenRight === hiddenRight
          ? current
          : { overflowing, hiddenLeft, hiddenRight },
      );
    };
    const observer = new ResizeObserver(measure);
    el && observer.observe(el);
    el?.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      el?.removeEventListener("scroll", measure);
    };
  }, [el, count]);
  return state;
};
