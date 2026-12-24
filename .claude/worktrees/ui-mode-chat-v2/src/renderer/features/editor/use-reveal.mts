import { useEffect } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { useEditorStore } from "../../stores/editor.mts";
import type { MountedEditor } from "./use-gutter.mts";

// 이동한 줄 강조 시간 (목업 04-12 "줄 flash 1.2s → 페이드 --duration-base", 마크다운 미리보기 동기화와 같은 길이)
export const REVEAL_FLASH_MS = 1200;

/**
 * 위치 이동 요청 (문제 패널·대화 경로 클릭 등) → 커서 이동·포커스, 줄이 화면 밖이면 가운데로, 그 줄을 잠깐 강조
 * 커서만 옮기면 수백 줄 중 어느 줄인지 다시 찾아야 했고, 이미 보이는 줄도 가운데로 끌어와 화면이 튀었음
 * 포커스만 요청 → 포커스
 */
export const useReveal = (mounted: MountedEditor | null, path: ProjectPath): void => {
  const reveal = useEditorStore((state) => (state.reveal?.path === path ? state.reveal : null));
  useEffect(() => {
    const position = reveal ? { lineNumber: reveal.line, column: reveal.column } : null;
    const editor = position ? mounted?.editor : undefined;
    position && editor?.setPosition(position);
    position && editor?.revealPositionInCenterIfOutsideViewport(position);
    position && editor?.focus();
    const flash =
      position && editor
        ? editor.createDecorationsCollection([
            {
              range: {
                startLineNumber: position.lineNumber,
                startColumn: 1,
                endLineNumber: position.lineNumber,
                endColumn: 1,
              },
              options: { isWholeLine: true, className: "reveal-flash" },
            },
          ])
        : null;
    // 페이드(--duration-base)까지 끝난 뒤 지움
    const timer = flash ? setTimeout(() => flash.clear(), REVEAL_FLASH_MS + 400) : undefined;
    return () => {
      clearTimeout(timer);
      flash?.clear();
    };
  }, [mounted, reveal]);
  // 포커스만 요청 (팔레트로 연 파일: 커서 위치는 유지)
  const focusRequest = useEditorStore((state) => (state.focusRequest?.path === path ? state.focusRequest : null));
  useEffect(() => {
    focusRequest && mounted?.editor.focus();
  }, [mounted, focusRequest]);
};
