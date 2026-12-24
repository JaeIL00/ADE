import type { Diagnostic } from "#shared/domain/diagnostics.mts";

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
