import { z } from "zod";
import type { PlanChecks } from "./plan.mts";
import { type FindingSummary, type ReviewHistory, parseFindingSummary } from "./review-request.mts";

// 확인 결과 상태 (CR-04): 모르는 상태도 따로 두어 병합 전 점검에서 경고로 셈
export const ReviewFindingsSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("counted"), important: z.number().int().min(0) }),
  // 확인 응답 첫 줄을 읽지 못함
  z.object({ kind: z.literal("unknown") }),
  // 수정 요청을 보냄 — 고쳤는지는 다음 리뷰가 판단
  z.object({ kind: z.literal("fixing") }),
  // 리뷰는 끝났지만 아직 확인 안 함
  z.object({ kind: z.literal("unchecked") }),
]);
export type ReviewFindings = z.infer<typeof ReviewFindingsSchema>;

// PR별 리뷰 기록 (CR-04, 결정 D5)
export const ReviewRecordSchema = z.object({
  // 끝난 리뷰 수
  rounds: z.number().int().min(0),
  // 마지막으로 끝난 리뷰를 요청한 때의 HEAD (아직 없으면 빈 문자열)
  reviewedSha: z.string(),
  findings: ReviewFindingsSchema,
  // 마지막 확인에서 읽은 중요 지적 한 줄 요약 (3회차부터 리뷰 요청에 넘김)
  openImportant: z.array(z.string()).readonly(),
  // 마지막으로 끝난 리뷰 대화 (그 대화의 확인·수정만 기록에 반영)
  session: z.string().nullable(),
  // 요청했지만 아직 끝나지 않은 리뷰의 HEAD (중단하면 회차로 세지 않음)
  pendingSha: z.string().nullable(),
  // 로컬 검증 (CI 없는 PR): 마지막 결과와 그때 HEAD, 요청했지만 아직 끝나지 않은 검증의 HEAD
  // 예전 기록에는 없으므로 선택
  localCheck: z.object({ sha: z.string(), passed: z.boolean() }).nullable().optional(),
  localCheckPendingSha: z.string().nullable().optional(),
});
export type ReviewRecord = z.infer<typeof ReviewRecordSchema>;

// 저장할 중요 지적 상한
const MAX_ITEMS = 5;

const EMPTY: ReviewRecord = {
  rounds: 0,
  reviewedSha: "",
  findings: { kind: "unchecked" },
  openImportant: [],
  session: null,
  pendingSha: null,
};

/**
 * 저장된 값 검증 (앱 로컬 저장소는 다른 버전이 썼을 수 있음)
 * @returns 형식이 다르면 null
 */
export const parseReviewRecord = (value: unknown): ReviewRecord | null => {
  const parsed = ReviewRecordSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

// 리뷰 요청을 보냄: 끝나야 회차가 오름
export const startReview = (record: ReviewRecord | null, sha: string): ReviewRecord => ({
  ...(record ?? EMPTY),
  pendingSha: sha,
});

// 리뷰 턴이 끝까지 실행됨: 회차 +1 (요청한 리뷰가 없으면 그대로 — 지난 대화를 다시 열어도 세지 않음)
export const completeReview = (record: ReviewRecord, session: string): ReviewRecord =>
  record.pendingSha === null
    ? record
    : {
        ...record,
        rounds: record.rounds + 1,
        reviewedSha: record.pendingSha,
        findings: { kind: "unchecked" },
        session,
        pendingSha: null,
      };

// Host가 돌린 로컬 검증 결과를 PR 기록에: 그때 HEAD와 모두 통과했는지 (예전 채팅 검증의 대기 표시는 지움)
// head가 null(커밋하지 않은 변경 위에서 돌림)이면 어느 커밋의 결과도 아니라 남기지 않음
export const recordLocalCheck = (record: ReviewRecord | null, checks: PlanChecks): ReviewRecord => ({
  ...(record ?? EMPTY),
  ...(checks.head === null
    ? {}
    : { localCheck: { sha: checks.head, passed: checks.results.every((result) => result.passed) } }),
  localCheckPendingSha: null,
});

// 확인 응답 본문의 중요 항목 ("1. 파일:줄 · 중요 · 문제 · 고칠 방향") → "파일:줄 문제"
const IMPORTANT_ITEM = /^\s*\d+[.)]\s*(.+?)\s*·\s*(?:중요|Important)\s*·\s*([^·]+)/i;

export const parseImportantItems = (text: string): readonly string[] =>
  text
    .split("\n")
    .flatMap((line) => {
      const match = IMPORTANT_ITEM.exec(line.replace(/[*`]/g, ""));
      return match?.[1] && match[2] ? [`${match[1].trim()} ${match[2].trim()}`] : [];
    })
    .slice(0, MAX_ITEMS);

// 확인 응답이 끝남: 첫 줄을 읽어 남은 중요 지적 수 (다른 대화의 확인은 반영하지 않음)
export const recordVerify = (record: ReviewRecord, session: string, text: string): ReviewRecord => {
  const summary: FindingSummary | null = parseFindingSummary(text);
  return record.session !== session
    ? record
    : summary
      ? {
          ...record,
          findings: { kind: "counted", important: summary.important },
          openImportant: parseImportantItems(text),
        }
      : // 못 읽으면 지난 목록은 남겨 다음 회차에 넘김
        { ...record, findings: { kind: "unknown" } };
};

// 수정 요청을 보냄
export const recordFix = (record: ReviewRecord, session: string): ReviewRecord =>
  record.session !== session || record.findings.kind === "fixing"
    ? record
    : { ...record, findings: { kind: "fixing" } };

// 리뷰 요청에 넘길 지난 기록 (끝난 리뷰가 없으면 1회차)
export const historyOf = (record: ReviewRecord | null): ReviewHistory | undefined =>
  record && record.rounds > 0
    ? { rounds: record.rounds, reviewedSha: record.reviewedSha, openImportant: record.openImportant }
    : undefined;

// 병합 전 점검 카드 (CR-06)
// action: 이 행 옆 버튼 (로컬 검증 실행)
export type MergeCheckRow = { readonly text: string; readonly warn: boolean; readonly action?: "localCheck" };
export type MergeCheck = {
  readonly title: string;
  readonly rows: readonly MergeCheckRow[];
  readonly warnings: number;
  // 경고가 있을 때 링크: 리뷰 안 함 → 코드 리뷰, 그 밖 → 다시 리뷰
  readonly link: "review" | "rereview" | null;
};

const findingsRow = (findings: ReviewFindings): MergeCheckRow =>
  findings.kind === "counted"
    ? { text: `남은 중요 지적 ${findings.important}개`, warn: findings.important > 0 }
    : findings.kind === "unchecked"
      ? { text: "확인 안 함", warn: true }
      : findings.kind === "unknown"
        ? { text: "지적 수 알 수 없음", warn: true }
        : { text: "수정 뒤 다시 리뷰 필요", warn: true };

// 로컬 검증 행 (CI 없는 PR만): 안 함·실패·이후 커밋은 경고
const localCheckRow = (record: ReviewRecord | null, commitsSinceCheck: number | null): MergeCheckRow => {
  const check = record?.localCheck ?? null;
  return check === null
    ? { text: "로컬 검증 안 함", warn: true, action: "localCheck" }
    : !check.passed
      ? { text: "로컬 검증 실패", warn: true, action: "localCheck" }
      : commitsSinceCheck === null
        ? { text: "로컬 검증 통과 · 이후 커밋 수 알 수 없음", warn: true, action: "localCheck" }
        : commitsSinceCheck > 0
          ? { text: `로컬 검증 뒤 커밋 ${commitsSinceCheck}개`, warn: true, action: "localCheck" }
          : { text: "로컬 검증 통과", warn: false };
};

/**
 * 병합 전 점검: 모르는 상태도 경고로 셈 (결정 D2)
 * @param commitsSince - 마지막 리뷰 이후 푸시된 커밋 수 (기준 커밋을 못 찾으면 null)
 * @param local - 로컬 검증 행 (CI가 있는 PR이면 null — 체크 결과가 PR 카드에 이미 보임)
 */
export const mergeCheckOf = (
  record: ReviewRecord | null,
  commitsSince: number | null,
  local: { readonly commitsSinceCheck: number | null } | null = null,
): MergeCheck => {
  const reviewed = record !== null && record.rounds > 0;
  const rows: readonly MergeCheckRow[] = reviewed
    ? [
        commitsSince === null
          ? { text: `리뷰 ${record.rounds}회 · 리뷰 이후 커밋 수 알 수 없음`, warn: true }
          : { text: `리뷰 ${record.rounds}회 · 리뷰 이후 커밋 ${commitsSince}개`, warn: commitsSince > 0 },
        findingsRow(record.findings),
      ]
    : [{ text: "리뷰 안 함", warn: true }];
  const reviewWarned = rows.some((row) => row.warn);
  const allRows = local ? [...rows, localCheckRow(record, local.commitsSinceCheck)] : rows;
  const warnings = allRows.filter((row) => row.warn).length;
  return {
    title: warnings > 0 ? `병합 전 점검 · 경고 ${warnings}개` : "병합 전 점검 · 통과",
    rows: allRows,
    warnings,
    // 리뷰 링크는 리뷰 쪽 경고일 때만 (로컬 검증은 그 행의 버튼으로)
    link: !reviewWarned ? null : reviewed ? "rereview" : "review",
  };
};
