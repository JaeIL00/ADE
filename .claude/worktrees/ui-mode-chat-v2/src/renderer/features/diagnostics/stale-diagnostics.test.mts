import { describe, expect, it } from "vitest";
import type { ToolUseId, TurnId } from "#shared/domain/brand.mts";
import type { Diagnostic } from "#shared/domain/diagnostics.mts";
import type { ChatTurn } from "../../stores/chat.mts";
import { timeoutStaleOf, tscMismatchOf } from "./stale-diagnostics.mts";

const STALE_AFTER_MS = 30_000;

const turn = (id: string, command: string, output: string, isError = false): ChatTurn =>
  ({
    id: id as TurnId,
    items: [{ kind: "tool", id: id as ToolUseId }],
    tools: {
      [id]: {
        toolUseId: id as ToolUseId,
        tool: { kind: "bash", command, description: null, background: false },
        parentToolUseId: null,
        risk: "R2",
        result: { isError, text: output },
      },
    },
  }) as unknown as ChatTurn;
const error = { severity: "error", message: "x", code: 2322, startLine: 1, startColumn: 1 } as unknown as Diagnostic;
const ready = { state: "ready", server: { version: "5.6", kind: "tsserver" } } as never;

describe("tscMismatchOf (TS-06)", () => {
  it("가장 최근 tsc가 에디터보다 오류가 적을 때만, 닫았거나 서버가 준비 전이면 아님", () => {
    const files = { "a.ts": [error, error], "b.ts": [error] };
    const turns = [
      turn("t1", "npx tsc", "Found 5 errors"),
      turn("t2", "npm test", "ok"),
      turn("t3", "npx tsc --noEmit", ""),
    ];
    expect(tscMismatchOf(turns, files, ready, new Set())).toEqual({ toolUseId: "t3", tsc: 0, editor: 3 });
    expect(tscMismatchOf(turns, files, ready, new Set(["t3"]))).toBeNull();
    expect(tscMismatchOf(turns, files, { state: "restarting", server: null }, new Set())).toBeNull();
    // tsc가 더 많으면 정상 (에디터는 연 파일만 진단)
    expect(tscMismatchOf([turn("t1", "npx tsc", "Found 9 errors")], files, ready, new Set())).toBeNull();
    expect(tscMismatchOf([turn("t1", "npm test", "")], files, ready, new Set())).toBeNull();
  });
});

describe("timeoutStaleOf (TS-06)", () => {
  it("Claude가 고친 뒤 기준 시간 동안 진단이 갱신되지 않은, 지금 진단을 보이는 파일만", () => {
    const files = { "a.ts": [error], "b.ts": [error] };
    const edits = { "a.ts": 1_000, "b.ts": 1_000, "c.ts": 1_000 };
    const later = 1_000 + STALE_AFTER_MS;
    // b는 수정 뒤 갱신됨, c는 진단이 없음
    expect(timeoutStaleOf(edits, { "a.ts": 500, "b.ts": 2_000 }, files, ready, later, STALE_AFTER_MS)).toEqual({
      key: "timeout:1000",
      paths: ["a.ts"],
    });
    expect(timeoutStaleOf(edits, { "a.ts": 500 }, files, ready, later - 1, STALE_AFTER_MS)).toBeNull();
    expect(timeoutStaleOf(edits, {}, files, { state: "starting" }, later, STALE_AFTER_MS)).toBeNull();
  });
});
