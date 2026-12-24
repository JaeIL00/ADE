import { describe, expect, it } from "vitest";
import type { RiskLevel } from "#shared/domain/agent.mts";
import type { BlockId, ToolUseId, TurnId } from "#shared/domain/brand.mts";
import type { ToolCall } from "#shared/domain/tool.mts";
import type { ChatTool, ChatTurn } from "../../stores/chat.mts";
import {
  isQuestionEntry,
  laneActivityLabel,
  laneSummaryLabel,
  parallelSubagentProgress,
  renderItems,
  splitOpening,
  subagentChildrenView,
  subagentRunsOf,
  summarizeLane,
  toLanes,
} from "./tool-groups.mts";

const tool = (id: string, kind: ToolCall["kind"], risk: RiskLevel, parent: string | null = null): ChatTool => ({
  toolUseId: id as ToolUseId,
  tool:
    kind === "read"
      ? { kind: "read", path: id }
      : kind === "task"
        ? { kind: "task", description: "d", subagentType: "g", prompt: "p" }
        : kind === "askUserQuestion"
          ? { kind: "askUserQuestion", input: {} }
          : { kind: "bash", command: id, description: null, background: false },
  parentToolUseId: parent as ToolUseId | null,
  risk,
  result: null,
});

const turnOf = (tools: readonly ChatTool[], blocks: readonly string[] = []): ChatTurn => ({
  id: "t" as TurnId,
  origin: "user",
  userText: null,
  userAttachments: [],
  userMessageId: null,
  sourceId: null,
  items: [
    ...blocks.map((id) => ({ kind: "block" as const, id: id as BlockId })),
    ...tools.map((entry) => ({ kind: "tool" as const, id: entry.toolUseId })),
  ],
  blocks: Object.fromEntries(blocks.map((id) => [id, { id: id as BlockId, kind: "text" as const, text: "x" }])),
  tools: Object.fromEntries(tools.map((entry) => [entry.toolUseId, entry])),
  pendingThinkingTokens: null,
  end: null,
});

describe("renderItems", () => {
  it("연속 조회 도구 3개 이상은 한 줄로", () => {
    const items = renderItems(
      turnOf([tool("r1", "read", "R0"), tool("r2", "read", "R0"), tool("r3", "read", "R0"), tool("b1", "bash", "R2")]),
    );
    expect(items).toEqual([
      { kind: "reads", ids: ["r1", "r2", "r3"] },
      { kind: "item", item: { kind: "tool", id: "b1" } },
    ]);
  });

  it("2개 이하는 그대로, 다른 도구가 끼면 끊김", () => {
    const items = renderItems(
      turnOf([tool("r1", "read", "R0"), tool("b1", "bash", "R2"), tool("r2", "read", "R0"), tool("r3", "read", "R0")]),
    );
    expect(items.map((entry) => (entry.kind === "item" ? entry.item.id : "group"))).toEqual(["r1", "b1", "r2", "r3"]);
  });

  it("서브에이전트 안의 도구는 최상위에서 빠지고, 서브에이전트 카드는 묶지 않음", () => {
    const items = renderItems(
      turnOf([
        tool("task", "task", "R0"),
        tool("c1", "read", "R0", "task"),
        tool("c2", "read", "R0", "task"),
        tool("c3", "read", "R0", "task"),
      ]),
    );
    expect(items).toEqual([{ kind: "item", item: { kind: "tool", id: "task" } }]);
  });
});

describe("toLanes", () => {
  it("이웃한 도구는 활동 레인 하나로, 본문은 따로 (UX 1)", () => {
    const entries = renderItems(turnOf([tool("a", "bash", "R2"), tool("b", "bash", "R2")], ["x"]));
    expect(toLanes(entries).map((lane) => (lane.kind === "activity" ? lane.entries.length : "text"))).toEqual([
      "text",
      2,
    ]);
  });

  it("질문은 조회 묶음·활동 레인에 넣지 않고 따로 (대화처럼 보이게)", () => {
    const turn = turnOf([
      tool("r1", "read", "R0"),
      tool("q", "askUserQuestion", "R0"),
      tool("r2", "read", "R0"),
      tool("b", "bash", "R2"),
    ]);
    const entries = renderItems(turn);
    expect(entries.every((entry) => entry.kind === "item")).toBe(true);
    const lanes = toLanes(entries, undefined, (entry) => isQuestionEntry(entry, turn.tools));
    expect(lanes.map((lane) => (lane.kind === "activity" ? lane.entries.length : "question"))).toEqual([
      1,
      "question",
      2,
    ]);
  });
});

describe("toLanes (간결히 보기)", () => {
  it("도구 사이 thinking은 같은 레인으로, 도구 없이 thinking만 모이면 풀어 둠", () => {
    const turn: ChatTurn = {
      ...turnOf([tool("a", "bash", "R2"), tool("b", "bash", "R2")]),
      items: [
        { kind: "block", id: "th1" as BlockId },
        { kind: "tool", id: "a" as ToolUseId },
        { kind: "block", id: "th2" as BlockId },
        { kind: "tool", id: "b" as ToolUseId },
        { kind: "block", id: "th3" as BlockId },
        { kind: "block", id: "txt" as BlockId },
        { kind: "block", id: "th4" as BlockId },
      ],
    };
    const thinking = new Set(["th1", "th2", "th3", "th4"]);
    const lanes = toLanes(renderItems(turn), (entry) => entry.kind === "item" && thinking.has(entry.item.id));
    expect(lanes.map((lane) => (lane.kind === "activity" ? lane.entries.length : "single"))).toEqual([
      5,
      "single",
      "single",
    ]);
    const first = lanes[0];
    const summary = summarizeLane(first?.kind === "activity" ? first.entries : [], turn.tools);
    expect(laneSummaryLabel(summary)).toBe("도구 2개 · 명령 2 · 생각 3");
  });
});

// 도구가 수천 개인 턴도 항목 수에 선형 (항목마다 묶음 전체를 복사하면 제곱)
describe("긴 턴", () => {
  it("연속 조회 2만 개는 한 묶음, 실행 2만 개는 한 레인으로 빠르게", () => {
    const count = 20_000;
    const reads = turnOf(Array.from({ length: count }, (_, index) => tool(`r${index}`, "read", "R0")));
    const runs = turnOf(Array.from({ length: count }, (_, index) => tool(`b${index}`, "bash", "R2")));
    const started = performance.now();
    const grouped = renderItems(reads);
    const lanes = toLanes(renderItems(runs));
    expect(grouped).toHaveLength(1);
    expect(grouped[0]).toMatchObject({ kind: "reads" });
    expect(lanes).toHaveLength(1);
    expect(lanes[0]?.kind === "activity" && lanes[0].entries.length).toBe(count);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe("summarizeLane (간결히 보기)", () => {
  const done = (entry: ChatTool, isError = false): ChatTool => ({ ...entry, result: { text: "", isError } });

  it("종류별 개수, 조회 묶음은 도구마다 셈", () => {
    const turn = turnOf([
      done(tool("r1", "read", "R0")),
      done(tool("r2", "read", "R0")),
      done(tool("r3", "read", "R0")),
      done(tool("b1", "bash", "R2")),
    ]);
    const summary = summarizeLane(renderItems(turn), turn.tools);
    expect(summary).toMatchObject({ total: 4, commands: 1, reads: 3, edits: 0, others: 0 });
    expect(laneSummaryLabel(summary)).toBe("도구 4개 · 명령 1 · 조회 3");
  });

  it("실패·진행 중 도구는 따로", () => {
    const turn = turnOf([done(tool("b1", "bash", "R2"), true), tool("b2", "bash", "R2")]);
    const summary = summarizeLane(renderItems(turn), turn.tools);
    expect(summary.failed.map((entry) => entry.toolUseId)).toEqual(["b1"]);
    expect(summary.running.map((entry) => entry.toolUseId)).toEqual(["b2"]);
  });

  it("그룹 이름은 지금 하는 일: 승인 대기 > 생각 중 > 최근 진행 중 도구, 쉬면 null", () => {
    const read = tool("src/a.ts", "read", "R0");
    const bash = {
      ...tool("b1", "bash", "R2"),
      tool: { kind: "bash", command: "npm test", description: "테스트 실행", background: false },
    } as ChatTool;
    expect(laneActivityLabel([], [], false)).toBeNull();
    expect(laneActivityLabel([read], [], false)).toBe("읽기 src/a.ts");
    expect(laneActivityLabel([read, bash], [], false)).toBe("테스트 실행 외 1개");
    expect(laneActivityLabel([], [], true)).toBe("생각 중");
    expect(laneActivityLabel([bash], ["b1"], true)).toBe("승인 대기 · 테스트 실행");
  });
});

describe("병렬 서브에이전트", () => {
  const done = (entry: ChatTool): ChatTool => ({ ...entry, result: { isError: false, text: "끝" } });

  it("이웃한 서브에이전트 2개 이상이면 시작 위치에 개수·완료 수", () => {
    const turn = turnOf([
      tool("b1", "bash", "R2"),
      done(tool("a1", "task", "R1")),
      tool("a2", "task", "R1"),
      tool("a3", "task", "R1"),
    ]);
    const runs = subagentRunsOf(renderItems(turn), turn.tools);
    expect([...runs]).toEqual([[1, { total: 3, done: 1 }]]);
  });

  it("하나뿐이거나 다른 도구가 끼면 묶지 않음", () => {
    const turn = turnOf([tool("a1", "task", "R1"), tool("b1", "bash", "R2"), tool("a2", "task", "R1")]);
    expect(subagentRunsOf(renderItems(turn), turn.tools).size).toBe(0);
  });

  it("입력창 진행: 최상위 서브에이전트가 2개 이상 돌 때만, 다 끝나면 없음", () => {
    const running = turnOf([done(tool("a1", "task", "R1")), tool("a2", "task", "R1"), tool("c1", "read", "R0", "a2")]);
    expect(parallelSubagentProgress(running.tools)).toBe("서브에이전트 실행 중 · 2개 중 1개 완료");
    expect(parallelSubagentProgress(turnOf([tool("a1", "task", "R1")]).tools)).toBeNull();
    expect(
      parallelSubagentProgress(turnOf([done(tool("a1", "task", "R1")), done(tool("a2", "task", "R1"))]).tools),
    ).toBeNull();
  });
});

describe("subagentChildrenView (목업 05-06)", () => {
  const children = [1, 2, 3, 4, 5, 6, 7];
  it("실행 중엔 최근 5개와 접힌 수, 끝나면 모두 접음, 펼치면 전부", () => {
    expect(subagentChildrenView(children, false, false, 5)).toEqual({ shown: [3, 4, 5, 6, 7], hidden: 2 });
    expect(subagentChildrenView(children, false, true, 5)).toEqual({ shown: [], hidden: 7 });
    expect(subagentChildrenView(children, true, true, 5)).toEqual({ shown: children, hidden: 0 });
    expect(subagentChildrenView([1, 2], false, false, 5)).toEqual({ shown: [1, 2], hidden: 0 });
  });
});

describe("splitOpening", () => {
  const message = (id: string) => ({ kind: "message" as const, id, text: id, attachments: [] });
  const block = { kind: "block" as const, id: "b1" as BlockId };
  const split = (items: ChatTurn["items"]) => {
    const { opening, answer } = splitOpening(toLanes(renderItems({ items, tools: {} })));
    return [opening.length, answer.length];
  };

  it("함께 시작한 메시지만 앞으로, 응답 중에 끼어든 메시지는 제자리", () => {
    expect(split([message("m2"), message("m3"), block, message("m4")])).toEqual([2, 2]);
    expect(split([message("m2")])).toEqual([1, 0]);
    expect(split([block])).toEqual([0, 1]);
  });
});
