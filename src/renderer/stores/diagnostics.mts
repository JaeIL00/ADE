import { createScoped } from "./scope.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { Diagnostic, DiagnosticsBatch, TsStatus } from "#shared/domain/diagnostics.mts";

export type DiagnosticsState = {
  readonly status: TsStatus;
  // 파일 → 진단 (빈 목록인 파일은 두지 않음)
  readonly files: Readonly<Record<string, readonly Diagnostic[]>>;
  // 재시작·크래시 뒤 아직 새 배치를 받지 못한 파일 (흐리게 표시, TS-04)
  readonly stale: ReadonlySet<string>;
  // 파일별 마지막 진단 배치 시각 (Claude 수정 뒤 갱신되지 않는지 판단, TS-06)
  readonly updatedAt: Readonly<Record<string, number>>;
};

export type DiagnosticsAction =
  | { readonly type: "status"; readonly status: TsStatus }
  | { readonly type: "batch"; readonly batch: DiagnosticsBatch; readonly at?: number }
  | { readonly type: "reset" };

export const initialDiagnostics: DiagnosticsState = {
  status: { state: "off" },
  files: {},
  stale: new Set(),
  updatedAt: {},
};

const without = <T,>(record: Readonly<Record<string, T>>, key: string): Readonly<Record<string, T>> =>
  Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));

/**
 * 진단 상태 전이 (순수 함수)
 * 재시작·크래시 → 기존 진단 전부 흐림, 파일별 새 배치가 오면 그 파일만 교체, 서버가 꺼지면 비움
 */
export const diagnosticsReducer = (state: DiagnosticsState, action: DiagnosticsAction): DiagnosticsState => {
  switch (action.type) {
    case "status": {
      const dim = action.status.state === "restarting" || action.status.state === "crashed";
      const clear = action.status.state === "off" || action.status.state === "unavailable";
      return clear
        ? { ...initialDiagnostics, status: action.status }
        : { ...state, status: action.status, stale: dim ? new Set(Object.keys(state.files)) : state.stale };
    }
    case "batch": {
      const { path, diagnostics } = action.batch;
      const stale = new Set([...state.stale].filter((name) => name !== path));
      return {
        ...state,
        files: diagnostics.length > 0 ? { ...state.files, [path]: diagnostics } : without(state.files, path),
        stale,
        updatedAt: action.at === undefined ? state.updatedAt : { ...state.updatedAt, [path]: action.at },
      };
    }
    case "reset":
      return initialDiagnostics;
    default:
      return state;
  }
};

// 오류·경고 합계 (상태 바·문제 패널 헤더)
export const countDiagnostics = (
  files: DiagnosticsState["files"],
): { readonly errors: number; readonly warnings: number } =>
  Object.values(files)
    .flat()
    .reduce(
      (acc, item) =>
        item.severity === "error" ? { ...acc, errors: acc.errors + 1 } : { ...acc, warnings: acc.warnings + 1 },
      { errors: 0, warnings: 0 },
    );

// 오류·경고 수 글 (0인 쪽은 생략, 변경 줄 수·결과물 개수와 같은 규칙): "오류 2", "오류 1 · 경고 3", 둘 다 0이면 "문제 없음"
export const problemCountText = (counts: { readonly errors: number; readonly warnings: number }): string =>
  [
    ...(counts.errors > 0 ? [`오류 ${counts.errors}`] : []),
    ...(counts.warnings > 0 ? [`경고 ${counts.warnings}`] : []),
  ].join(" · ") || "문제 없음";

// 한 파일의 심각도별 진단 수 (탐색기 행 표시용, 숫자라 선택자 결과가 안정적)
export const severityCount = (
  diagnostics: readonly Diagnostic[] | undefined,
  severity: Diagnostic["severity"],
): number => diagnostics?.filter((item) => item.severity === severity).length ?? 0;

// 폴더 안 파일들의 가장 강한 문제 (탐색기 폴더 행: 접어도 어디가 깨졌는지 보이게), 없으면 null
export const descendantSeverity = (files: DiagnosticsState["files"], dir: string): Diagnostic["severity"] | null => {
  const inside = Object.entries(files)
    .filter(([path]) => path.startsWith(`${dir}/`))
    .flatMap(([, diagnostics]) => diagnostics);
  return inside.some((item) => item.severity === "error")
    ? "error"
    : inside.some((item) => item.severity === "warning")
      ? "warning"
      : null;
};

// 문제 패널 정렬: 오류가 있는 파일 먼저, 그다음 경로순. 파일 안은 줄순
export const sortedProblems = (
  files: DiagnosticsState["files"],
): readonly { readonly path: ProjectPath; readonly diagnostics: readonly Diagnostic[] }[] =>
  Object.entries(files)
    .map(([path, diagnostics]) => ({
      path: path as ProjectPath,
      diagnostics: [...diagnostics].sort((a, b) => a.startLine - b.startLine || a.startColumn - b.startColumn),
    }))
    .sort((a, b) => {
      const errorsFirst =
        Number(b.diagnostics.some((item) => item.severity === "error")) -
        Number(a.diagnostics.some((item) => item.severity === "error"));
      return errorsFirst || a.path.localeCompare(b.path);
    });

type DiagnosticsStore = DiagnosticsState & { readonly dispatch: (action: DiagnosticsAction) => void };

export const useDiagnosticsStore = createScoped<DiagnosticsStore>()((set) => ({
  ...initialDiagnostics,
  dispatch: (action) => set((state) => diagnosticsReducer(state, action)),
}));
