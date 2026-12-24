import { describe, expect, it } from "vitest";
import type { BlockId } from "#shared/domain/brand.mts";
import { attachChat, newPlan, setStepStatus, withDraft } from "#shared/domain/plan.mts";
import { FINDINGS_TITLE, type Finding, type TaskReview, parseFindings } from "#shared/domain/task-review.mts";
import { attachedChatsOf } from "./plan-checks.mts";
import {
  findingsAnswerOf,
  reviewBusyOf,
  reviewRowOf,
  reviewSkillPlanOf,
  reviewTargetOf,
  severityCountText,
  withFixesSent,
} from "./plan-review.mts";

const finding = (severity: Finding["severity"], title: string, kind: string | null = null): Finding => ({
  id: title,
  severity,
  title,
  where: null,
  skill: null,
  criterion: null,
  kind,
  verdict: severity === "minor" ? "later" : "fix",
  reason: null,
});

const review = (patch: Partial<TaskReview>): TaskReview => ({
  state: "done",
  round: 1,
  chat: "t9",
  target: "h1",
  skills: [],
  findings: [],
  sentAt: null,
  pending: 0,
  ...patch,
});

describe("reviewTargetOf", () => {
  const facts = { tree: "t1", head: "h1", uncommitted: false };
  it("PR이면 다 올린 HEAD만, 덜 올렸거나 고친 게 남았으면 모름", () => {
    expect(reviewTargetOf(true, facts, 0)).toBe("h1");
    expect(reviewTargetOf(true, facts, 2)).toBeNull();
    expect(reviewTargetOf(true, { ...facts, uncommitted: true }, 0)).toBeNull();
  });
  it("PR이 없으면 작업 트리 지문", () => {
    expect(reviewTargetOf(false, facts, 3)).toBe("t1");
    expect(reviewTargetOf(false, null, 0)).toBeNull();
  });
});

describe("reviewSkillPlanOf", () => {
  it("설정 스킬 + 민감 경로면 보안 리뷰 + 더한 스킬", () => {
    const plan = reviewSkillPlanOf(["/code-review"], ["perf"], {
      changed: [".github/workflows/ci.yml"],
      scriptsChanged: false,
    });
    expect(plan.map((skill) => skill.name)).toEqual(["code-review", "security-review", "perf"]);
  });
});

describe("reviewRowOf", () => {
  it("리뷰 전·건너뜀은 [코드 리뷰]", () => {
    expect(reviewRowOf(null, "h1", false)).toMatchObject({ summary: "아직", action: "start" });
    expect(reviewRowOf(review({ state: "skipped" }), "h1", false)).toMatchObject({ action: "start" });
  });

  it("도는 중은 스킬 수, 리뷰 탭이 닫혔으면 다시 리뷰", () => {
    const running = review({
      state: "running",
      skills: [
        { name: "a", reason: "" },
        { name: "b", reason: "" },
      ],
    });
    expect(reviewRowOf(running, "h1", true)).toMatchObject({ summary: "리뷰 중 · 스킬 2개", action: null });
    expect(reviewRowOf(review({ state: "running" }), "h1", true).summary).toBe("리뷰 중");
    expect(reviewRowOf(running, "h1", false)).toMatchObject({ state: "stalled", action: "rerun" });
  });

  it("판정 중은 등급별 수와 회차", () => {
    const judging = review({
      round: 2,
      findings: [finding("important", "a"), finding("normal", "b"), finding("minor", "c")],
    });
    expect(reviewRowOf(judging, "h1", true)).toMatchObject({
      state: "judging",
      summary: "지적 3개 (2번째) — 중요 1 · 보통 1 · 사소 1",
      tone: "danger",
      action: null,
    });
  });

  it("보낸 뒤: 대상이 바뀌면 다시 리뷰 받기, 같으면 판정 다시 보기, 모르면 판정 다시 보기", () => {
    const sent = review({ findings: [finding("normal", "b"), finding("minor", "c")], sentAt: 5 });
    expect(reviewRowOf(sent, "h1", true)).toMatchObject({ summary: "고칠 것 1개 보냄", action: "rejudge" });
    expect(reviewRowOf(sent, "h2", true).action).toBe("rerun");
    expect(reviewRowOf(sent, null, true).action).toBe("rejudge");
  });

  it("지적이 없으면 대상이 바뀔 때만 다시 리뷰", () => {
    expect(reviewRowOf(review({}), "h1", true)).toMatchObject({ summary: "지적 없음", action: null });
    expect(reviewRowOf(review({}), "h2", true).action).toBe("rerun");
  });
});

describe("준비 중 · 바쁨", () => {
  it("채팅을 여는 동안은 리뷰 준비 중, 버튼 없음", () => {
    expect(reviewRowOf(null, "h1", false, true)).toMatchObject({ summary: "리뷰 준비 중", action: null });
  });

  it("준비 중이거나 열린 리뷰 채팅이 도는 중이면 새 리뷰를 막음 (닫혔으면 다시 리뷰 가능)", () => {
    const running = review({ state: "running", chat: "t9" });
    expect(reviewBusyOf(null, [], true)).toBe(true);
    expect(reviewBusyOf(running, ["t1", "t9"], false)).toBe(true);
    expect(reviewBusyOf(running, ["t1"], false)).toBe(false);
    expect(reviewBusyOf(review({}), ["t9"], false)).toBe(false);
  });
});

describe("severityCountText", () => {
  it("없는 등급은 뺌", () => {
    expect(severityCountText([finding("minor", "a"), finding("important", "b"), finding("minor", "c")])).toBe(
      "중요 1 · 사소 2",
    );
  });
});

describe("withFixesSent", () => {
  it("보낸 때와 채택한 지적(유형 있고 사소 아님)을 한 번만 남김", () => {
    const base = withDraft(newPlan("목표", 1), ["구현"], []);
    const findings = [finding("important", "a", "k-a"), finding("minor", "c", "k-c"), finding("normal", "n")];
    const plan = { ...base, review: review({ findings }) };
    const once = withFixesSent(plan, 9);
    expect(once.review?.sentAt).toBe(9);
    expect(once.adopted.map((item) => item.kind)).toEqual(["k-a"]);
    expect(withFixesSent({ ...once, review: review({ findings }) }, 10).adopted).toHaveLength(1);
  });

  it("parseFindings 기본 판정과 이어짐 (중요·보통 고치기, 사소 나중)", () => {
    const parsed = parseFindings(
      '```ade-findings\n[{"severity":"중요","title":"a"},{"severity":"minor","title":"b"}]\n```',
    );
    expect(parsed?.map((f) => f.verdict)).toEqual(["fix", "later"]);
  });
});

describe("attachedChatsOf", () => {
  it("열린 탭의 붙은 채팅만, 리뷰 채팅은 뺌", () => {
    const plan = setStepStatus(withDraft(newPlan("목표", 1), ["구현", "정리"], []), "s1", "active");
    const linked = attachChat(attachChat(attachChat(plan, "t1", "s1"), "t2", "review"), "t3", "s2");
    expect(attachedChatsOf(linked, ["t1", "t2"])).toEqual([{ tab: "t1", label: "채팅 1 · 1 구현" }]);
  });
});

describe("findingsAnswerOf", () => {
  const ask = (id: string) => ({ kind: "message" as const, id, text: `${FINDINGS_TITLE}\n형식`, attachments: [] });
  const block = (id: string) => ({ kind: "block" as const, id: id as BlockId });
  const blocks = Object.fromEntries(
    ["스킬 답", "목록 1", "목록 2"].map((text, index) => [
      `b${index}`,
      { id: `b${index}` as BlockId, kind: "text" as const, text },
    ]),
  );

  it("스킬 턴에 끼어든 지적 목록 요청도 찾고, 그 요청 뒤의 답만 읽음", () => {
    const turn = { userText: "/review 1", items: [block("b0"), ask("m2"), block("b1")], blocks };
    expect(findingsAnswerOf(turn)).toEqual({ requests: 1, text: "목록 1" });
  });

  it("한 턴에 요청이 둘이면 둘 다 세고 마지막 답을 읽음", () => {
    const turn = { userText: FINDINGS_TITLE, items: [block("b1"), ask("m2"), block("b2")], blocks };
    expect(findingsAnswerOf(turn)).toEqual({ requests: 2, text: "목록 2" });
  });

  it("요청이 없는 턴은 null", () => {
    expect(findingsAnswerOf({ userText: "/review 1", items: [block("b0")], blocks })).toBeNull();
  });
});
