import { describe, expect, it } from "vitest";
import { addTask, createdTaskId, toTodoItems, updateTask } from "./task-list.mts";
import { toToolCall } from "./tool.mts";

const create = (subject: string) => {
  const tool = toToolCall("TaskCreate", { subject, description: "", activeForm: `${subject} 중` });
  return tool.kind === "taskCreate" ? tool : (null as never);
};
const update = (input: Record<string, unknown>) => {
  const tool = toToolCall("TaskUpdate", input);
  return tool.kind === "taskUpdate" ? tool : (null as never);
};

describe("작업 목록 (TaskCreate/TaskUpdate)", () => {
  it("결과에서 id: 구조화 결과 우선, 없으면 본문", () => {
    expect(createdTaskId({ task: { id: "1", subject: "a" } }, "")).toBe("1");
    expect(createdTaskId(undefined, "Task #12 created successfully: Pick")).toBe("12");
    expect(createdTaskId(null, "oops")).toBeNull();
  });

  it("추가 → 상태 변경 → 삭제", () => {
    const tasks = addTask(addTask([], "1", create("색 고르기")), "2", create("파일 쓰기"));
    const started = updateTask(tasks, update({ taskId: "1", status: "in_progress" }));
    expect(toTodoItems(started)).toEqual([
      { content: "색 고르기", status: "in_progress", activeForm: "색 고르기 중" },
      { content: "파일 쓰기", status: "pending", activeForm: "파일 쓰기 중" },
    ]);
    expect(updateTask(started, update({ taskId: "2", subject: "color.txt 쓰기" }))[1]?.content).toBe("color.txt 쓰기");
    expect(updateTask(started, update({ taskId: "1", status: "deleted" })).map((task) => task.id)).toEqual(["2"]);
    expect(updateTask(started, update({ taskId: "9", status: "completed" }))).toEqual(started);
  });
});
