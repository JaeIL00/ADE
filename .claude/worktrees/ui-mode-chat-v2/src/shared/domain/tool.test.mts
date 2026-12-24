import { describe, expect, it } from "vitest";
import { toToolCall } from "./tool.mts";

describe("toToolCall", () => {
  it.each([
    ["Read", { file_path: "/p/a.ts" }, { kind: "read", path: "/p/a.ts" }],
    [
      "Edit",
      { file_path: "/p/a.ts", old_string: "one", new_string: "two", replace_all: false },
      { kind: "edit", path: "/p/a.ts", oldString: "one", newString: "two", replaceAll: false },
    ],
    ["Write", { file_path: "/p/b.ts", content: "x" }, { kind: "write", path: "/p/b.ts", content: "x" }],
    [
      "Bash",
      { command: "sleep 15 && echo done-bg", run_in_background: true },
      { kind: "bash", command: "sleep 15 && echo done-bg", description: null, background: true },
    ],
    ["Grep", { pattern: "todo" }, { kind: "grep", pattern: "todo", path: null }],
    ["Glob", { pattern: "**/*.ts", path: "src" }, { kind: "glob", pattern: "**/*.ts", path: "src" }],
    [
      "Agent",
      { description: "List files", prompt: "list .ts", subagent_type: "general-purpose" },
      { kind: "task", description: "List files", subagentType: "general-purpose", prompt: "list .ts" },
    ],
    [
      "mcp__gitea__create_pr",
      { title: "x" },
      { kind: "mcp", server: "gitea", tool: "create_pr", input: { title: "x" } },
    ],
    ["ToolSearch", { query: "todo" }, { kind: "other", name: "ToolSearch", input: { query: "todo" } }],
  ] as const)("%s", (name, input, expected) => {
    expect(toToolCall(name, input)).toEqual(expected);
  });

  it("TodoWrite: 형식이 다른 항목은 버림", () => {
    expect(
      toToolCall("TodoWrite", {
        todos: [
          { content: "계획", status: "completed", activeForm: "계획 중" },
          { content: "구현", status: "in_progress" },
          { content: 3, status: "pending" },
          { content: "x", status: "weird" },
        ],
      }),
    ).toEqual({
      kind: "todoWrite",
      todos: [
        { content: "계획", status: "completed", activeForm: "계획 중" },
        { content: "구현", status: "in_progress" },
      ],
    });
  });
});
