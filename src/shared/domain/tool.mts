// 할 일 항목 (TodoWrite)
export type TodoItem = {
  readonly content: string;
  readonly status: "pending" | "in_progress" | "completed";
  readonly activeForm?: string;
};

// 도구 호출 (판별 유니온): SDK 도구 이름·입력을 앱이 그릴 수 있는 형태로
export type ToolCall =
  | { readonly kind: "read"; readonly path: string }
  | {
      readonly kind: "edit";
      readonly path: string;
      readonly oldString: string;
      readonly newString: string;
      readonly replaceAll: boolean;
    }
  | { readonly kind: "write"; readonly path: string; readonly content: string }
  | {
      readonly kind: "bash";
      readonly command: string;
      readonly description: string | null;
      readonly background: boolean;
    }
  | { readonly kind: "grep"; readonly pattern: string; readonly path: string | null }
  | { readonly kind: "glob"; readonly pattern: string; readonly path: string | null }
  | { readonly kind: "todoWrite"; readonly todos: readonly TodoItem[] }
  // 작업 목록 도구 (CLI 2.1.28x부터 TodoWrite 대신, M0-S15). id는 결과에서 받음
  | { readonly kind: "taskCreate"; readonly subject: string; readonly activeForm: string | null }
  | {
      readonly kind: "taskUpdate";
      readonly taskId: string;
      readonly status: TodoItem["status"] | "deleted" | null;
      readonly subject: string | null;
      readonly activeForm: string | null;
    }
  | { readonly kind: "task"; readonly description: string; readonly subagentType: string; readonly prompt: string }
  | { readonly kind: "askUserQuestion"; readonly input: Readonly<Record<string, unknown>> }
  | {
      readonly kind: "mcp";
      readonly server: string;
      readonly tool: string;
      readonly input: Readonly<Record<string, unknown>>;
    }
  | { readonly kind: "other"; readonly name: string; readonly input: Readonly<Record<string, unknown>> };

type Input = Readonly<Record<string, unknown>>;

const str = (input: Input, key: string): string => (typeof input[key] === "string" ? (input[key] as string) : "");
const optStr = (input: Input, key: string): string | null =>
  typeof input[key] === "string" ? (input[key] as string) : null;

const TODO_STATUS = new Set(["pending", "in_progress", "completed"]);
const UPDATE_STATUS = new Set([...TODO_STATUS, "deleted"]);

// TodoWrite 입력 → 항목 (형식이 다른 항목은 버림)
const todosOf = (input: Input): readonly TodoItem[] =>
  (Array.isArray(input["todos"]) ? (input["todos"] as unknown[]) : []).flatMap((todo) => {
    const item = todo as Input;
    const status = str(item, "status");
    return typeof item["content"] === "string" && TODO_STATUS.has(status)
      ? [
          {
            content: item["content"] as string,
            status: status as TodoItem["status"],
            ...(typeof item["activeForm"] === "string" ? { activeForm: item["activeForm"] as string } : {}),
          },
        ]
      : [];
  });

// mcp__server__tool → [server, tool]
const mcpParts = (name: string): readonly [string, string] | null => {
  const match = /^mcp__(.+?)__(.+)$/.exec(name);
  return match ? [match[1] ?? "", match[2] ?? ""] : null;
};

/**
 * SDK 도구 이름·입력 → ToolCall (알 수 없는 도구는 other)
 */
export const toToolCall = (name: string, input: Input): ToolCall => {
  const mcp = mcpParts(name);
  switch (name) {
    case "Read":
      return { kind: "read", path: str(input, "file_path") };
    case "Edit":
      return {
        kind: "edit",
        path: str(input, "file_path"),
        oldString: str(input, "old_string"),
        newString: str(input, "new_string"),
        replaceAll: input["replace_all"] === true,
      };
    case "Write":
      return { kind: "write", path: str(input, "file_path"), content: str(input, "content") };
    case "Bash":
      return {
        kind: "bash",
        command: str(input, "command"),
        description: optStr(input, "description"),
        background: input["run_in_background"] === true,
      };
    case "Grep":
      return { kind: "grep", pattern: str(input, "pattern"), path: optStr(input, "path") };
    case "Glob":
      return { kind: "glob", pattern: str(input, "pattern"), path: optStr(input, "path") };
    case "TodoWrite":
      return { kind: "todoWrite", todos: todosOf(input) };
    case "TaskCreate":
      return { kind: "taskCreate", subject: str(input, "subject"), activeForm: optStr(input, "activeForm") };
    case "TaskUpdate": {
      const status = str(input, "status");
      return {
        kind: "taskUpdate",
        taskId: str(input, "taskId"),
        status: UPDATE_STATUS.has(status) ? (status as TodoItem["status"] | "deleted") : null,
        subject: optStr(input, "subject"),
        activeForm: optStr(input, "activeForm"),
      };
    }
    case "Task":
    case "Agent":
      return {
        kind: "task",
        description: str(input, "description"),
        subagentType: str(input, "subagent_type") || "general-purpose",
        prompt: str(input, "prompt"),
      };
    case "AskUserQuestion":
      return { kind: "askUserQuestion", input };
    default:
      return mcp ? { kind: "mcp", server: mcp[0], tool: mcp[1], input } : { kind: "other", name, input };
  }
};

// 도구 호출 → CLI 도구 이름 (훅 이름 "PreToolUse:Bash"의 뒤쪽과 맞춰 훅 결과를 그 도구 카드 아래에, CH-15)
export const sdkToolNameOf = (call: ToolCall): string => {
  switch (call.kind) {
    case "read":
      return "Read";
    case "edit":
      return "Edit";
    case "write":
      return "Write";
    case "bash":
      return "Bash";
    case "grep":
      return "Grep";
    case "glob":
      return "Glob";
    case "todoWrite":
      return "TodoWrite";
    case "taskCreate":
      return "TaskCreate";
    case "taskUpdate":
      return "TaskUpdate";
    case "task":
      return "Task";
    case "askUserQuestion":
      return "AskUserQuestion";
    case "mcp":
      return `mcp__${call.server}__${call.tool}`;
    case "other":
      return call.name;
  }
};
