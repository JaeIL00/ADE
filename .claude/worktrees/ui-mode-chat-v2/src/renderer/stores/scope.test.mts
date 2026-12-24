import { describe, expect, it } from "vitest";
import { openedChatTab } from "#shared/domain/chat-tabs.mts";
import {
  createScope,
  createScoped,
  createChatScoped,
  chatOf,
  chatScopeFor,
  rootOf,
  runInScope,
  setActiveScope,
  activeScope,
  DEFAULT_SCOPE,
} from "./scope.mts";

describe("범위 스토어 (설계 13.1 B안)", () => {
  it("작업 공간마다 상태가 따로", () => {
    const useCounter = createScoped<{ readonly n: number }>(() => ({ n: 0 }));
    const a = createScope("a");
    const b = createScope("b");
    useCounter.of(a).setState({ n: 1 });
    expect(useCounter.of(a).getState().n).toBe(1);
    expect(useCounter.of(b).getState().n).toBe(0);
  });

  it("getState는 들어가 있는 범위, runInScope 안에서는 그 범위", () => {
    const useCounter = createScoped<{ readonly n: number }>(() => ({ n: 0 }));
    const a = createScope("a");
    const b = createScope("b");
    setActiveScope(a);
    useCounter.setState({ n: 5 });
    runInScope(b, () => useCounter.setState({ n: 9 }));
    expect(activeScope()).toBe(a);
    expect(useCounter.of(a).getState().n).toBe(5);
    expect(useCounter.of(b).getState().n).toBe(9);
    setActiveScope(DEFAULT_SCOPE);
  });
});

describe("대화 탭 범위", () => {
  it("대화 스토어는 탭마다, 작업 공간 스토어는 탭에서 불러도 작업 공간 것", () => {
    const useWorkspaceCounter = createScoped<{ readonly n: number }>(() => ({ n: 0 }));
    const useChatCounter = createChatScoped<{ readonly n: number }>(() => ({ n: 0 }));
    const ws = createScope("w");
    ws.tabs.setState(openedChatTab(ws.tabs.getState(), "w").state, true);
    const first = chatScopeFor(ws, "w");
    const second = chatScopeFor(ws, "w#2");
    expect(rootOf(second)).toBe(ws);
    expect(chatOf(ws)).toBe(second);
    useChatCounter.of(first).setState({ n: 1 });
    useChatCounter.of(second).setState({ n: 2 });
    useWorkspaceCounter.of(second).setState({ n: 7 });
    expect(useWorkspaceCounter.of(ws).getState().n).toBe(7);
    // 작업 공간 범위로 부르면 보이는 탭 것
    expect(useChatCounter.of(ws).getState().n).toBe(2);
    expect(useChatCounter.of(first).getState().n).toBe(1);
    // 탭 이벤트 처리 중이면 그 탭, 아니면 들어가 있는 작업 공간의 보이는 탭
    setActiveScope(ws);
    expect(runInScope(first, () => useChatCounter.getState().n)).toBe(1);
    expect(useChatCounter.getState().n).toBe(2);
    setActiveScope(DEFAULT_SCOPE);
  });
});
