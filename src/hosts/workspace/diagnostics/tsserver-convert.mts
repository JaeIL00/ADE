import type { Diagnostic } from "#shared/domain/diagnostics.mts";

// tsserver 진단 (줄·offset은 1부터)
export type TsserverDiagnostic = {
  readonly start: { readonly line: number; readonly offset: number };
  readonly end: { readonly line: number; readonly offset: number };
  readonly text: string;
  readonly code?: number;
  readonly category: string;
  readonly reportsUnnecessary?: boolean;
};

const SEVERITY: Readonly<Record<string, Diagnostic["severity"]>> = { error: "error", warning: "warning" };

/** tsserver 진단 → 문제 패널 진단 (오류·경고만, 제안성 미사용 경고 제외) */
export const fromTsserverDiagnostics = (items: readonly TsserverDiagnostic[]): readonly Diagnostic[] =>
  items.flatMap((item) => {
    const severity = SEVERITY[item.category];
    return severity && !(severity === "warning" && item.reportsUnnecessary)
      ? [
          {
            severity,
            message: item.text,
            code: item.code ?? null,
            startLine: item.start.line,
            startColumn: item.start.offset,
            endLine: item.end.line,
            endColumn: item.end.offset,
          },
        ]
      : [];
  });

/**
 * 전체 교체용 change 범위 (이전 본문 끝까지)
 * @returns tsserver change 인자의 시작·끝 위치
 */
export const wholeTextRange = (previous: string) => {
  const lines = previous.split("\n");
  return { line: 1, offset: 1, endLine: lines.length, endOffset: (lines.at(-1)?.length ?? 0) + 1 };
};
