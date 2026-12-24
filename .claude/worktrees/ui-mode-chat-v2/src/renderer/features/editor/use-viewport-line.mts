import { useEffect } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { useEditorViewportStore } from "../../stores/editor-viewport.mts";
import type { MountedEditor } from "./use-gutter.mts";

/**
 * 편집기 맨 위 줄 → 보이는 영역 스토어 (마크다운 분할 보기의 미리보기 스크롤 동기화)
 * @param enabled - 마크다운 파일일 때만 (다른 파일은 스크롤마다 알릴 필요 없음)
 */
export const useViewportLine = (mounted: MountedEditor | null, path: ProjectPath, enabled: boolean): void => {
  const update = useEditorViewportStore((state) => state.update);
  useEffect(() => {
    const editor = enabled ? mounted?.editor : undefined;
    const report = (): void => {
      const first = editor?.getVisibleRanges()[0]?.startLineNumber ?? 1;
      const lineTop = editor?.getTopForLineNumber(first) ?? 0;
      // 줄바꿈된 줄도 다음 줄 위치로 높이를 재서 줄 안 비율을 구함
      const height = Math.max(1, (editor?.getTopForLineNumber(first + 1) ?? lineTop + 1) - lineTop);
      const offset = (editor?.getScrollTop() ?? 0) - lineTop;
      editor &&
        update({
          path,
          topLine: first + Math.max(0, offset) / height,
          lineCount: editor.getModel()?.getLineCount() ?? 1,
        });
    };
    report();
    const scrolled = editor?.onDidScrollChange(report);
    const changed = editor?.onDidChangeModelContent(report);
    return () => {
      scrolled?.dispose();
      changed?.dispose();
    };
  }, [mounted, path, enabled, update]);
};
