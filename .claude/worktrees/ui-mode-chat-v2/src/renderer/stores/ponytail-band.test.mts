import { describe, expect, it } from "vitest";
import type { AgentEvent } from "#shared/domain/agent.mts";
import type { ToolCall } from "#shared/domain/tool.mts";
import { initialBand, nextBand } from "./ponytail-band.mts";

const tools: Record<string, ToolCall> = {
  t1: { kind: "bash", command: "npm test", description: null, background: false } as ToolCall,
  e1: { kind: "edit", path: "src/a.mts", oldString: "a", newString: "b", replaceAll: false },
  w1: { kind: "write", path: "README.md", content: "x" },
};
const toolOf = (id: string): ToolCall | null => tools[id] ?? null;
const result = (toolUseId: string, isError: boolean, text = ""): AgentEvent =>
  ({ type: "tool.result", toolUseId, result: { isError, text } }) as AgentEvent;

describe("nextBand (PT-15·16)", () => {
  it("턴 끝마다 비용·턴·시간·토큰을 더함", () => {
    const end = {
      type: "turn.end",
      costUsd: 0.5,
      durationMs: 2_000,
      usage: { inputTokens: 10, outputTokens: 4, cacheReadTokens: 1, cacheCreationTokens: 2 },
    } as AgentEvent;
    const band = nextBand(nextBand(initialBand, end, toolOf), end, toolOf);
    expect(band).toMatchObject({ spent: 1, turns: 2, turnCosts: [0.5, 0.5], busyMs: 4_000 });
    expect(band.tokens).toEqual({ input: 20, output: 8, cacheRead: 2, cacheWrite: 4 });
  });

  it("테스트 명령 결과 → 통과·실패, 그 뒤 코드 편집 → 낡음 (문서 편집·다른 이벤트는 그대로)", () => {
    const passed = nextBand(
      initialBand,
      result("t1", false, " Test Files  3 passed (3)\n      Tests  12 passed (12)"),
      toolOf,
    );
    expect(passed.tests).toEqual({ state: "pass", passed: 12, failed: undefined });
    expect(nextBand(passed, result("w1", false), toolOf)).toBe(passed);
    expect(nextBand(passed, result("e1", false), toolOf).tests.state).toBe("stale");
    expect(nextBand(initialBand, result("e1", false), toolOf)).toBe(initialBand);
    expect(nextBand(initialBand, result("t1", true, "3 failed"), toolOf).tests).toMatchObject({
      state: "fail",
      failed: 3,
    });
    expect(nextBand(initialBand, { type: "ponytail.level", level: "ultra" }, toolOf).level).toBe("ultra");
    const metrics = {
      type: "ponytail.metrics",
      reused: 1,
      created: 2,
      dupes: [],
      openCallers: ["src/a.ts:3"],
    } as const;
    expect(nextBand(initialBand, metrics, toolOf)).toMatchObject({
      reused: 1,
      created: 2,
      openCallers: ["src/a.ts:3"],
    });
  });
});
