import { useEffect } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { useEditorStore } from "../../stores/editor.mts";
import type { MountedEditor } from "./use-gutter.mts";

/**
 * 커서 줄 → 에디터 스토어 (상태 바 작성자 표시)
 */
export const useCursorLine = (mounted: MountedEditor | null, path: ProjectPath): void => {
  const dispatch = useEditorStore((state) => state.dispatch);
  useEffect(() => {
    const report = (line: number | undefined): void => {
      line !== undefined && dispatch({ type: "cursor", path, line });
    };
    report(mounted?.editor.getPosition()?.lineNumber);
    const listener = mounted?.editor.onDidChangeCursorPosition((event) => report(event.position.lineNumber));
    return () => listener?.dispose();
  }, [mounted, path, dispatch]);
};
