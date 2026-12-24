import { describe, expect, it } from "vitest";
import {
  PLAN_STEP_FENCE,
  acceptSuggestion,
  attachChat,
  linkSession,
  newPlan,
  setStepStatus,
  suggest,
  withDraft,
} from "#shared/domain/plan.mts";
import {
  briefKindOf,
  contextBriefOf,
  planLineOf,
  stepRowsOf,
  stepSuggestionOf,
  suggestionTurnOf,
  withBrief,
} from "./plan-view.mts";

const p = attachChat(
  withDraft(newPlan("검사 성능 로깅", 1), ["절차 조사", "task별 md", "perf-*.log 구현", "계측", "테스트"], []),
  "t2",
  "s3",
);
const q = setStepStatus(setStepStatus(setStepStatus(p, "s1", "done"), "s2", "done"), "s3", "active");

describe("planLineOf", () => {
  it("목표 · 지금 단계 · 이 채팅의 단계", () => {
    expect(planLineOf(q, "s3")).toEqual({
      goal: "검사 성능 로깅",
      where: "3/5 perf-*.log 구현",
      chat: "이 채팅",
      suggestions: 0,
    });
    expect(planLineOf(q, null).chat).toBe("이 채팅: 계획 밖");
    expect(planLineOf(q, "s1").chat).toBe("이 채팅: 1 절차 조사");
    expect(planLineOf(q, "review").chat).toBe("이 채팅: 리뷰");
  });

  it("사용자 단계가 다 끝나면 마무리, 제안 수를 셈", () => {
    const all = ["s3", "s4", "s5"].reduce((plan, id) => setStepStatus(plan, id, "done"), q);
    expect(planLineOf(all, null).where).toBe("마무리 · 검증");
    expect(planLineOf({ ...all, hiddenFinish: ["verify", "review"] }, null).where).toBe("마무리 · PR·병합");
    const s = suggest(q, { chat: "t2", kind: "done", step: "s3", text: "로그 파일 생성" });
    expect(planLineOf(s, "s3").suggestions).toBe(1);
    expect(planLineOf(acceptSuggestion(s, s.suggestions[0]?.id ?? ""), "s3").suggestions).toBe(0);
  });
});

describe("stepRowsOf", () => {
  it("상태 글자 · 붙은 채팅 · 새 채팅 가능 여부", () => {
    expect(stepRowsOf(q, { tab: "t2", session: null })[2]).toMatchObject({
      statusText: "진행",
      chats: "채팅 1 · 이 채팅",
      canOpenChat: false,
    });
    expect(stepRowsOf(q, { tab: "t2", session: null })[3]?.canOpenChat).toBe(true);
    // 끝난 단계는 새 채팅을 열지 않음, 요약은 그대로
    expect(stepRowsOf(setStepStatus(q, "s1", "done", "문서 3개"), { tab: "t9", session: null })[0]).toMatchObject({
      number: 1,
      name: "절차 조사",
      statusText: "끝",
      chats: "",
      summary: "문서 3개",
      canOpenChat: false,
    });
  });

  it("탭이 달라도 세션 id가 같으면 이 채팅", () => {
    const linked = { ...q, chats: q.chats.map((c) => ({ ...c, session: "sess" })) };
    expect(stepRowsOf(linked, { tab: "other", session: "sess" })[2]?.chats).toBe("채팅 1 · 이 채팅");
    expect(stepRowsOf(linked, { tab: "other", session: null })[2]?.chats).toBe("채팅 1");
  });
});

describe("briefKindOf", () => {
  it("마무리의 리뷰 단계만 리뷰 맥락", () => {
    expect(briefKindOf("review")).toBe("review");
    expect(briefKindOf("s3")).toBe("step");
    expect(briefKindOf("verify")).toBe("step");
  });
});

describe("withBrief · contextBriefOf", () => {
  const linked = linkSession(q, "t2", "old");
  it("맥락을 기록하면 새 대화라 세션을 다시 이음, 다른 탭은 그대로", () => {
    const next = withBrief(attachChat(linked, "t3", "s4"), "t2", "맥락", 5);
    expect(next.chats.find((c) => c.tab === "t2")).toMatchObject({ brief: "맥락", sentAt: 5, session: null });
    expect(next.chats.find((c) => c.tab === "t3")).toMatchObject({ brief: null, sentAt: null });
  });

  it("보낸 맥락만, 그 세션(또는 아직 세션 전)에서만 보임", () => {
    const sent = withBrief(q, "t2", "맥락", 5);
    expect(contextBriefOf(sent, { tab: "t2", session: null })).toBe("맥락");
    expect(contextBriefOf(linkSession(sent, "t2", "a"), { tab: "t2", session: "a" })).toBe("맥락");
    // 같은 탭에서 다른 지난 대화를 열면 그 대화는 맥락을 받지 않았음
    expect(contextBriefOf(linkSession(sent, "t2", "a"), { tab: "t2", session: "b" })).toBeNull();
    // 탭이 닫혀도 세션으로
    expect(contextBriefOf(linkSession(sent, "t2", "a"), { tab: "t9", session: "a" })).toBe("맥락");
    // 미리 적어 두고 아직 안 보낸 맥락, 계획 밖 탭
    expect(contextBriefOf(withBrief(q, "t2", "맥락", null), { tab: "t2", session: null })).toBeNull();
    expect(contextBriefOf(sent, { tab: "t9", session: null })).toBeNull();
    expect(contextBriefOf(null, { tab: "t2", session: null })).toBeNull();
  });
});

describe("suggestionTurnOf", () => {
  const turn = (id: string, ending: "completed" | "error" | null) => ({
    id,
    end: ending === null ? null : { ending },
  });
  it("이 화면에서 완료로 끝난 마지막 턴 하나", () => {
    expect(suggestionTurnOf([turn("a", "completed"), turn("b", "completed")], 0, new Set())?.id).toBe("b");
    // 응답 중·오류·이미 읽은 턴은 빼고
    expect(suggestionTurnOf([turn("a", "completed"), turn("b", null)], 0, new Set())).toBeNull();
    expect(suggestionTurnOf([turn("a", "error")], 0, new Set())).toBeNull();
    expect(suggestionTurnOf([turn("a", "completed")], 0, new Set(["a"]))).toBeNull();
  });

  it("다시 연 지난 기록의 턴은 읽지 않음", () => {
    expect(suggestionTurnOf([turn("a", "completed"), turn("b", "completed")], 2, new Set())).toBeNull();
    expect(suggestionTurnOf([turn("a", "completed"), turn("b", "completed")], 1, new Set())?.id).toBe("b");
  });
});

describe("stepSuggestionOf", () => {
  const block = (json: string): string => `다 했어요.\n\n\`\`\`${PLAN_STEP_FENCE}\n${json}\n\`\`\``;
  it("마무리 단계 채팅의 끝 제안은 무시 (끝으로 바꿀 단계가 없음), 확정 제안은 받음", () => {
    expect(stepSuggestionOf("t2", "ship", block('{"done":true,"summary":"PR 만듦"}'))).toBeNull();
    expect(stepSuggestionOf("t2", "verify", block('{"decision":"형식=JSON"}'))).toMatchObject({ kind: "decision" });
  });
  it("끝 제안은 그 채팅의 단계, 확정 제안은 단계 없이", () => {
    expect(stepSuggestionOf("t2", "s3", block('{"done":true,"summary":"로그 파일 생성"}'))).toEqual({
      chat: "t2",
      kind: "done",
      step: "s3",
      text: "로그 파일 생성",
    });
    expect(stepSuggestionOf("t2", "s3", block('{"decision":"파일=perf-*.log"}'))).toEqual({
      chat: "t2",
      kind: "decision",
      step: null,
      text: "파일=perf-*.log",
    });
    expect(stepSuggestionOf("t2", "s3", "블록 없는 답")).toBeNull();
  });
});
