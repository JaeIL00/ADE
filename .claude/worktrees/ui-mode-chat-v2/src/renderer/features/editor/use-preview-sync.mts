import { useEffect, useRef } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { useEditorStore } from "../../stores/editor.mts";
import { useEditorViewportStore, type EditorViewport } from "../../stores/editor-viewport.mts";
import { type BlockAnchor, SYNC_FLASH_MS, blockLineFor, previewScrollFor, revealScrollFor } from "./markdown-sync.mts";

// 미리보기 안 블록 (원문 시작 줄 표시가 있는 것)
const blocksOf = (root: HTMLElement): readonly HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>("[data-source-line]"),
];

// 블록 위치를 스크롤 좌표로 (중첩과 무관하게 화면 좌표 차이로)
// 첫 블록이 쉬는 자리(안쪽 여백·제목 위 여백)를 빼서 맨 위 = 0, 다른 블록도 같은 자리에 오게
const anchorsOf = (root: HTMLElement): readonly BlockAnchor[] => {
  const rootTop = root.getBoundingClientRect().top - root.scrollTop;
  const tops = blocksOf(root).map((block) => ({
    line: Number(block.dataset["sourceLine"]),
    top: block.getBoundingClientRect().top - rootTop,
  }));
  const rest = tops[0]?.top ?? 0;
  return tops.map((anchor) => ({ ...anchor, top: anchor.top - rest }));
};

/**
 * 분할 보기 동기화 (목업 04-07): 편집기 스크롤을 미리보기가 따라가고, 커서가 다른 블록으로 옮기면 그 블록을 1.2s 강조
 * 한 방향(편집기 → 미리보기)만: 양방향이면 서로의 스크롤이 되먹임됨
 * @param enabled - 분할 보기일 때만
 * @param text - 그려진 본문 (다시 그린 뒤 위치를 다시 맞춤)
 * 끝점은 내용 높이 — 넘치는 값은 브라우저가 최대 스크롤로 자름
 */
export const usePreviewSync = (
  rootRef: React.RefObject<HTMLDivElement | null>,
  path: ProjectPath,
  enabled: boolean,
  text: string,
): void => {
  const viewportApi = useEditorViewportStore.useApi();
  const editorApi = useEditorStore.useApi();
  // 편집기 스크롤 → 미리보기 스크롤 (프레임마다 한 번)
  useEffect(() => {
    const frame = { id: 0 };
    const follow = (viewport: EditorViewport | null): void => {
      const root = rootRef.current;
      cancelAnimationFrame(frame.id);
      frame.id = requestAnimationFrame(() => {
        root &&
          viewport?.path === path &&
          (root.scrollTop = previewScrollFor(anchorsOf(root), viewport.topLine, viewport.lineCount, root.scrollHeight));
      });
    };
    enabled && follow(viewportApi.getState().viewport);
    const unsubscribe = enabled
      ? viewportApi.subscribe((state, previous) => {
          state.viewport !== previous.viewport && follow(state.viewport);
        })
      : undefined;
    return () => {
      cancelAnimationFrame(frame.id);
      unsubscribe?.();
    };
  }, [rootRef, path, enabled, text, viewportApi]);

  // 커서 블록 강조: 같은 블록 안에서 입력할 때는 다시 깜빡이지 않음, 처음 열 때도 없음
  const shown = useRef<number | null>(null);
  useEffect(() => {
    const timer = { id: undefined as ReturnType<typeof setTimeout> | undefined };
    const flash = (line: number): void => {
      const root = rootRef.current;
      const starts = root ? blocksOf(root).map((block) => Number(block.dataset["sourceLine"])) : [];
      const target = blockLineFor(starts, line);
      const changed = target !== null && target !== shown.current;
      const first = shown.current === null;
      shown.current = target;
      const block = changed && !first ? root?.querySelector<HTMLElement>(`[data-source-line="${target}"]`) : null;
      // 보이는지는 실제 좌표로 (스크롤 동기화용 기준점 보정 없이)
      const top =
        block && root ? block.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop : 0;
      const scroll =
        root && block
          ? revealScrollFor(
              { top, bottom: top + block.offsetHeight },
              { top: root.scrollTop, height: root.clientHeight },
            )
          : null;
      root && scroll !== null && (root.scrollTop = scroll);
      // 같은 블록을 다시 강조할 때 애니메이션이 처음부터 돌도록 속성을 뺐다 다시 붙임
      root?.querySelectorAll("[data-sync-flash]").forEach((node) => node.removeAttribute("data-sync-flash"));
      block && void block.offsetWidth;
      block?.setAttribute("data-sync-flash", "");
      clearTimeout(timer.id);
      timer.id = block ? setTimeout(() => block.removeAttribute("data-sync-flash"), SYNC_FLASH_MS + 300) : undefined;
    };
    const cursorOf = (state: ReturnType<typeof useEditorStore.getState>): number | null =>
      state.cursor?.path === path ? state.cursor.line : null;
    const initial = cursorOf(editorApi.getState());
    enabled && initial !== null && flash(initial);
    const unsubscribe = enabled
      ? editorApi.subscribe((state, previous) => {
          const line = cursorOf(state);
          line !== null && line !== cursorOf(previous) && flash(line);
        })
      : undefined;
    return () => {
      clearTimeout(timer.id);
      unsubscribe?.();
    };
  }, [rootRef, path, enabled, editorApi]);
};
