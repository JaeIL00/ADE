import { useEffect } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { Diagnostic } from "#shared/domain/diagnostics.mts";
import { useDiagnosticsStore } from "../../stores/diagnostics.mts";
import type { MountedEditor } from "../editor/use-gutter.mts";

const NONE: readonly Diagnostic[] = [];
const OWNER = "ts";

/**
 * 진단 → Monaco 마커 (밑줄, TS-02). 재시작으로 흐린 진단은 정보 수준으로 낮춰 표시 (TS-04)
 */
export const useMarkers = (mounted: MountedEditor | null, path: ProjectPath): void => {
  const diagnostics = useDiagnosticsStore((state) => state.files[path] ?? NONE);
  const stale = useDiagnosticsStore((state) => state.stale.has(path));
  useEffect(() => {
    const model = mounted?.editor.getModel();
    const { MarkerSeverity } = mounted?.monaco ?? {};
    model &&
      MarkerSeverity &&
      mounted?.monaco.editor.setModelMarkers(
        model,
        OWNER,
        diagnostics.map((item) => ({
          severity: stale
            ? MarkerSeverity.Info
            : item.severity === "error"
              ? MarkerSeverity.Error
              : MarkerSeverity.Warning,
          message: item.message,
          code: item.code === null ? "" : String(item.code),
          source: "ts",
          startLineNumber: item.startLine,
          startColumn: item.startColumn,
          endLineNumber: item.endLine,
          endColumn: item.endColumn,
        })),
      );
  }, [mounted, diagnostics, stale]);
};
