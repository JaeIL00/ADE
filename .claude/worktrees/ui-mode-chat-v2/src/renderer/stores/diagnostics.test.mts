import { describe, expect, it } from "vitest";
import type { Diagnostic, DiagnosticsBatch, TsServerInfo } from "#shared/domain/diagnostics.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";
import {
  type DiagnosticsAction,
  type DiagnosticsState,
  countDiagnostics,
  descendantSeverity,
  problemCountText,
  severityCount,
  diagnosticsReducer,
  initialDiagnostics,
  sortedProblems,
} from "./diagnostics.mts";

const server: TsServerInfo = { kind: "lsp", version: "7.0.2", pid: 1 };
const diag = (severity: Diagnostic["severity"], startLine = 1): Diagnostic => ({
  severity,
  message: severity,
  code: null,
  startLine,
  startColumn: 1,
  endLine: startLine,
  endColumn: 2,
});
const batch = (path: string, diagnostics: readonly Diagnostic[]): DiagnosticsAction => ({
  type: "batch",
  batch: { path: path as ProjectPath, diagnostics } satisfies DiagnosticsBatch,
});
const apply = (state: DiagnosticsState, ...actions: DiagnosticsAction[]): DiagnosticsState =>
  actions.reduce(diagnosticsReducer, state);

describe("diagnosticsReducer", () => {
  it("배치는 파일 진단을 교체하고, 빈 배치는 파일을 지움", () => {
    const state = apply(initialDiagnostics, batch("a.ts", [diag("error")]), batch("b.ts", [diag("warning")]));
    expect(Object.keys(state.files)).toEqual(["a.ts", "b.ts"]);
    expect(Object.keys(apply(state, batch("a.ts", [])).files)).toEqual(["b.ts"]);
  });

  it("재시작하면 기존 진단은 흐림, 새 배치가 온 파일만 교체되며 흐림 해제 (TS-04)", () => {
    const loaded = apply(
      initialDiagnostics,
      { type: "status", status: { state: "ready", server } },
      batch("a.ts", [diag("error")]),
      batch("b.ts", [diag("error")]),
    );
    const restarting = apply(loaded, { type: "status", status: { state: "restarting", server } });
    expect([...restarting.stale]).toEqual(["a.ts", "b.ts"]);
    expect(restarting.files["a.ts"]).toHaveLength(1);
    const replaced = apply(
      restarting,
      { type: "status", status: { state: "ready", server: { ...server, pid: 2 } } },
      batch("a.ts", []),
    );
    expect([...replaced.stale]).toEqual(["b.ts"]);
    expect(Object.keys(replaced.files)).toEqual(["b.ts"]);
  });

  it("크래시는 흐림, 서버 꺼짐·사용 불가는 비움", () => {
    const loaded = apply(initialDiagnostics, batch("a.ts", [diag("error")]));
    expect([...apply(loaded, { type: "status", status: { state: "crashed", server, message: "x" } }).stale]).toEqual([
      "a.ts",
    ]);
    expect(apply(loaded, { type: "status", status: { state: "off" } }).files).toEqual({});
    expect(apply(loaded, { type: "status", status: { state: "unavailable", reason: "noTsconfig" } }).files).toEqual({});
  });
});

describe("countDiagnostics · sortedProblems", () => {
  const files = { "z.ts": [diag("error", 5), diag("error", 2)], "a.ts": [diag("warning")], "m.ts": [diag("error")] };

  it("오류·경고 합계", () => {
    expect(countDiagnostics(files)).toEqual({ errors: 3, warnings: 1 });
  });

  it("오류 있는 파일 먼저 경로순, 파일 안은 줄순", () => {
    const sorted = sortedProblems(files);
    expect(sorted.map((entry) => entry.path)).toEqual(["m.ts", "z.ts", "a.ts"]);
    expect(sorted[1]?.diagnostics.map((item) => item.startLine)).toEqual([2, 5]);
  });
});

describe("문제 개수 글·파일별 개수", () => {
  it("0인 쪽은 생략, 둘 다 0이면 문제 없음", () => {
    expect(problemCountText({ errors: 2, warnings: 0 })).toBe("오류 2");
    expect(problemCountText({ errors: 0, warnings: 3 })).toBe("경고 3");
    expect(problemCountText({ errors: 1, warnings: 3 })).toBe("오류 1 · 경고 3");
    expect(problemCountText({ errors: 0, warnings: 0 })).toBe("문제 없음");
  });

  it("심각도별 개수 (진단이 없는 파일은 0)", () => {
    const items = [
      { severity: "error" },
      { severity: "warning" },
      { severity: "error" },
    ] as unknown as readonly Diagnostic[];
    expect(severityCount(items, "error")).toBe(2);
    expect(severityCount(items, "warning")).toBe(1);
    expect(severityCount(undefined, "error")).toBe(0);
  });
});

describe("descendantSeverity (탐색기 폴더 행)", () => {
  const error = [{ severity: "error" }] as unknown as readonly Diagnostic[];
  const warning = [{ severity: "warning" }] as unknown as readonly Diagnostic[];

  it("폴더 안 파일의 가장 강한 문제, 이름만 비슷한 형제 폴더는 제외", () => {
    expect(descendantSeverity({ "src/a.ts": warning, "src/deep/b.ts": error }, "src")).toBe("error");
    expect(descendantSeverity({ "src/a.ts": warning }, "src")).toBe("warning");
    expect(descendantSeverity({ "srcx/a.ts": error }, "src")).toBeNull();
    expect(descendantSeverity({}, "src")).toBeNull();
  });
});
