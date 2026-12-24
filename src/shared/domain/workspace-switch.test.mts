import { describe, expect, it } from "vitest";
import { mruOrderOf, nextAttentionOf, nthOf, previousOf, recordEnter, stepOf } from "./workspace-switch.mts";

const rail = ["main", "a", "b", "c"];

describe("최근 사용순", () => {
  it("들어간 순서가 앞, 나머지는 레일 순서", () => {
    const history = recordEnter(recordEnter(["main"], "b"), "a");
    expect(history).toEqual(["a", "b", "main"]);
    expect(mruOrderOf(history, rail)).toEqual(["a", "b", "main", "c"]);
  });

  it("⌃Tab = 직전 작업 공간 (두 번이면 원래 곳)", () => {
    const history = ["a", "main"];
    expect(previousOf(history, rail, "a")).toBe("main");
    expect(previousOf(recordEnter(history, "main"), rail, "main")).toBe("a");
  });

  it("사라진 작업 공간은 건너뜀", () => {
    expect(previousOf(["a", "gone", "b"], rail, "a")).toBe("b");
  });
});

it("⌃n은 레일 순서, 범위 밖은 null", () => {
  expect(nthOf(rail, 1)).toBe("main");
  expect(nthOf(rail, 3)).toBe("b");
  expect(nthOf(rail, 9)).toBeNull();
});

it("⌥⌘↑↓는 끝에서 돌아감", () => {
  expect(stepOf(rail, "c", 1)).toBe("main");
  expect(stepOf(rail, "main", -1)).toBe("c");
});

it("⌥⌘A: 승인 → 질문 → 오류 → 새 결과, 같은 종류면 오래 기다린 것", () => {
  expect(
    nextAttentionOf([
      { id: "a", kind: "unseen", since: 1 },
      { id: "b", kind: "approval", since: 50 },
      { id: "c", kind: "approval", since: 10 },
      { id: "d", kind: "question", since: 1 },
    ]),
  ).toBe("c");
  expect(nextAttentionOf([{ id: "a", kind: "other", since: null }])).toBeNull();
});
