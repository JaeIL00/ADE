import { describe, expect, it } from "vitest";
import { toToolCall } from "#shared/domain/tool.mts";
import { pendingEditLines, pendingEditMessage, pendingEditOf } from "./pending-edit.mts";

const text = "export const Form = () => {\n  const a = 1;\n  return null;\n};\n";
const edit = (oldString: string, newString: string, replaceAll = false) =>
  toToolCall("Edit", {
    file_path: "/p/src/form.tsx",
    old_string: oldString,
    new_string: newString,
    replace_all: replaceAll,
  });

describe("pendingEditOf (목업 06-01)", () => {
  it("이 파일을 바꾸려는 첫 대기 승인만 (결정한 건·다른 파일·명령은 제외)", () => {
    const approvals = [
      { id: "bash", status: "pending", tool: toToolCall("Bash", { command: "ls" }) },
      { id: "done", status: "allowed", tool: edit("a", "b") },
      { id: "other", status: "pending", tool: toToolCall("Write", { file_path: "/p/b.ts", content: "" }) },
      { id: "mine", status: "pending", tool: edit("a", "b") },
    ];
    expect(pendingEditOf(approvals, "/p/src/form.tsx")?.id).toBe("mine");
    expect(pendingEditOf(approvals, "/p/c.ts")).toBeNull();
  });
});

describe("pendingEditLines", () => {
  it("바꿀 글의 위치부터 바꿀 글 줄 수만큼 (지금 내용 기준, 끝 줄바꿈은 줄로 세지 않음)", () => {
    expect(pendingEditLines(text, edit("  return null;", "  return (\n    <form />\n  );"))).toEqual({
      start: 3,
      end: 3,
    });
    expect(pendingEditLines(text, edit("  const a = 1;\n  return null;", "x"))).toEqual({ start: 2, end: 3 });
    expect(pendingEditLines(text, edit("  const a = 1;\n", "  const a = 2;\n"))).toEqual({ start: 2, end: 2 });
  });

  it("찾지 못함·모두 바꾸기·빈 글(새 파일)·작성은 없음", () => {
    expect(pendingEditLines(text, edit("없는 글", "x"))).toBeNull();
    expect(pendingEditLines(text, edit("const", "let", true))).toBeNull();
    expect(pendingEditLines(text, edit("", "x"))).toBeNull();
    expect(pendingEditLines(text, toToolCall("Write", { file_path: "/p/a.ts", content: "x" }))).toBeNull();
  });
});

describe("pendingEditMessage", () => {
  it("수정·덮어쓰기 + 줄 범위(한 줄이면 숫자 하나)", () => {
    expect(pendingEditMessage(edit("a", "b"), { start: 3, end: 5 })).toBe(
      "Claude가 이 파일의 수정 승인을 기다리고 있습니다 · 3–5줄",
    );
    expect(pendingEditMessage(edit("a", "b"), { start: 2, end: 2 })).toBe(
      "Claude가 이 파일의 수정 승인을 기다리고 있습니다 · 2줄",
    );
    expect(pendingEditMessage(toToolCall("Write", { file_path: "/p/a.ts", content: "" }), null)).toBe(
      "Claude가 이 파일의 덮어쓰기 승인을 기다리고 있습니다",
    );
  });
});
