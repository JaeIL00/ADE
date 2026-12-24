import { type MergeGate, NOT_REVIEWED_TEXT, NOT_RUN_TEXT, mergeGateOf } from "#shared/domain/merge-gate.mts";
import type { CheckResult, Plan, PlanChecks } from "#shared/domain/plan.mts";
import type { PullRequestInfo } from "#shared/domain/pr.mts";
import type { ReviewRecord } from "#shared/domain/review-record.mts";
import { type Ledger, type LedgerEntry, entryIdOf } from "#shared/domain/task-ledger.mts";
import type { TaskReview } from "#shared/domain/task-review.mts";
import { riskOf } from "#shared/domain/task-risk.mts";
import { reviewTargetOf } from "./plan-review.mts";

// 병합 시트 입력 (목업 24-12): 계획이 있으면 계획의 검사·리뷰, 없으면 PR 기록(리뷰·로컬 검증)과 PR 체크

export type MergeGateInput = Parameters<typeof mergeGateOf>[0];

export type MergeFacts = {
  readonly tree: string | null;
  readonly head: string | null;
  readonly uncommitted: boolean;
  readonly changed: readonly string[];
  readonly scriptsChanged: boolean;
};

type Viewed = { readonly tree: string; readonly paths: readonly string[] } | null;

const resultOf = (command: string, passed: boolean): CheckResult => ({
  command,
  passed,
  exitCode: null,
  tail: "",
  ms: 0,
});

// 계획 없음: 로컬 검증은 지금 HEAD·깨끗한 트리 것만, CI는 다 끝났고 올린 코드가 지금 코드일 때만 (아니면 안 돌린 것)
const recordChecksOf = (
  record: ReviewRecord | null,
  pr: PullRequestInfo | null,
  facts: MergeFacts,
  unpushed: number,
): PlanChecks | null => {
  const local = record?.localCheck ?? null;
  const ci = pr?.checks ?? null;
  const results = [
    ...(local && facts.head !== null && local.sha === facts.head && !facts.uncommitted
      ? [resultOf("로컬 검증", local.passed)]
      : []),
    ...(ci && ci.pending === 0 && !facts.uncommitted && unpushed === 0
      ? [
          ...(ci.failedNames?.length ? ci.failedNames : ci.failed > 0 ? [`체크 ${ci.failed}개`] : []).map((name) =>
            resultOf(`CI ${name}`, false),
          ),
          ...(ci.passed > 0 ? [resultOf(`CI 체크 ${ci.passed}개`, true)] : []),
        ]
      : []),
  ];
  return results.length > 0 ? { results, tree: recordTreeOf(facts), head: facts.head, at: 0 } : null;
};

// 계획 없음: 결과는 HEAD·깨끗한 트리로 이미 걸렀으니 지문을 못 읽어도 지금 것 (판정용 자리 표시)
const recordTreeOf = (facts: MergeFacts): string => facts.tree ?? "head-matched";

// 계획 없음: 남은 중요 지적 수를 센 리뷰만 판정 끝으로 (나머지 상태는 리뷰 안 받음과 같게 경고)
const recordReviewOf = (record: ReviewRecord | null): TaskReview | null =>
  record && record.rounds > 0 && record.findings.kind === "counted"
    ? {
        state: "done",
        round: record.rounds,
        chat: null,
        target: record.reviewedSha,
        skills: [],
        findings: Array.from({ length: record.findings.important }, (_, index) => ({
          id: `r${index + 1}`,
          severity: "important" as const,
          title: record.openImportant[index] ?? "중요 지적",
          where: null,
          skill: null,
          criterion: null,
          kind: null,
          verdict: "fix" as const,
          reason: null,
        })),
        sentAt: null,
        pending: 0,
      }
    : null;

type MergeInputArgs = {
  readonly plan: Plan | null;
  readonly record: ReviewRecord | null;
  readonly pr: PullRequestInfo | null;
  readonly facts: MergeFacts;
  readonly unpushed: number;
  readonly viewed: Viewed;
};

/**
 * @param viewed - 계획이 없을 때 이 창에서 연 고위험 파일 (계획이 있으면 계획의 것)
 */
export const mergeInputOf = (input: MergeInputArgs): MergeGateInput => {
  const { plan, pr, facts, unpushed } = input;
  return {
    checks: plan ? plan.checks : recordChecksOf(input.record, pr, facts, unpushed),
    viewed: plan ? plan.viewed : input.viewed,
    tree: plan ? facts.tree : recordTreeOf(facts),
    risk: riskOf(facts.changed, facts.scriptsChanged),
    review: plan ? plan.review : recordReviewOf(input.record),
    reviewExpected: plan ? !plan.hiddenFinish.includes("review") : true,
    reviewTarget: reviewTargetOf(pr !== null, facts, unpushed),
    scriptsChanged: facts.scriptsChanged,
    unshipped: pr ? facts.uncommitted || unpushed > 0 : facts.uncommitted,
  };
};

/**
 * 계획의 병합 기록 id: PR이면 PR 번호 하나 (ADE 병합·병합 감지가 같은 기록), 작업 공간 병합은 계획마다 따로
 * @param plan - 없으면 병합한 시각으로 (계획 없는 작업 공간 병합)
 */
export const planEntryIdOf = (branch: string, plan: Pick<Plan, "createdAt"> | null, now = 0): string =>
  `${entryIdOf(branch, null)}@${plan?.createdAt ?? now}`;

// 병합 기록: 계획이 있으면 목표·채택한 지적, 없으면 PR 제목 (반복 지적 학습은 계획 기록으로)
export const mergeEntryOf = (input: {
  readonly plan: Plan | null;
  readonly branch: string;
  readonly pr: Pick<PullRequestInfo, "number" | "title"> | null;
  readonly base: string | null;
  readonly head: string | null;
  readonly bypass: string | null;
  readonly now: number;
}): LedgerEntry => ({
  id: input.pr ? entryIdOf(input.branch, input.pr.number) : planEntryIdOf(input.branch, input.plan, input.now),
  goal: (input.plan?.goal || input.pr?.title || input.branch).slice(0, 2000),
  branch: input.branch,
  pr: input.pr?.number ?? null,
  base: input.base,
  head: input.head,
  mergedAt: input.now,
  findings: input.plan?.adopted ?? [],
  problem: null,
  bypass: input.bypass,
});

/**
 * 손으로 닫은 계획 (병합 아님, mergedAt null): 같은 브랜치에서 계획을 여러 번 닫아도 따로 남게 계획 만든 시각을 붙임 (병합 기록 id와 겹치지 않게 closed)
 * @returns 이 계획의 병합 기록(PR·작업 공간)이 이미 있으면 null (채택한 지적을 두 번 세지 않게)
 */
export const handCloseEntryOf = (
  ledger: Ledger,
  plan: Plan,
  branch: string,
  base: string | null,
): LedgerEntry | null =>
  ledger.entries.some(
    (entry) =>
      entry.id === planEntryIdOf(branch, plan) || (plan.pr !== null && entry.id === entryIdOf(branch, plan.pr)),
  )
    ? null
    : {
        id: `${branch}#closed@${plan.createdAt}`,
        goal: plan.goal,
        branch,
        pr: plan.pr,
        base,
        head: null,
        mergedAt: null,
        findings: plan.adopted,
        problem: null,
      };

// 계획 없음: PR 기록 상태를 "안 돌림"·"리뷰 안 받음"보다 정확한 문장으로 (merge-gate 계약은 그대로)
const recordReviewText = (record: ReviewRecord | null): string | null =>
  record && record.rounds > 0
    ? record.findings.kind === "fixing"
      ? "리뷰 지적을 고치는 중이에요"
      : record.findings.kind === "unchecked"
        ? "리뷰 결과를 아직 확인하지 않았어요"
        : null
    : null;

/**
 * 병합 시트 판정: 계획 없을 때 CI가 도는 중이면 막고, 리뷰 기록 상태를 그대로 경고
 */
export const mergeGateFor = (input: MergeInputArgs): MergeGate => {
  const gate = mergeGateOf(mergeInputOf(input));
  const ciRunning = input.plan === null && (input.pr?.checks?.pending ?? 0) > 0;
  const review = input.plan === null ? recordReviewText(input.record) : null;
  return {
    ...gate,
    blocks: ciRunning
      ? ["CI가 아직 도는 중이에요", ...gate.blocks.filter((text) => text !== NOT_RUN_TEXT)]
      : gate.blocks,
    warnings: review ? gate.warnings.map((text) => (text === NOT_REVIEWED_TEXT ? review : text)) : gate.warnings,
  };
};
