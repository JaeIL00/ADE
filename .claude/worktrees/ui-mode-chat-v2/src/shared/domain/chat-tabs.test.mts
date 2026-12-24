import { describe, expect, it } from "vitest";
import {
  activatedChatTab,
  closedChatTab,
  initialChatTabs,
  isExtraChat,
  openedChatTab,
  reorderedChatTabs,
  tabWithSession,
  workspaceIdOfChat,
} from "./chat-tabs.mts";

describe("대화 탭", () => {
  it("새 탭은 활성 탭 뒤에, 번호는 다시 쓰지 않음", () => {
    const one = openedChatTab(initialChatTabs("w1"), "w1");
    expect(one.id).toBe("w1#2");
    const two = openedChatTab(activatedChatTab(one.state, "w1"), "w1");
    expect(two.state.ids).toEqual(["w1", "w1#3", "w1#2"]);
    const closed = closedChatTab(two.state, "w1#3");
    expect(openedChatTab(closed, "w1").id).toBe("w1#4");
  });

  it("닫으면 오른쪽 이웃이 활성, 마지막 하나는 닫지 않음", () => {
    const state = { ids: ["w", "w#2", "w#3"], active: "w#2", next: 4 };
    expect(closedChatTab(state, "w#2")).toMatchObject({ ids: ["w", "w#3"], active: "w#3" });
    expect(closedChatTab({ ...state, active: "w#3" }, "w#3")).toMatchObject({ active: "w#2" });
    expect(closedChatTab(initialChatTabs("w"), "w")).toEqual(initialChatTabs("w"));
  });

  it("순서 바꾸기는 같은 탭 집합만, 첫 탭도 옮길 수 있음", () => {
    const state = { ids: ["w", "w#2"], active: "w", next: 3 };
    expect(reorderedChatTabs(state, ["w#2", "w"]).ids).toEqual(["w#2", "w"]);
    expect(reorderedChatTabs(state, ["w#2"])).toBe(state);
  });

  it("탭 id → 작업 공간 id", () => {
    expect(workspaceIdOfChat("w1#3")).toBe("w1");
    expect(workspaceIdOfChat("main")).toBe("main");
    expect(isExtraChat("main#2")).toBe(true);
    expect(isExtraChat("main")).toBe(false);
  });
});

describe("tabWithSession", () => {
  const tabs = [
    { id: "w", sessionId: "s1" },
    { id: "w#2", sessionId: "s2" },
    { id: "w#3", sessionId: null },
  ];
  it("다른 탭에 열린 대화면 그 탭", () => expect(tabWithSession(tabs, "s2", "w")).toBe("w#2"));
  it("지금 탭의 대화면 null", () => expect(tabWithSession(tabs, "s1", "w")).toBeNull());
  it("어느 탭에도 없으면 null", () => expect(tabWithSession(tabs, "s9", "w")).toBeNull());
});
