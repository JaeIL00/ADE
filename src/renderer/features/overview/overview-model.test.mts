import { describe, expect, it } from "vitest";
import type { ToolUseId, TurnId } from "#shared/domain/brand.mts";
import type { ToolCall } from "#shared/domain/tool.mts";
import type { ChatTool, ChatTurn } from "../../stores/chat.mts";
import { outputsOf, sortOutputs } from "./overview-model.mts";

const tool = (id: string, call: ToolCall, isError = false, parent: string | null = null): ChatTool => ({
  toolUseId: id as ToolUseId,
  tool: call,
  parentToolUseId: parent as ToolUseId | null,
  risk: "R1",
  result: { isError, text: "" },
});

const turnOf = (id: string, tools: readonly ChatTool[]): ChatTurn => ({
  id: id as TurnId,
  origin: "user",
  userText: "hi",
  userAttachments: [],
  userMessageId: null,
  sourceId: null,
  items: tools.map((entry) => ({ kind: "tool", id: entry.toolUseId })),
  blocks: {},
  tools: Object.fromEntries(tools.map((entry) => [entry.toolUseId, entry])),
  pendingThinkingTokens: null,
  end: null,
});

const write = (path: string): ToolCall => ({ kind: "write", path, content: "" });
const edit = (path: string): ToolCall => ({ kind: "edit", path, oldString: "", newString: "", replaceAll: false });

describe("개요 패널 모델", () => {
  it("결과물: 성공한 Write·Edit만, 경로당 하나, 최근 순, 한 번 쓴 파일은 만듦", () => {
    const turns = [
      turnOf("t1", [
        tool("1", write("/p/docs/report.html")),
        tool("2", edit("/p/src/a.ts")),
        tool("3", write("/p/fail.ts"), true),
        tool("4", write("/p/sub.ts"), false, "parent"),
      ]),
      turnOf("t2", [tool("5", edit("/p/docs/report.html")), tool("6", write("/tmp/out/plan.md"))]),
    ];
    const outputs = outputsOf(turns, "/p");
    expect(outputs.map((output) => [output.name, output.dir, output.kind, output.path])).toEqual([
      ["plan.md", "/tmp/out", "created", null],
      ["report.html", "docs", "created", "docs/report.html"],
      ["a.ts", "src", "edited", "src/a.ts"],
    ]);
    expect(sortOutputs(outputs).map((output) => output.name)).toEqual(["report.html", "plan.md", "a.ts"]);
  });
});
