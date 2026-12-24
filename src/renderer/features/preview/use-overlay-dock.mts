import { useCallback, useState } from "react";
import { overlayDock } from "./preview-model.mts";

/**
 * 프리뷰 칸 폭을 재서 겹친 대화 붙임 자리를 정함 (폭이 바뀔 때마다 다시, Review Focus 3)
 * @returns 잴 요소에 붙일 콜백 ref, 붙임 자리
 */
export const useOverlayDock = () => {
  const [width, setWidth] = useState(0);
  const measure = useCallback((node: HTMLElement | null) => {
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.round(entry.contentRect.width)));
    node && observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { measure, dock: overlayDock(width) } as const;
};
