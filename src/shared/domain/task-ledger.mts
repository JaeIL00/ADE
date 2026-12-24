import { z } from "zod";
import type { Finding } from "./task-review.mts";

// 병합 원장 (R3, 목업 23-G-10·11): 저장소마다 병합한 작업·채택한 지적·병합 뒤 문제를 쌓아 순환을 돌림
// 작업 기록은 다음 대화가 새 작업으로 덮어써서, 작업을 넘어 남아야 하는 사실은 여기에

// 병합 뒤 감시 기간 (기획 §7: 7일로 통일)
export const WATCH_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
// 같은 유형이 이 수의 서로 다른 병합에서 채택되면 규칙 승격 제안
export const PROMOTE_AFTER = 2;
// 쌓아 두는 병합 수 (오래된 것부터 버림)
const MAX_ENTRIES = 200;

export const AdoptedFindingSchema = z.object({
  kind: z.string().max(60),
  title: z.string().max(300),
  severity: z.enum(["important", "normal", "minor"]),
  where: z.string().max(300).nullable(),
});
export type AdoptedFinding = z.infer<typeof AdoptedFindingSchema>;

export const LedgerEntrySchema = z.object({
  // 브랜치#PR번호 (원격이 없으면 브랜치#local)
  id: z.string().max(400),
  goal: z.string().max(2000),
  branch: z.string().max(300),
  pr: z.number().int().nullable(),
  base: z.string().max(300).nullable(),
  // 병합한 코드의 커밋 (규칙이 과거 실수에서 실패하는지 확인할 때 씀)
  head: z.string().max(64).nullable(),
  // 병합하지 않고 [계획 닫기]로 닫은 계획은 null (감시·되돌림 판정에서 뺌)
  mergedAt: z.number().nullable(),
  // 고치기로 판정한 지적 (유형이 있는 것만)
  findings: z.array(AdoptedFindingSchema).readonly(),
  // 병합 뒤 문제 (사고 보관함): 사람이 [문제 있었음]으로 남기거나 되돌림 커밋을 찾음
  problem: z.object({ at: z.number(), note: z.string().max(1000) }).nullable(),
  // 막힌 병합을 우회한 사유 (PR이 없으면 댓글을 남길 곳이 여기뿐)
  bypass: z.string().max(1000).nullish(),
});
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;

export const LedgerSchema = z.object({
  entries: z.array(LedgerEntrySchema).readonly().default([]),
  // 규칙 PR을 만들었거나 닫은 유형 (다시 제안하지 않음)
  settled: z.array(z.string()).readonly().default([]),
});
export type Ledger = z.infer<typeof LedgerSchema>;

export const EMPTY_LEDGER: Ledger = { entries: [], settled: [] };

/**
 * 저장된 값 검증 (다른 버전이 썼을 수 있음)
 * @returns 형식이 다르면 빈 원장
 */
export const parseLedger = (value: unknown): Ledger => {
  const parsed = LedgerSchema.safeParse(value);
  return parsed.success ? parsed.data : EMPTY_LEDGER;
};

export const entryIdOf = (branch: string, pr: number | null): string => `${branch}#${pr ?? "local"}`;

// 판정에서 고치기로 채택한 지적 (사소는 규칙감이 아니라 뺌)
export const adoptedOf = (findings: readonly Finding[]): readonly AdoptedFinding[] =>
  findings.flatMap((finding) =>
    finding.verdict === "fix" && finding.kind && finding.severity !== "minor"
      ? [{ kind: finding.kind, title: finding.title, severity: finding.severity, where: finding.where }]
      : [],
  );

// 병합 기록 (같은 id면 바꾸지 않음 — 병합은 한 번)
export const withMerge = (ledger: Ledger, entry: LedgerEntry): Ledger =>
  ledger.entries.some((item) => item.id === entry.id)
    ? ledger
    : { ...ledger, entries: [...ledger.entries, entry].slice(-MAX_ENTRIES) };

export const withProblem = (ledger: Ledger, id: string, note: string, at: number): Ledger => ({
  ...ledger,
  entries: ledger.entries.map((entry) =>
    entry.id === id && !entry.problem ? { ...entry, problem: { at, note } } : entry,
  ),
});

export const withSettled = (ledger: Ledger, kind: string): Ledger =>
  ledger.settled.includes(kind) ? ledger : { ...ledger, settled: [...ledger.settled, kind] };

// 이미 쓴 유형 이름 (리뷰어가 같은 이름을 고르게 지적 목록 요청에 넘김)
export const knownKindsOf = (ledger: Ledger): readonly string[] => [
  ...new Set(ledger.entries.flatMap((entry) => entry.findings.map((finding) => finding.kind))),
];

export type Promotion = {
  readonly kind: string;
  // 가장 최근 지적 문장
  readonly title: string;
  // 그 유형을 채택한 병합 (오래된 순)
  readonly entries: readonly LedgerEntry[];
};

/**
 * 규칙 승격 제안 (23-G-11): 이 병합이 채택한 유형 중 서로 다른 병합에서 2번 이상 채택된 것
 * @returns 없으면 null (정리한 유형은 빼고, 여럿이면 가장 많이 반복된 것)
 */
export const promotionFor = (ledger: Ledger, id: string): Promotion | null => {
  const entry = ledger.entries.find((item) => item.id === id);
  const candidates = [...new Set(entry?.findings.map((finding) => finding.kind) ?? [])]
    .filter((kind) => !ledger.settled.includes(kind))
    .map((kind) => {
      const entries = ledger.entries.filter((item) => item.findings.some((finding) => finding.kind === kind));
      const title = entries.at(-1)?.findings.find((finding) => finding.kind === kind)?.title ?? kind;
      return { kind, title, entries };
    })
    .filter((promotion) => promotion.entries.length >= PROMOTE_AFTER)
    .sort((a, b) => b.entries.length - a.entries.length);
  return candidates[0] ?? null;
};

// 감시 남은 날 (0이면 끝, 병합하지 않은 기록은 감시하지 않음 — 되돌림 조회도 이 값으로 막음)
export const watchDaysLeft = (entry: Pick<LedgerEntry, "mergedAt">, now: number): number =>
  entry.mergedAt === null ? 0 : Math.max(0, Math.ceil((entry.mergedAt + WATCH_DAYS * DAY_MS - now) / DAY_MS));

// 기준 브랜치의 되돌림 커밋에서 이 병합을 가리키는 표지 (squash 제목 "(#42)", 로컬 병합 "Merge branch 'x'")
export const revertNeedlesOf = (entry: Pick<LedgerEntry, "branch" | "pr">): readonly string[] =>
  entry.pr !== null
    ? [`(#${entry.pr})`, `#${entry.pr} `, `/${entry.branch}`]
    : [`'${entry.branch}'`, `/${entry.branch}`];

// 되돌림 커밋 제목인지 + 이 병합을 가리키는지
export const isRevertOf = (subject: string, needles: readonly string[]): boolean =>
  /^Revert "/.test(subject) && needles.some((needle) => subject.includes(needle));

const refOf = (entry: LedgerEntry): string =>
  `${entry.pr !== null ? `PR #${entry.pr}` : entry.branch}${entry.head ? ` (커밋 ${entry.head.slice(0, 12)})` : ""}`;

/**
 * 규칙 PR 요청 (새 작업 공간의 첫 요청): 어느 층에서 막을지 고르고, 새 검사가 과거 실수에서 실패하는지 먼저 확인
 * shortcut: 과거 실수 커밋 확인은 Claude에게 맡김 — ADE가 직접 돌려 보려면 커밋별 체크아웃 실행기가 필요
 */
export const rulePromotionRequest = (promotion: Promotion): string =>
  [
    `반복된 리뷰 지적을 규칙으로 막아 주세요: ${promotion.title} (유형 ${promotion.kind})`,
    "",
    `이 지적은 ${promotion.entries.length}번의 병합에서 고쳤습니다:`,
    ...promotion.entries.map((entry) => {
      const finding = entry.findings.find((item) => item.kind === promotion.kind);
      return `- ${refOf(entry)} · ${finding?.title ?? ""}${finding?.where ? ` · ${finding.where}` : ""}`;
    }),
    "",
    "진행 방법:",
    "1. 막을 층을 이 순서로 고르세요: 아키텍처(경계·타입 설계) > 타입 검사·린트 규칙 > 테스트 > REVIEW.md 리뷰 규칙. 앞의 층으로 막을 수 있으면 뒤로 내려가지 마세요.",
    "2. 규칙을 추가하기 전에, 위 커밋에서 고치기 전 코드(부모 커밋)에 새 검사를 돌려 실제로 실패하는지 확인하고 결과를 보여 주세요. 실패하지 않으면 규칙을 고치세요.",
    "3. 지금 코드에서는 새 검사가 통과해야 합니다.",
    "4. 끝나면 커밋하고 PR을 만들어 주세요. 병합은 하지 마세요.",
  ].join("\n");

/**
 * 되돌리기 요청 (새 작업 공간의 첫 요청): 병합한 변경을 되돌리는 브랜치와 PR
 */
export const revertRequest = (entry: LedgerEntry): string =>
  [
    `병합한 변경을 되돌려 주세요: ${entry.goal.split("\n")[0] ?? ""} (${refOf(entry)})`,
    "",
    "진행 방법:",
    entry.pr !== null
      ? `1. \`gh pr view ${entry.pr} --json mergeCommit\`로 병합 커밋을 찾고, 기준 브랜치${entry.base ? ` ${entry.base}` : ""} 최신에서 그 커밋을 \`git revert\`하세요 (병합 커밋이면 -m 1).`
      : `1. 기준 브랜치${entry.base ? ` ${entry.base}` : ""}에서 브랜치 '${entry.branch}'를 병합한 커밋을 찾아 \`git revert\`하세요 (병합 커밋이면 -m 1).`,
    "2. 충돌이 나면 멈추고 어떤 파일이 충돌했는지 알려 주세요.",
    `3. 테스트·타입 검사를 실행해 결과를 보여 주세요.${entry.pr !== null ? " 그다음 PR을 만들어 주세요. 병합은 하지 마세요." : ""}`,
  ].join("\n");

// 사고 보관함 한 줄 (지적 목록 요청에 넘겨 리뷰어가 같은 사고를 다시 보게)
export const incidentLines = (ledger: Ledger): readonly string[] =>
  ledger.entries
    .filter((entry) => entry.problem !== null)
    .slice(-5)
    .map((entry) => `${refOf(entry)}: ${entry.problem?.note ?? ""}`);
