import { DIFF_ONLY_FROM_ROUND, type ReviewStage, parseFindingSummary } from "#shared/domain/review-request.mts";
import type { ReviewRecord } from "#shared/domain/review-record.mts";
import { MATT_PLUGIN } from "../skill-flow/skill-flow.mts";

// 4회차부터 접근 재검토 안내 (CR-03)
const RETHINK_FROM_ROUND = 4;

export const MINOR_HINT = "사소 지적은 입력창에 번호를 적어 요청하세요";

export type ReviewFlowAction = { readonly label: string; readonly request: "verify" | "fix" };

// 다음 행동으로 권하는 스킬: 설치된 것만 버튼으로 (누르면 /이름을 같은 대화로)
export type SkillLink = { readonly name: string; readonly label: string };

const GRILL: SkillLink = { name: `${MATT_PLUGIN}:grill-me`, label: "설계 다시 따져 보기" };
const RETRO: SkillLink = { name: `${MATT_PLUGIN}:retro`, label: "회고" };
const HANDOFF: SkillLink = { name: `${MATT_PLUGIN}:handoff`, label: "인계 문서" };

export type ReviewFlowView = {
  readonly label: string;
  // 4회차 이상: 경고 배경
  readonly warning: boolean;
  readonly primary: ReviewFlowAction | null;
  readonly secondary: ReviewFlowAction | null;
  // 바 아래 보조 줄
  readonly hint: string | null;
  readonly skills: readonly SkillLink[];
};

const view = (label: string, rest: Partial<Omit<ReviewFlowView, "label">> = {}): ReviewFlowView => ({
  label,
  warning: false,
  primary: null,
  secondary: null,
  hint: null,
  skills: [],
  ...rest,
});

const VERIFY: ReviewFlowAction = { label: "리뷰 확인", request: "verify" };
const VERIFY_AGAIN: ReviewFlowAction = { label: "다시 확인", request: "verify" };

const reviewedView = (round: number | null): ReviewFlowView =>
  round !== null && round >= RETHINK_FROM_ROUND
    ? view("지적이 계속 나오면 접근 방식을 다시 보세요", {
        warning: true,
        primary: VERIFY,
        // 같은 수정 요청을 되풀이하는 대신 설계를 다시 보거나 지금까지를 돌아봄
        hint: "같은 지적이 되풀이되면 고치기보다 설계를 다시 따져 보거나 지금까지를 돌아보세요",
        skills: [GRILL, RETRO],
      })
    : round !== null && round >= DIFF_ONLY_FROM_ROUND
      ? view("지난 리뷰 뒤 바뀐 부분만 리뷰했습니다", { primary: VERIFY })
      : view("리뷰 끝 · 지적이 맞는지 확인하세요", { primary: VERIFY });

const verifiedView = (verifyText: string | null): ReviewFlowView => {
  const summary = verifyText === null ? null : parseFindingSummary(verifyText);
  const total = summary ? summary.important + summary.nit + summary.preExisting : 0;
  const text = summary
    ? `지적 ${total}개 (중요 ${summary.important} · 사소 ${summary.nit} · 기존 ${summary.preExisting})`
    : "";
  const hint = summary && summary.nit > 0 ? MINOR_HINT : null;
  return summary === null
    ? view("확인 끝 · 지적 수를 읽지 못했습니다", {
        primary: { label: "중요 지적 수정", request: "fix" },
        secondary: VERIFY_AGAIN,
      })
    : total === 0
      ? view("지적 없음 · 병합 전 점검은 Git 패널에서 보세요")
      : summary.important === 0
        ? view(`${text} · 고칠 중요 지적 없음`, { secondary: VERIFY_AGAIN, hint })
        : view(text, {
            primary: { label: `중요 ${summary.important}개 수정`, request: "fix" },
            secondary: VERIFY_AGAIN,
            hint,
          });
};

/**
 * 리뷰 흐름 바 (CR-05): 리뷰 → 확인 → 수정, 다음 차례가 primary
 * @param round - 이 대화가 몇 번째 리뷰인지 (기록이 없으면 null)
 * @param verifyText - 마지막 확인 응답 본문 (없으면 null)
 * @returns 바를 보이지 않으면 null
 */
export const reviewFlowViewOf = (
  stage: ReviewStage,
  round: number | null,
  verifyText: string | null,
): ReviewFlowView | null =>
  stage === "reviewed"
    ? reviewedView(round)
    : stage === "verified"
      ? verifiedView(verifyText)
      : stage === "fixed"
        ? view("수정 끝 · 커밋·푸시하면 Git 패널에서 다시 리뷰할 수 있습니다")
        : null;

// 바 앞머리: "PR #42 · 리뷰 3회차"
export const reviewFlowPrefixOf = (pr: number | null, round: number | null): string | null =>
  pr === null ? null : round === null ? `PR #${pr}` : `PR #${pr} · 리뷰 ${round}회차`;

// PR을 만든 뒤의 흐름 (Claude Code 팀 리뷰 흐름: AI 리뷰 → 지적 확인 → 중요 지적 수정 → 병합)
export type PrFlowStepId = "review" | "verify" | "fix" | "merge";
export type PrFlowStep = {
  readonly id: PrFlowStepId;
  readonly label: string;
  readonly state: "done" | "current" | "todo";
};
export type PrFlowView = {
  readonly steps: readonly PrFlowStep[];
  // 지금 할 일 한 줄
  readonly label: string;
  // review: 새 대화로 리뷰 요청, git: Git 패널 (확인·수정은 리뷰 대화의 ReviewFlowBar 버튼)
  readonly action: { readonly kind: "review" | "git"; readonly label: string } | null;
  // 병합 뒤 마무리 스킬 (회고·인계, 선택)
  readonly skills: readonly SkillLink[];
};

const PR_STEPS: readonly (readonly [PrFlowStepId, string])[] = [
  ["review", "AI 리뷰"],
  ["verify", "지적 확인"],
  ["fix", "중요 지적 수정"],
  ["merge", "병합"],
];

const prFlow = (current: PrFlowStepId, label: string, action: PrFlowView["action"] = null): PrFlowView => {
  const at = PR_STEPS.findIndex(([id]) => id === current);
  return {
    steps: PR_STEPS.map(([id, text], index) => ({
      id,
      label: text,
      state: index < at ? "done" : index === at ? "current" : "todo",
    })),
    label,
    action,
    skills: [],
  };
};

// 병합 끝: 모든 단계 끝, 회고·인계는 원할 때만
const MERGED_VIEW: PrFlowView = {
  ...prFlow("merge", "병합 끝 · 남길 것이 있으면 회고나 인계 문서를 쓰세요"),
  steps: PR_STEPS.map(([id, label]) => ({ id, label, state: "done" })),
  skills: [RETRO, HANDOFF],
};

/**
 * PR 흐름 띠: 리뷰 기록(CR-04)으로 지금 단계를 고름
 * @param record - 이 PR의 리뷰 기록 (리뷰한 적 없으면 null)
 * @param merged - PR이 병합됐는지
 */
export const prFlowViewOf = (
  record: Pick<ReviewRecord, "rounds" | "findings" | "pendingSha"> | null,
  merged = false,
): PrFlowView =>
  merged
    ? MERGED_VIEW
    : record === null || record.rounds === 0
      ? record?.pendingSha
        ? prFlow("review", "리뷰 대화에서 진행 중 · 멈췄다면 다시 요청하세요", { kind: "review", label: "다시 리뷰" })
        : prFlow("review", "PR을 만들었습니다 · AI 리뷰부터 받으세요", { kind: "review", label: "AI 리뷰" })
      : record.findings.kind === "fixing"
        ? prFlow("review", `수정했습니다 · ${record.rounds + 1}회차 리뷰로 확인하세요`, {
            kind: "review",
            label: "다시 리뷰",
          })
        : record.findings.kind === "unchecked"
          ? prFlow("verify", "리뷰 끝 · 리뷰 대화에서 [리뷰 확인]으로 오탐을 거르세요")
          : record.findings.kind === "unknown"
            ? prFlow("verify", "지적 수를 읽지 못했습니다 · 리뷰 대화에서 다시 확인하세요")
            : record.findings.important > 0
              ? prFlow("fix", `중요 지적 ${record.findings.important}개 · 리뷰 대화에서 수정하세요`)
              : prFlow("merge", "남은 중요 지적 없음 · 병합 전 점검을 보세요", { kind: "git", label: "병합 전 점검" });
