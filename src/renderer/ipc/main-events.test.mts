import { describe, expect, it } from "vitest";
import { openedChatTab } from "#shared/domain/chat-tabs.mts";
import { chatScopeFor, createScope } from "../stores/scope.mts";
import { isForChat, isForScope } from "./main-events.mts";

describe("isForScope", () => {
  const a = createScope("a");
  const b = createScope("b");
  it("메뉴 명령은 들어가 있는 작업 공간만", () => {
    const event = { type: "menu.command", command: "chat.new" } as const;
    expect(isForScope(event, a, a)).toBe(true);
    expect(isForScope(event, b, a)).toBe(false);
  });

  it("작업 공간을 가리키는 이벤트는 그 작업 공간만", () => {
    expect(isForScope({ type: "host.restarted", host: "agent", workspaceId: "b" }, b, a)).toBe(true);
    expect(isForScope({ type: "host.restarted", host: "agent", workspaceId: "b" }, a, a)).toBe(false);
    expect(isForScope({ type: "workspaces.turnGranted", id: "a" }, a, b)).toBe(true);
  });

  it("창 공통 이벤트는 모두", () => {
    expect(isForScope({ type: "window.focusChanged", focused: true }, b, a)).toBe(true);
  });
});

describe("isForChat (대화 탭)", () => {
  it("메뉴 명령은 들어가 있는 작업 공간의 보이는 탭만, 탭을 가리키는 이벤트는 그 탭만", () => {
    const ws = createScope("w");
    const other = createScope("o");
    ws.tabs.setState(openedChatTab(ws.tabs.getState(), "w").state, true);
    const first = chatScopeFor(ws, "w");
    const second = chatScopeFor(ws, "w#2");
    const menu = { type: "menu.command", command: "chat.new" } as const;
    expect(isForChat(menu, second, ws)).toBe(true);
    expect(isForChat(menu, first, ws)).toBe(false);
    expect(isForChat(menu, second, other)).toBe(false);
    expect(isForChat({ type: "workspaces.turnGranted", id: "w#2" }, second, other)).toBe(true);
    expect(isForChat({ type: "workspaces.turnGranted", id: "w#2" }, first, ws)).toBe(false);
    expect(isForChat({ type: "window.focusChanged", focused: true }, second, ws)).toBe(false);
  });
});
