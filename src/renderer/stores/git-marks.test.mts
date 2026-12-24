import { afterEach, describe, expect, it, vi } from "vitest";
import type { GitMark } from "#shared/domain/git-marks.mts";
import { actingChat } from "../features/chat/use-git-marks.mts";
import { useChatStore } from "./chat.mts";
import { loadGitMarks, recordGitMark, useGitMarksStore } from "./git-marks.mts";
import { chatScopeFor, createScope } from "./scope.mts";

const mark: GitMark = {
  kind: "commit",
  ref: "abc1234",
  title: "커밋",
  detail: null,
  by: "claude",
  at: 1,
  afterTurn: 0,
};

// 브리지 흉내: 저장 요청 기록
const stubBridge = () => {
  const invoke = vi.fn(async () => ({ ok: true, value: {} }));
  vi.stubGlobal("window", { ade: { invoke } });
  return invoke;
};

describe("recordGitMark", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("보이는 대화면 화면에 더하고 저장", () => {
    const invoke = stubBridge();
    const scope = createScope("w");
    loadGitMarks("visible", [], scope);
    recordGitMark(mark, scope, "visible");
    expect(useGitMarksStore.of(scope).getState().marks).toHaveLength(1);
    expect(invoke).toHaveBeenCalledWith("sessions.addGitMark", { sessionId: "visible", mark });
  });

  it("숨긴 탭의 대화면 보이는 대화에 붙이지 않고 그 대화로 저장만", () => {
    const invoke = stubBridge();
    const scope = createScope("w");
    loadGitMarks("visible", [], scope);
    recordGitMark(mark, scope, "hidden");
    expect(useGitMarksStore.of(scope).getState().marks).toEqual([]);
    expect(invoke).toHaveBeenCalledWith("sessions.addGitMark", { sessionId: "hidden", mark });
  });
});

describe("actingChat", () => {
  it("응답 중인 탭이 숨겨져 있어도 그 탭, 없으면 보이는 탭", () => {
    const scope = createScope("w");
    const visible = chatScopeFor(scope, "w");
    const hidden = chatScopeFor(scope, "w#2");
    expect(actingChat(scope)).toBe(visible);
    useChatStore.of(hidden).setState({ running: true });
    expect(actingChat(scope)).toBe(hidden);
  });
});
