import { closePlan, isOpenPlan } from "#shared/domain/plan.mts";
import type { PullRequestInfo } from "#shared/domain/pr.mts";
import { withMerge } from "#shared/domain/task-ledger.mts";
import { ledgerKeyOf, useLedgers } from "../../stores/ledger.mts";
import { planKeyOf, readPlan, updatePlan } from "../../stores/plans.mts";
import { useRepoSettings } from "../../stores/repo-settings.mts";
import { handCloseEntryOf, mergeEntryOf } from "./merge-input.mts";

// 계획 닫기 (스펙 §4·§9): 작업 공간은 병합이 확인되면, main은 사람이 [계획 닫기]로만. 어느 쪽이든 원장에 남김

// 원장은 저장소 단위 (작업 공간 워크트리가 달라도 같은 저장소면 같은 원장)
export const ledgerKeyFor = (root: string): string => ledgerKeyOf(useRepoSettings.getState().repo ?? root);

/**
 * 병합 확인: 원장에 남기고, 워크트리 작업 공간이면 계획을 닫음 (계획이 없어도 PR 제목으로 남김)
 * @param worktree - 저장소 폴더(main 체크아웃)가 아닌 작업 공간
 */
export const recordMerge = (input: {
  readonly root: string;
  readonly branch: string;
  readonly pr: Pick<PullRequestInfo, "number" | "title"> | null;
  readonly base: string | null;
  readonly head: string | null;
  readonly bypass: string | null;
  readonly worktree: boolean;
}): void => {
  const key = planKeyOf(input.root, input.branch);
  const current = readPlan(key);
  const plan = isOpenPlan(current) ? current : null;
  const now = Date.now();
  useLedgers
    .getState()
    .update(ledgerKeyFor(input.root), (ledger) => withMerge(ledger, mergeEntryOf({ ...input, plan, now })));
  const pr = input.pr?.number ?? null;
  // 계획에 PR 번호를 남겨 닫힌 계획 줄·손으로 닫을 때 이 병합 기록을 찾게
  plan &&
    (input.worktree || (plan.pr === null && pr !== null)) &&
    updatePlan(key, (latest) =>
      isOpenPlan(latest) ? { ...(input.worktree ? closePlan(latest, now) : latest), pr: latest.pr ?? pr } : latest,
    );
};

// [계획 닫기]: 병합 기록이 없으면 mergedAt null로 남기고 닫음
export const closePlanByHand = (root: string, branch: string, base: string | null): void => {
  const key = planKeyOf(root, branch);
  const plan = readPlan(key);
  isOpenPlan(plan) &&
    useLedgers.getState().update(ledgerKeyFor(root), (ledger) => {
      const entry = handCloseEntryOf(ledger, plan, branch, base);
      return entry ? withMerge(ledger, entry) : ledger;
    });
  updatePlan(key, (latest) => latest && closePlan(latest, Date.now()));
};
