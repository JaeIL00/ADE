import { describe, expect, it } from "vitest";
import { MINOR_HINT, prFlowViewOf, reviewFlowPrefixOf, reviewFlowViewOf } from "./review-flow.mts";

describe("리뷰 흐름 바 (CR-05)", () => {
  it("리뷰 끝: 확인만 (바로 수정 없음), 회차별 문구", () => {
    const first = reviewFlowViewOf("reviewed", 1, null);
    expect(first).toMatchObject({
      label: "리뷰 끝 · 지적이 맞는지 확인하세요",
      warning: false,
      primary: { label: "리뷰 확인", request: "verify" },
      secondary: null,
    });
    expect(reviewFlowViewOf("reviewed", null, null)?.label).toBe("리뷰 끝 · 지적이 맞는지 확인하세요");
    expect(reviewFlowViewOf("reviewed", 3, null)?.label).toBe("지난 리뷰 뒤 바뀐 부분만 리뷰했습니다");
    expect(reviewFlowViewOf("reviewed", 4, null)).toMatchObject({
      label: "지적이 계속 나오면 접근 방식을 다시 보세요",
      warning: true,
    });
  });

  it("확인 끝 · 중요 있음: 중요만 수정, 사소가 있으면 보조 줄", () => {
    expect(reviewFlowViewOf("verified", 1, "지적 6개 (중요 3 · 사소 2 · 기존 1)\n…")).toEqual({
      label: "지적 6개 (중요 3 · 사소 2 · 기존 1)",
      warning: false,
      primary: { label: "중요 3개 수정", request: "fix" },
      secondary: { label: "다시 확인", request: "verify" },
      hint: MINOR_HINT,
      skills: [],
    });
  });

  it("확인 끝 · 중요 0: 수정 버튼 없음", () => {
    expect(reviewFlowViewOf("verified", 1, "지적 2개 (중요 0 · 사소 2 · 기존 0)")).toMatchObject({
      label: "지적 2개 (중요 0 · 사소 2 · 기존 0) · 고칠 중요 지적 없음",
      primary: null,
      secondary: { label: "다시 확인" },
      hint: MINOR_HINT,
    });
    expect(reviewFlowViewOf("verified", 1, "지적 1개 (중요 0 · 사소 0 · 기존 1)")?.hint).toBeNull();
  });

  it("지적 없음: 버튼 없음", () => {
    expect(reviewFlowViewOf("verified", 1, "지적 없음")).toMatchObject({
      label: "지적 없음 · 병합 전 점검은 Git 패널에서 보세요",
      primary: null,
      secondary: null,
    });
  });

  it("첫 줄을 못 읽으면 알 수 없음 + 중요 지적 수정", () => {
    expect(reviewFlowViewOf("verified", 1, "결과입니다")).toMatchObject({
      label: "확인 끝 · 지적 수를 읽지 못했습니다",
      primary: { label: "중요 지적 수정", request: "fix" },
      secondary: { label: "다시 확인" },
    });
  });

  it("수정 끝: 안내만, 리뷰 대화가 아니면 바 없음", () => {
    expect(reviewFlowViewOf("fixed", 2, null)).toMatchObject({
      label: "수정 끝 · 커밋·푸시하면 Git 패널에서 다시 리뷰할 수 있습니다",
      primary: null,
      secondary: null,
    });
    expect(reviewFlowViewOf("none", null, null)).toBeNull();
  });

  it("앞머리: 회차를 알면 함께", () => {
    expect(reviewFlowPrefixOf(42, 3)).toBe("PR #42 · 리뷰 3회차");
    expect(reviewFlowPrefixOf(42, null)).toBe("PR #42");
    expect(reviewFlowPrefixOf(null, 1)).toBeNull();
  });
});

describe("PR 흐름 띠", () => {
  const current = (view: ReturnType<typeof prFlowViewOf>) => view.steps.find((step) => step.state === "current")?.id;

  it("리뷰 기록 없음: AI 리뷰부터", () => {
    const view = prFlowViewOf(null);
    expect(current(view)).toBe("review");
    expect(view.action).toEqual({ kind: "review", label: "AI 리뷰" });
  });

  it("리뷰 끝 → 확인 → 수정 → 다시 리뷰 → 병합", () => {
    const base = { rounds: 1, pendingSha: null };
    expect(current(prFlowViewOf({ ...base, findings: { kind: "unchecked" } }))).toBe("verify");
    expect(current(prFlowViewOf({ ...base, findings: { kind: "unknown" } }))).toBe("verify");
    const fix = prFlowViewOf({ ...base, findings: { kind: "counted", important: 2 } });
    expect([current(fix), fix.action, fix.steps.map((step) => step.state)]).toEqual([
      "fix",
      null,
      ["done", "done", "current", "todo"],
    ]);
    const again = prFlowViewOf({ ...base, findings: { kind: "fixing" } });
    expect([current(again), again.action?.label]).toEqual(["review", "다시 리뷰"]);
    const merge = prFlowViewOf({ ...base, findings: { kind: "counted", important: 0 } });
    expect([current(merge), merge.action?.kind]).toEqual(["merge", "git"]);
  });
});

describe("다음 행동 스킬", () => {
  it("리뷰 4회차부터: 설계 다시 따지기·회고를 권함, 그 전엔 없음", () => {
    expect(reviewFlowViewOf("reviewed", 4, null)?.skills.map((link) => link.name)).toEqual([
      "mattpocock-skills:grill-me",
      "mattpocock-skills:retro",
    ]);
    expect(reviewFlowViewOf("reviewed", 3, null)?.skills).toEqual([]);
  });

  it("병합 뒤: 모든 단계 끝, 회고·인계만 (리뷰 버튼 없음)", () => {
    const view = prFlowViewOf({ rounds: 1, pendingSha: null, findings: { kind: "counted", important: 2 } }, true);
    expect(view.steps.every((step) => step.state === "done")).toBe(true);
    expect(view.action).toBeNull();
    expect(view.skills.map((link) => link.label)).toEqual(["회고", "인계 문서"]);
    expect(prFlowViewOf(null).skills).toEqual([]);
  });
});
