import { describe, expect, it } from "vitest";
import { fromLspDiagnostics, fromLspLocations } from "./lsp-convert.mts";

const range = { start: { line: 0, character: 6 }, end: { line: 0, character: 7 } };

describe("fromLspDiagnostics", () => {
  it("오류·경고만, 1부터 세는 위치, 제안성 Unnecessary 경고와 정보·힌트 제외", () => {
    expect(
      fromLspDiagnostics([
        { range, severity: 1, code: 2322, message: "type" },
        { range, severity: 2, message: "warn" },
        { range, severity: 2, tags: [1], message: "unused" },
        { range, severity: 4, tags: [1], message: "hint" },
        { range, severity: 3, message: "info" },
        { range, severity: 1, tags: [1], message: "unused but error" },
      ]).map((item) => [item.severity, item.message]),
    ).toEqual([
      ["error", "type"],
      ["warning", "warn"],
      ["error", "unused but error"],
    ]);
  });

  it("severity 없으면 오류로, code 없으면 null", () => {
    expect(fromLspDiagnostics([{ range, message: "m" }])).toEqual([
      { severity: "error", message: "m", code: null, startLine: 1, startColumn: 7, endLine: 1, endColumn: 8 },
    ]);
  });
});

describe("fromLspLocations", () => {
  const start = { line: 2, character: 13 };
  it("Location·LocationLink·하나·null 모두 1부터 프로젝트 경로로, 프로젝트 밖은 뺌", () => {
    expect(fromLspLocations("/p", { uri: "file:///p/src/a.ts", range: { start } })).toEqual([
      { path: "src/a.ts", line: 3, column: 14 },
    ]);
    expect(
      fromLspLocations("/p", [
        { targetUri: "file:///p/b.ts", targetSelectionRange: { start } },
        { uri: "file:///usr/lib/lib.d.ts", range: { start } },
      ]),
    ).toEqual([{ path: "b.ts", line: 3, column: 14 }]);
    expect(fromLspLocations("/p", null)).toEqual([]);
  });
});
