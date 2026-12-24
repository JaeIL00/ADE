import { type TaskReview, needsReason, openImportantOf } from "./task-review.mts";
import type { Risk } from "./task-risk.mts";
import { type PlanChecks, checksFreshness } from "./plan.mts";

// 계획 없는 병합 시트가 더 정확한 문장으로 바꾸는 문구 (merge-input)
export const NOT_RUN_TEXT = "검사를 아직 돌리지 않았어요";
export const NOT_REVIEWED_TEXT = "이 작업은 리뷰를 받지 않았어요";

// 병합 시트 판정 (Q-1 확정): 관찰된 사실 세 가지만 막고, 사유를 남기면 우회. 해석이 필요한 것은 경고
export type MergeGate = {
  // 막는 사실 (맨 위에 빨간 줄)
  readonly blocks: readonly string[];
  // 막지 않는 경고 (scripts 변경, 리뷰 안 받음)
  readonly warnings: readonly string[];
  // 통과한 것 (한 줄로 접음)
  readonly passed: readonly string[];
  // 고위험이라 병합 전에 직접 열어 봐야 하는 파일 (아직 안 연 것만)
  readonly mustView: readonly string[];
};

/**
 * @param checks - 호스트가 돌린 검사 결과
 * @param viewed - 고위험 파일 중 연 것 (트리가 같을 때만 유효)
 * @param tree - 지금 작업 트리 지문
 * @param review - 작업의 마지막 리뷰
 * @param reviewExpected - 이 작업에 리뷰 단계가 있는지 (문서 전용·기준 브랜치 직접 커밋은 없음)
 * @param reviewTarget - 지금 리뷰 대상 (리뷰 뒤 바뀌었는지)
 * @param scriptsChanged - package.json scripts가 바뀌었는지
 */
export const mergeGateOf = (input: {
  readonly checks: PlanChecks | null;
  readonly viewed: { readonly tree: string; readonly paths: readonly string[] } | null;
  readonly tree: string | null;
  readonly risk: Risk;
  readonly review: TaskReview | null;
  readonly reviewExpected: boolean;
  readonly reviewTarget: string | null;
  readonly scriptsChanged: boolean;
  // 커밋·푸시하지 않은 변경 (확인한 코드가 병합 대상에 아직 없음)
  readonly unshipped: boolean;
}): MergeGate => {
  const { checks, tree, risk, review } = input;
  // 결과가 하나도 없으면 안 돌린 것과 같음
  const freshness = checks === null || checks.results.length === 0 ? "none" : checksFreshness(checks, tree);
  const failed = freshness === "fresh" ? (checks?.results ?? []).filter((result) => !result.passed) : [];
  const important = openImportantOf(review).length;
  const reviewed = review?.state === "done";
  // 이유를 남긴 중요 지적 기각 (막지 않고 시트에 남김)
  const dismissed = reviewed
    ? review.findings.filter(
        (finding) => finding.severity === "important" && finding.verdict === "dismiss" && !needsReason(finding),
      ).length
    : 0;
  const viewed = input.viewed?.tree === tree ? input.viewed.paths : [];
  return {
    blocks: [
      ...(freshness === "none" ? [NOT_RUN_TEXT] : []),
      ...(freshness === "stale" ? ["검사 뒤 파일이 바뀌었어요"] : []),
      ...(freshness === "unknown" ? ["검사한 코드와 지금 코드가 같은지 알 수 없어요"] : []),
      ...failed.map((result) => `검사 실패: ${result.command}`),
      ...(important > 0 ? [`고치지 않은 중요 지적 ${important}개가 있어요`] : []),
      ...(input.unshipped ? ["커밋·푸시하지 않은 변경이 있어요 · 확인한 코드가 병합 대상에 아직 없어요"] : []),
    ],
    warnings: [
      ...(input.scriptsChanged
        ? ["package.json의 scripts가 바뀌었어요. 테스트 결과를 믿기 전에 바뀐 줄을 보세요"]
        : []),
      ...(input.reviewExpected && review?.state === "skipped"
        ? ["이 작업은 리뷰를 건너뛰었어요 · 건너뛴 시각이 작업 기록에 남아요"]
        : input.reviewExpected && !reviewed
          ? [NOT_REVIEWED_TEXT]
          : []),
      ...(reviewed && input.reviewTarget !== null && review.target !== input.reviewTarget
        ? ["리뷰 뒤에 코드가 바뀌었어요"]
        : []),
      ...(dismissed > 0 ? [`중요 지적 ${dismissed}개를 이유를 남기고 기각했어요`] : []),
    ],
    passed: [
      ...(freshness === "fresh" && failed.length === 0 ? [`검사 ${checks?.results.length}개 통과`] : []),
      ...(reviewed && important === 0 ? [`리뷰 판정 끝 (${review.round}번 리뷰)`] : []),
    ],
    mustView: risk.level === 3 ? risk.paths.filter((path) => !viewed.includes(path)) : [],
  };
};

// 병합 버튼: 막힌 것이 없고 열어 볼 파일을 다 열었을 때
export const canMerge = (gate: MergeGate): boolean => gate.blocks.length === 0 && gate.mustView.length === 0;
// 사유를 남기고 병합: 막혔어도 열어 볼 파일은 다 열어야 함
export const canBypass = (gate: MergeGate, reason: string): boolean =>
  gate.blocks.length > 0 && gate.mustView.length === 0 && reason.trim().length > 0;
