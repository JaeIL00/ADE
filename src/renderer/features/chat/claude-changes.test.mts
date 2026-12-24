import { describe, expect, it } from "vitest";
import type { AgentEvent } from "#shared/domain/agent.mts";
import type { ProjectPath, ToolUseId, TurnId } from "#shared/domain/brand.mts";
import { type ChangeTracker, changedByClaude, initialTracker, trackChange } from "./claude-changes.mts";

const ROOT = "/p/app";
const turn = "t1" as TurnId;
const id = (value: string) => value as ToolUseId;

const start = (toolUseId: string, path: string): AgentEvent => ({
  type: "tool.start",
  turnId: turn,
  toolUseId: id(toolUseId),
  tool: { kind: "write", path, content: "x" },
  risk: "R1",
});
const result = (toolUseId: string, isError = false): AgentEvent => ({
  type: "tool.result",
  toolUseId: id(toolUseId),
  result: { text: "", isError },
});

// 이벤트를 차례로 적용해 연 경로 목록을 모음 (key: diff로 연 것 open, 계획 파일로 연 것 plan)
const run = (events: readonly AgentEvent[], key: "open" | "plan" = "open"): readonly (string | null)[] =>
  events
    .reduce<{ readonly tracker: ChangeTracker; readonly opened: readonly (string | null)[] }>(
      (acc, event) => {
        const step = trackChange(acc.tracker, event, ROOT);
        return { tracker: step.tracker, opened: [...acc.opened, step[key]] };
      },
      { tracker: initialTracker, opened: [] },
    )
    .opened.filter((path) => path !== null);

describe("trackChange (DS 10.1 검토 패널 자동 펼침)", () => {
  it("턴의 첫 성공 편집만 연다", () => {
    expect(run([start("a", `${ROOT}/src/a.ts`), result("a"), start("b", `${ROOT}/b.ts`), result("b")])).toEqual([
      "src/a.ts",
    ]);
  });

  it("실패한 편집·프로젝트 밖 파일은 열지 않는다", () => {
    expect(run([start("a", `${ROOT}/a.ts`), result("a", true), start("b", "/tmp/x.ts"), result("b")])).toEqual([]);
  });

  it("새 턴이 시작되면 다시 연다", () => {
    const newTurn: AgentEvent = { type: "turn.start", turnId: "t2" as TurnId, origin: "user" };
    expect(run([start("a", `${ROOT}/a.ts`), result("a"), newTurn, start("b", `${ROOT}/b.ts`), result("b")])).toEqual([
      "a.ts",
      "b.ts",
    ]);
  });

  it("계획 파일은 diff 대신 매번 파일로 열고, 턴의 첫 변경으로 치지 않는다", () => {
    const events = [
      start("p1", `${ROOT}/.claude/plans/quiet-fox.md`),
      result("p1"),
      start("p2", `${ROOT}/.claude/plans/quiet-fox.md`),
      result("p2"),
      start("p3", `${ROOT}/.claude/plans/quiet-fox.md`),
      result("p3", true),
      start("a", `${ROOT}/a.ts`),
      result("a"),
    ];
    expect(run(events, "plan")).toEqual([".claude/plans/quiet-fox.md", ".claude/plans/quiet-fox.md"]);
    expect(run(events)).toEqual(["a.ts"]);
  });
});

describe("changedByClaude", () => {
  it("최근 턴의 편집·작성 도구가 이 경로를 바꿨는지 (읽기·프로젝트 밖은 아님)", () => {
    const edit = { tool: { kind: "edit", path: "/proj/src/a.ts", oldString: "", newString: "" } } as never;
    const read = { tool: { kind: "read", path: "/proj/src/b.ts" } } as never;
    expect(changedByClaude([edit, read], "/proj", "src/a.ts" as ProjectPath)).toBe(true);
    expect(changedByClaude([edit, read], "/proj", "src/b.ts" as ProjectPath)).toBe(false);
  });
});
