import type { TodoItem, ToolCall } from "./tool.mts";

// TaskCreate/TaskUpdate로 만든 작업 (id는 TaskCreate 결과에서, M0-S15)
export type PlanTask = TodoItem & { readonly id: string };

type TaskCreate = Extract<ToolCall, { kind: "taskCreate" }>;
type TaskUpdate = Extract<ToolCall, { kind: "taskUpdate" }>;

// TaskCreate 결과에서 작업 id: 구조화 결과(tool_use_result.task.id) → 본문 "Task #3 created"
export const createdTaskId = (structured: unknown, text: string): string | null => {
  const task = structured && typeof structured === "object" ? (structured as { task?: { id?: unknown } }).task : null;
  return typeof task?.id === "string" ? task.id : (/Task #(\S+) created/.exec(text)?.[1] ?? null);
};

// 새 작업 (같은 id가 있으면 바꿈)
export const addTask = (tasks: readonly PlanTask[], id: string, tool: TaskCreate): readonly PlanTask[] => {
  const task: PlanTask = {
    id,
    content: tool.subject,
    status: "pending",
    ...(tool.activeForm ? { activeForm: tool.activeForm } : {}),
  };
  return tasks.some((item) => item.id === id) ? tasks.map((item) => (item.id === id ? task : item)) : [...tasks, task];
};

// 상태·제목 변경, deleted면 목록에서 뺌 (모르는 id는 무시)
export const updateTask = (tasks: readonly PlanTask[], tool: TaskUpdate): readonly PlanTask[] => {
  const status = tool.status === "deleted" ? null : tool.status;
  return tool.status === "deleted"
    ? tasks.filter((task) => task.id !== tool.taskId)
    : tasks.map((task) =>
        task.id === tool.taskId
          ? {
              ...task,
              ...(status ? { status } : {}),
              ...(tool.subject ? { content: tool.subject } : {}),
              ...(tool.activeForm ? { activeForm: tool.activeForm } : {}),
            }
          : task,
      );
};

// 화면 작업 목록 (TodoWrite와 같은 형태)
export const toTodoItems = (tasks: readonly PlanTask[]): readonly TodoItem[] =>
  tasks.map(({ content, status, activeForm }) => ({ content, status, ...(activeForm ? { activeForm } : {}) }));
