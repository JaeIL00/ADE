import { describe, expect, it } from "vitest";
import {
  acceptSuggestion,
  addStep,
  BRIEF_MAX,
  moveStep,
  parsePlan,
  attachChat,
  beginPlan,
  withoutUnstartedLinks,
  planPrContextOf,
  prToRecordOf,
  briefOf,
  checkCandidatesOf,
  checksFreshness,
  chatStepOf,
  detachRef,
  dropUnstarted,
  isOpenPlan,
  linkSession,
  newPlan,
  parseStepBlock,
  removeStep,
  setStepStatus,
  suggest,
  withDraft,
} from "./plan.mts";

const base = withDraft(newPlan("검사 성능 로깅", 1), ["절차 조사", "task별 md", "perf-*.log 구현"], ["커밋 금지"]);

describe("plan", () => {
  it("초안: 단계 id s1~, 첫 단계만 진행", () => {
    expect(base.steps.map((s) => [s.id, s.status])).toEqual([
      ["s1", "active"],
      ["s2", "waiting"],
      ["s3", "waiting"],
    ]);
    expect(isOpenPlan(base)).toBe(true);
  });
  it("한 채팅은 한 단계에만 붙음", () => {
    const p = attachChat(attachChat(base, "t1", "s1"), "t1", "s2");
    expect(p.chats.filter((c) => c.tab === "t1").map((c) => c.step)).toEqual(["s2"]);
  });
  it("세션 id로도 단계를 찾음 (탭이 닫힌 뒤 이어 열기)", () => {
    const p = linkSession(attachChat(base, "t1", "s2"), "t1", "sess-1");
    expect(chatStepOf(p, { tab: "다른탭", session: "sess-1" })).toBe("s2");
    expect(chatStepOf(p, { tab: "t9", session: null })).toBeNull();
  });
  it("같은 탭이라도 다른 대화는 계획 밖 (새 대화·다른 지난 대화)", () => {
    const started = linkSession(attachChat(base, "t1", "s2"), "t1", "s1");
    expect(chatStepOf(started, { tab: "t1", session: "s2" })).toBeNull();
    expect(chatStepOf(attachChat(base, "t1", "s2"), { tab: "t1", session: null })).toBe("s2");
    // 그 탭에서 막 새 대화를 엶 (아직 세션 전)
    expect(chatStepOf(started, { tab: "t1", session: null })).toBeNull();
    expect(chatStepOf(started, { tab: "t1", session: "s1" })).toBe("s2");
  });
  it("다른 탭에서 다시 연 대화를 옮기면 옛 탭 링크는 사라지고 링크 하나만", () => {
    const old = linkSession(attachChat(base, "t1", "s1"), "t1", "A");
    const here = { tab: "t2", session: "A" };
    const moved = linkSession(attachChat(detachRef(old, here), "t2", "s2"), "t2", "A");
    expect(moved.chats).toEqual([{ tab: "t2", session: "A", step: "s2", brief: null, sentAt: null }]);
    expect(chatStepOf(moved, here)).toBe("s2");
    expect(detachRef(old, here).chats).toEqual([]);
  });
  it("닫은 탭의 시작 전 링크만 뗌", () => {
    const p = linkSession(attachChat(attachChat(base, "t1", "s1"), "t2", "s2"), "t2", "A");
    expect(dropUnstarted(p, "t1").chats.map((c) => c.tab)).toEqual(["t2"]);
    expect(dropUnstarted(p, "t2")).toBe(p);
  });
  it("단계를 지우면 붙은 채팅은 계획 밖", () => {
    const p = removeStep(attachChat(base, "t1", "s2"), "s2");
    expect(chatStepOf(p, { tab: "t1", session: null })).toBeNull();
  });
  it("제안은 수락해야 상태가 바뀜", () => {
    const p = suggest(base, { chat: "t1", kind: "done", step: "s1", text: "절차 문서 3개 정리" });
    expect(p.steps[0]?.status).toBe("active");
    const q = acceptSuggestion(p, p.suggestions[0]?.id ?? "");
    expect([q.steps[0]?.status, q.steps[0]?.summary, q.suggestions]).toEqual(["done", "절차 문서 3개 정리", []]);
  });
  it("ade-step 블록 읽기", () => {
    expect(parseStepBlock('끝\n```ade-step\n{"done":true,"summary":"한 줄"}\n```')).toEqual({
      done: true,
      summary: "한 줄",
    });
    expect(parseStepBlock('```ade-step\n{"decision":"형식=JSON"}\n```')).toEqual({ decision: "형식=JSON" });
    expect(parseStepBlock("```ade-step\n{깨짐\n```")).toBeNull();
    expect(parseStepBlock("블록 없음")).toBeNull();
  });
  it("맥락 문구: 단계 채팅은 앞 단계 요약까지, 리뷰는 목표·확정 사항만", () => {
    const p = setStepStatus(base, "s1", "done", "절차 문서 3개 정리");
    const step = briefOf(p, "s3", "step");
    expect(step).toContain("목표: 검사 성능 로깅");
    expect(step).toContain("확정 사항: 커밋 금지");
    expect(step).toContain("1 절차 조사(끝: 절차 문서 3개 정리)");
    expect(step).toContain("[3 perf-*.log 구현 ← 이 대화]");
    expect(step).toContain("```ade-step");
    const review = briefOf(p, "review", "review");
    expect(review).toContain("목표: 검사 성능 로깅");
    expect(review).not.toContain("절차 조사");
  });
  it("검사 결과 신선도", () => {
    const checks = { results: [], tree: "t1", head: null, at: 1 };
    expect(checksFreshness(null, "t1")).toBe("none");
    expect(checksFreshness(checks, "t1")).toBe("fresh");
    expect(checksFreshness(checks, "t2")).toBe("stale");
    // 지문을 못 읽으면 바뀐 것도 같은 것도 아님 (둘 다 null도)
    expect(checksFreshness(checks, null)).toBe("unknown");
    expect(checksFreshness({ ...checks, tree: null }, "t1")).toBe("unknown");
    expect(checksFreshness({ ...checks, tree: null }, null)).toBe("unknown");
  });
  it("저장된 계획을 읽을 때 시작 전 링크는 버림 (다음 실행의 같은 id 탭이 몰래 붙지 않게)", () => {
    const p = linkSession(attachChat(attachChat(base, "w:1", "s1"), "w:2", "s2"), "w:2", "A");
    expect(withoutUnstartedLinks(p).chats.map((c) => c.tab)).toEqual(["w:2"]);
    const clean = withoutUnstartedLinks(p);
    expect(withoutUnstartedLinks(clean)).toBe(clean);
  });
  it("마무리 단계 채팅에는 끝 제안 규칙을 주지 않음 (확정 사항 규칙은 줌)", () => {
    const ship = briefOf(base, "ship", "step");
    expect(ship).not.toContain('"done":true');
    expect(ship).toContain('"decision"');
    expect(briefOf(base, "s1", "step")).toContain('"done":true');
  });
  it("이대로 시작: 단계 채팅만 첫 단계로, 리뷰·PR 채팅은 그대로", () => {
    const draft = attachChat(attachChat(attachChat({ ...base, draft: true }, "a", "s2"), "b", "review"), "c", "ship");
    const begun = beginPlan(draft);
    expect(begun.chats.map((c) => [c.tab, c.step])).toEqual([
      ["a", "s1"],
      ["b", "review"],
      ["c", "ship"],
    ]);
    expect([begun.draft, begun.steps[0]?.status]).toEqual([false, "active"]);
  });
  it("검사 명령 후보", () => {
    expect(checkCandidatesOf(["build", "lint", "test", "typecheck"])).toEqual([
      "npm run typecheck",
      "npm test",
      "npm run lint",
    ]);
  });
  it("확정 제안을 수락하면 확정 사항에 추가", () => {
    const p = suggest(base, { chat: "t1", kind: "decision", step: null, text: "형식=JSON" });
    expect(acceptSuggestion(p, p.suggestions[0]?.id ?? "").decisions).toEqual(["커밋 금지", "형식=JSON"]);
  });
  it("같은 chat+kind+step 제안은 교체", () => {
    const a = suggest(base, { chat: "t1", kind: "done", step: "s1", text: "첫째" });
    const b = suggest(a, { chat: "t1", kind: "done", step: "s1", text: "둘째" });
    expect(b.suggestions.map((s) => s.text)).toEqual(["둘째"]);
  });
  it("없는 제안 id 수락은 변화 없음", () => {
    expect(acceptSuggestion(base, "없음")).toEqual(base);
  });
  it("단계를 지우면 그 단계 제안도 사라짐", () => {
    const p = suggest(base, { chat: "t1", kind: "done", step: "s2", text: "x" });
    expect(removeStep(p, "s2").suggestions).toEqual([]);
  });
  it("moveStep: 순서 이동", () => {
    expect(moveStep(base, "s3", 0).steps.map((s) => s.id)).toEqual(["s3", "s1", "s2"]);
    expect(moveStep(base, "없음", 0)).toEqual(base);
  });
  it("addStep: id 재사용 없음, 12단계 상한", () => {
    const p = addStep(removeStep(base, "s3"), "새 단계");
    expect(p.steps.map((s) => s.id)).toEqual(["s1", "s2", "s4"]);
    const q = removeStep(addStep(base, "넷째"), "s3");
    expect(addStep(q, "다섯째").steps.map((s) => s.id)).toEqual(["s1", "s2", "s4", "s5"]);
    const full = Array.from({ length: 12 }, (_, i) => `단계${i}`).reduce((acc, n) => addStep(acc, n), newPlan("g", 1));
    expect(addStep(full, "초과").steps).toHaveLength(12);
  });
  it("parsePlan: 일부만 있는 값은 기본값으로 채우고 깨진 값은 null", () => {
    expect(parsePlan({ goal: "g", createdAt: 1 })).toMatchObject({
      steps: [],
      chats: [],
      closedAt: null,
      viewed: null,
    });
    expect(parsePlan({ goal: 1 })).toBeNull();
    expect(parsePlan(null)).toBeNull();
  });
  it("없는 단계로 briefOf 해도 죽지 않음", () => {
    expect(briefOf(base, "s99", "step")).not.toContain("이 대화의 범위");
  });
  it("긴 목표(5000자)도 newPlan이 던지지 않고 2000자로 자름", () => {
    expect(newPlan("가".repeat(5000), 1).goal).toHaveLength(2000);
  });
  it("큰 계획도 brief는 4000자 이하이고 저장 후 parsePlan이 살아남음", () => {
    const big = withDraft(
      newPlan("목".repeat(5000), 1),
      Array.from({ length: 12 }, () => "단".repeat(80)),
      Array.from({ length: 20 }, () => "결".repeat(500)),
    );
    const brief = briefOf(big, "s1", "step");
    expect(brief.length).toBeLessThanOrEqual(BRIEF_MAX);
    expect(brief).toContain("```ade-step");
    expect(briefOf(big, "review", "review").length).toBeLessThanOrEqual(BRIEF_MAX);
    const stored = { ...big, chats: [{ tab: "t1", session: null, step: "s1", brief, sentAt: null }] };
    expect(parsePlan(JSON.parse(JSON.stringify(stored)))).not.toBeNull();
  });
  it("withDraft 재실행: id 이어서 부여, stepSeq 유지, 채팅은 새 첫 단계로, 낡은 제안은 버림", () => {
    const old = suggest(attachChat(attachChat(removeStep(base, "s3"), "t1", "s2"), "t2", "review"), {
      chat: "t1",
      kind: "done",
      step: "s2",
      text: "x",
    });
    expect(old.stepSeq).toBe(3);
    const p = withDraft(old, ["가", "나"], []);
    expect(p.steps.map((s) => s.id)).toEqual(["s4", "s5"]);
    expect(p.stepSeq).toBe(5);
    expect(p.chats.map((c) => [c.tab, c.step])).toEqual([
      ["t1", "s4"],
      ["t2", "review"],
    ]);
    expect(p.suggestions).toEqual([]);
    expect(withDraft(p, [], []).stepSeq).toBe(5);
  });
  it("PR 요청에 넣을 계획 내용: 단계 순서대로, 검사 신선도", () => {
    const moved = moveStep(setStepStatus(base, "s2", "done", "측정 지점 12곳"), "s3", 0);
    const checks = {
      results: [{ command: "npm test", passed: false, exitCode: 1, tail: "", ms: 1 }],
      tree: "t1",
      head: null,
      at: 1,
    };
    const ctx = planPrContextOf({ ...moved, checks }, "t1");
    expect(ctx.goal).toBe("검사 성능 로깅");
    expect(ctx.steps).toEqual([
      { name: "perf-*.log 구현", summary: null },
      { name: "절차 조사", summary: null },
      { name: "task별 md", summary: "측정 지점 12곳" },
    ]);
    expect(ctx.decisions).toEqual(["커밋 금지"]);
    expect(ctx.checks).toEqual([{ command: "npm test", passed: false }]);
    expect(ctx.freshness).toBe("fresh");
    expect(planPrContextOf({ ...moved, checks }, "t2").freshness).toBe("stale");
    expect(planPrContextOf({ ...moved, checks }, null).freshness).toBe("unknown");
    expect(planPrContextOf(moved, "t1")).toMatchObject({ checks: [], freshness: "none" });
  });
  it("계획에 기록할 PR: 지금 브랜치에서 확인한 열린 PR만", () => {
    const pr = { number: 42, state: "open" } as const;
    expect(prToRecordOf(base, pr, "feat/a", "feat/a")).toBe(42);
    // 브랜치를 바꾼 직후 옛 브랜치의 조회 결과
    expect(prToRecordOf(base, pr, "feat/old", "feat/a")).toBeNull();
    expect(prToRecordOf(base, pr, null, null)).toBeNull();
    expect(prToRecordOf({ ...base, pr: 7 }, pr, "feat/a", "feat/a")).toBeNull();
    expect(prToRecordOf(base, { number: 42, state: "merged" }, "feat/a", "feat/a")).toBeNull();
    expect(prToRecordOf({ ...base, closedAt: 2 }, pr, "feat/a", "feat/a")).toBeNull();
    expect(prToRecordOf(null, pr, "feat/a", "feat/a")).toBeNull();
  });
});
