import { useCallback, useState } from "react";
import { useViewPrefs } from "../../stores/view-prefs.mts";
import { overlayDock, overlayHeightOf, overlayWidthOf } from "./preview-model.mts";

type Size = { readonly width: number; readonly height: number };

/**
 * 프리뷰 칸 크기를 재서 겹친 대화 붙임 자리·그릴 폭·높이를 정함 (크기가 바뀔 때마다 다시, Review Focus 3)
 * @returns 잴 요소에 붙일 콜백 ref, 칸 크기, 붙임 자리, 그릴 폭·높이(px)
 */
export const useOverlayDock = () => {
  const [pane, setPane] = useState<Size>({ width: 0, height: 0 });
  const measure = useCallback((node: HTMLElement | null) => {
    const observer = new ResizeObserver(
      ([entry]) =>
        entry && setPane({ width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height) }),
    );
    node && observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const storedWidth = useViewPrefs((state) => state.overlayChatWidth);
  const storedHeight = useViewPrefs((state) => state.overlayChatHeight);
  const width = overlayWidthOf(storedWidth, pane.width);
  return {
    measure,
    pane,
    dock: overlayDock(pane.width, width),
    width,
    height: overlayHeightOf(storedHeight, pane.height),
  } as const;
};
