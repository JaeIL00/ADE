import { describe, expect, it } from "vitest";
import { todoSummary } from "./TodoList.tsx";

describe("todoSummary", () => {
  it("완료/전체, 진행 중 항목은 activeForm 우선", () => {
    expect(
      todoSummary([
        { content: "계획", status: "completed" },
        { content: "구현", status: "in_progress", activeForm: "구현하는 중" },
        { content: "테스트", status: "pending" },
      ]),
    ).toEqual({ done: 1, total: 3, current: "구현하는 중" });
  });

  it("진행 중이 없으면 current null", () => {
    expect(todoSummary([{ content: "a", status: "pending" }])).toEqual({ done: 0, total: 1, current: null });
  });
});
