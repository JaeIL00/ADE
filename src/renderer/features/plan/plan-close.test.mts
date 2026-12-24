import { describe, expect, it } from "vitest";
import { type Plan, newPlan, startPlan, withDraft } from "#shared/domain/plan.mts";
import { ledgerKeyOf, readLedger } from "../../stores/ledger.mts";
import { planKeyOf, readPlan, updatePlan } from "../../stores/plans.mts";
import { closePlanByHand, recordMerge } from "./plan-close.mts";

const plan: Plan = startPlan(withDraft(newPlan("검사 성능 로깅", 1), ["구현"], []));

// 저장소마다 다른 폴더로 (스토어는 테스트 사이에 남음)
const seed = (root: string, branch: string): void => void updatePlan(planKeyOf(root, branch), () => plan);
const merge = (root: string, worktree: boolean): void =>
  recordMerge({
    root,
    branch: "feat/a",
    pr: { number: 42, title: "PR" },
    base: "main",
    head: null,
    bypass: null,
    worktree,
  });

describe("계획 닫기", () => {
  it("워크트리 병합은 원장에 남기고 계획을 닫음", () => {
    seed("/w1", "feat/a");
    merge("/w1", true);
    expect(readPlan(planKeyOf("/w1", "feat/a"))).toMatchObject({ closedAt: expect.any(Number), pr: 42 });
    expect(readLedger(ledgerKeyOf("/w1")).entries).toMatchObject([{ id: "feat/a#42", mergedAt: expect.any(Number) }]);
  });

  it("main 체크아웃 병합은 원장에만 남기고 계획은 열어 둠", () => {
    seed("/m1", "feat/a");
    merge("/m1", false);
    expect(readPlan(planKeyOf("/m1", "feat/a"))).toMatchObject({ closedAt: null, pr: 42 });
    expect(readLedger(ledgerKeyOf("/m1")).entries).toHaveLength(1);
  });

  it("손으로 닫으면 어디서든 mergedAt null로 남기고 닫음", () => {
    ["/m2", "/w2"].forEach((root) => {
      seed(root, "main");
      closePlanByHand(root, "main", "main");
      expect(readPlan(planKeyOf(root, "main"))?.closedAt).not.toBeNull();
      expect(readLedger(ledgerKeyOf(root)).entries).toMatchObject([{ mergedAt: null, goal: "검사 성능 로깅" }]);
    });
  });
});
