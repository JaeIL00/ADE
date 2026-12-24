import { useEffect } from "react";
import type * as MonacoApi from "monaco-editor/editor/editor.api";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { LineRange } from "#shared/domain/attachment.mts";
import { useEditorStore } from "../../stores/editor.mts";
import type { MountedEditor } from "./use-gutter.mts";
import { lastLineOf } from "./use-selection-to-chat.mts";

/**
 * 드래그로 선택한 줄 (보고 있는 파일과 함께 보냄)
 * @returns 빈 선택(커서만 깜박임)이면 null — 파일만 담김
 */
export const focusOf = (selection: MonacoApi.IRange): LineRange | null =>
  selection.startLineNumber === selection.endLineNumber && selection.startColumn === selection.endColumn
    ? null
    : { startLine: selection.startLineNumber, endLine: lastLineOf(selection) };

/**
 * 커서 줄·선택 → 에디터 스토어 (상태 바 작성자 표시, 보고 있는 파일의 줄)
 */
export const useCursorLine = (mounted: MountedEditor | null, path: ProjectPath): void => {
  const dispatch = useEditorStore((state) => state.dispatch);
  useEffect(() => {
    const report = (selection: MonacoApi.Selection | null | undefined): void => {
      selection && dispatch({ type: "cursor", path, line: selection.positionLineNumber, focus: focusOf(selection) });
    };
    report(mounted?.editor.getSelection());
    const listener = mounted?.editor.onDidChangeCursorSelection((event) => report(event.selection));
    return () => listener?.dispose();
  }, [mounted, path, dispatch]);
};
