import { fileURLToPath } from "node:url";
import type { Definition, Diagnostic } from "#shared/domain/diagnostics.mts";
import { projectPathOf } from "./provider.mts";

// LSP Diagnostic (0부터 세는 줄·열)
export type LspDiagnostic = {
  readonly range: {
    readonly start: { readonly line: number; readonly character: number };
    readonly end: { readonly line: number; readonly character: number };
  };
  readonly severity?: number;
  readonly code?: string | number;
  readonly message: string;
  readonly tags?: readonly number[];
};

const SEVERITY: Readonly<Record<number, Diagnostic["severity"]>> = { 1: "error", 2: "warning" };
// DiagnosticTag.Unnecessary: 미사용 변수 흐림 표시용 제안 (S10 메모: 문제 패널에서 제외)
const UNNECESSARY = 1;

/**
 * LSP 진단 → 문제 패널 진단 (오류·경고만, 제안성 Unnecessary 경고 제외)
 */
export const fromLspDiagnostics = (items: readonly LspDiagnostic[]): readonly Diagnostic[] =>
  items.flatMap((item) => {
    const severity = SEVERITY[item.severity ?? 1];
    const suggestion = severity !== "error" && (item.tags ?? []).includes(UNNECESSARY);
    return severity && !suggestion
      ? [
          {
            severity,
            message: item.message,
            code: item.code ?? null,
            startLine: item.range.start.line + 1,
            startColumn: item.range.start.character + 1,
            endLine: item.range.end.line + 1,
            endColumn: item.range.end.character + 1,
          },
        ]
      : [];
  });

type LspPosition = { readonly line: number; readonly character: number };
// Location 또는 LocationLink (서버가 고름)
type LspLocation = {
  readonly uri?: string;
  readonly range?: { readonly start: LspPosition };
  readonly targetUri?: string;
  readonly targetSelectionRange?: { readonly start: LspPosition };
};

/**
 * textDocument/definition 결과(하나·목록·null) → 정의 위치 (1부터, 프로젝트 안만)
 */
export const fromLspLocations = (root: string, result: unknown): readonly Definition[] =>
  (result === null || result === undefined ? [] : Array.isArray(result) ? result : [result]).flatMap(
    (item: LspLocation) => {
      const uri = item.targetUri ?? item.uri;
      const start = (item.targetSelectionRange ?? item.range)?.start;
      const path = uri?.startsWith("file:") ? projectPathOf(root, fileURLToPath(uri)) : null;
      return path && start ? [{ path, line: start.line + 1, column: start.character + 1 }] : [];
    },
  );
