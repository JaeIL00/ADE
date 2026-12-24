import { z } from "zod";
import { isSensitivePath } from "./review-request.mts";

// 작업 리뷰 (목업 23-G-06 ~ 08, R2): 리뷰어 Claude의 지적을 사람이 판정하고, 고칠 것만 구현 대화로 보냄

export const SEVERITIES = ["important", "normal", "minor"] as const;
export type Severity = (typeof SEVERITIES)[number];
export const SEVERITY_TEXT: Record<Severity, string> = { important: "중요", normal: "보통", minor: "사소" };

export const VERDICTS = ["fix", "dismiss", "later"] as const;
export type Verdict = (typeof VERDICTS)[number];
export const VERDICT_TEXT: Record<Verdict, string> = { fix: "고치기", dismiss: "기각", later: "나중" };

export const FindingSchema = z.object({
  id: z.string().min(1).max(40),
  severity: z.enum(SEVERITIES),
  title: z.string().min(1).max(300),
  // 파일:줄 (모르면 null)
  where: z.string().max(300).nullable(),
  // 어느 리뷰가 찾았는지 (예: 보안 리뷰)
  skill: z.string().max(100).nullable(),
  // 관련 완료 기준 번호 (1부터, 없으면 null)
  criterion: z.number().int().min(1).nullable(),
  // 지적 유형 (영어 kebab-case, 같은 유형이 여러 PR에서 채택되면 규칙 승격 제안 — R3)
  kind: z.string().max(60).nullable().default(null),
  verdict: z.enum(VERDICTS),
  // 기각 사유 (중요 지적 기각은 필수)
  reason: z.string().max(1000).nullable(),
});
export type Finding = z.infer<typeof FindingSchema>;

export const ReviewSkillSchema = z.object({ name: z.string().min(1).max(100), reason: z.string().max(200) });
export type ReviewSkill = z.infer<typeof ReviewSkillSchema>;

export const TaskReviewSchema = z.object({
  // running: 리뷰 대화가 도는 중 · done: 지적을 읽음 · unreadable: 결과를 못 읽음·대화가 멈춤 · skipped: 이번 PR만 건너뜀 (Q-4)
  state: z.enum(["running", "done", "unreadable", "skipped"]),
  // 끝난 리뷰 수 (2번째부터 "(2번째)")
  round: z.number().int().min(0),
  // 리뷰 대화 탭 id (읽기 전용 탭)
  chat: z.string().nullable(),
  // 리뷰한 대상: PR이면 푸시된 HEAD, 원격이 없으면 작업 트리 지문
  target: z.string().nullable(),
  skills: z.array(ReviewSkillSchema).readonly(),
  findings: z.array(FindingSchema).readonly(),
  // 고칠 것을 구현 대화로 보낸 때 (보낸 뒤엔 다시 리뷰할 때까지 판정 잠김)
  sentAt: z.number().nullable(),
  // 아직 답이 오지 않은 지적 목록 요청 수 (도는 중 스킬을 더하면 늘어남, 0이 되면 끝)
  pending: z.number().int().min(0).default(1),
});
export type TaskReview = z.infer<typeof TaskReviewSchema>;

// 판정 기본값 (23-G-07): 중요·보통은 고치기, 사소는 나중
export const defaultVerdict = (severity: Severity): Verdict => (severity === "minor" ? "later" : "fix");

// 중요 지적 기각은 사유가 있어야 함 (23-G-07b)
export const needsReason = (finding: Finding): boolean =>
  finding.severity === "important" && finding.verdict === "dismiss" && !finding.reason?.trim();

// 고치지 않은 중요 지적 (Q-1 병합 차단): 사유 있는 기각만 통과
export const openImportantOf = (review: TaskReview | null): readonly Finding[] =>
  review?.state === "done"
    ? review.findings.filter(
        (finding) => finding.severity === "important" && (finding.verdict !== "dismiss" || needsReason(finding)),
      )
    : [];

export const fixesOf = (review: TaskReview | null): readonly Finding[] =>
  review?.findings.filter((finding) => finding.verdict === "fix") ?? [];

// 중요한 것부터 (같은 등급은 받은 순서)
export const sortedFindings = (findings: readonly Finding[]): readonly Finding[] =>
  [...findings].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));

/**
 * 리뷰 스킬 계획 (Q-3, 규칙 우선): 저장소 설정 스킬 + 보안 영향이면 보안 리뷰 + 사람이 더한 스킬
 * shortcut: 모델 제안(◆)은 없음 — 규칙과 사람만, 제안 품질이 필요해지면 R3에서
 */
export const reviewPlanOf = (input: {
  readonly configured: readonly string[];
  readonly extra: readonly string[];
  readonly security: boolean;
  readonly changed: readonly string[];
}): readonly ReviewSkill[] => {
  const clean = (name: string): string => name.trim().replace(/^\//, "");
  const planned: readonly ReviewSkill[] = [
    ...input.configured.map((name) => ({ name: clean(name), reason: "저장소 설정" })),
    ...(input.security || input.changed.some(isSensitivePath)
      ? [{ name: "security-review", reason: "보안 규칙 · 보안 영향이 있는 파일이 바뀜" }]
      : []),
    ...input.extra.map((name) => ({ name: clean(name), reason: "직접 더함" })),
  ];
  return planned.filter(
    (skill, index) =>
      skill.name !== "" && !/\s/.test(skill.name) && planned.findIndex((item) => item.name === skill.name) === index,
  );
};

// 지적 목록 요청 (첫 줄이 표식: 리뷰 대화에서 이 턴의 답을 지적으로 읽음)
export const FINDINGS_TITLE = "리뷰 결과를 지적 목록으로 정리해 주세요.";
export const FINDINGS_FENCE = "ade-findings";

const FINDINGS_FORMAT = [
  `마지막에 \`\`\`${FINDINGS_FENCE} 코드 블록 하나로 JSON 배열을 쓰세요. 항목마다:`,
  '{"severity":"important|normal|minor","title":"한 줄 문제","where":"파일:줄 또는 null","skill":"찾은 리뷰 이름 또는 null","criterion":관련 완료 기준 번호 또는 null,"kind":"유형 이름"}',
  "kind: 문제 유형을 영어 kebab-case 2~4단어로 (예: hardcoded-secret, missing-null-check). 같은 유형이면 늘 같은 이름을 쓰세요.",
  "severity: important = 병합 전에 고쳐야 함, normal = 고치는 게 좋음, minor = 취향·사소함. 지적이 없으면 빈 배열 []을 쓰세요.",
  "각 지적은 실제 코드·diff와 대조해 사실인 것만 남기고, 같은 유형은 하나로 묶으세요. 코드는 수정하지 마세요.",
].join("\n");

const criteriaLines = (criteria: readonly string[]): readonly string[] =>
  criteria.length > 0 ? ["완료 기준:", ...criteria.map((text, index) => `${index + 1}. ${text}`), ""] : [];

/**
 * 지적 목록 요청
 * @param scope - PR이면 이 대화의 리뷰 결과를 합침, 원격이 없으면 기준 대비 변경을 직접 리뷰
 * @param criteria - 완료 기준 문장 (지적과 기준을 잇게)
 */
export const findingsRequest = (
  scope: { readonly pr: number } | { readonly base: string; readonly mergeBase: string | null },
  criteria: readonly string[],
  // 이 저장소에서 이미 쓴 지적 유형 (같은 유형이면 같은 이름을 고르게)
  knownKinds: readonly string[] = [],
  // 이 저장소의 병합 뒤 사고 (사고 보관함: 같은 실수가 없는지 리뷰어가 보게)
  incidents: readonly string[] = [],
): string =>
  [
    FINDINGS_TITLE,
    "",
    "pr" in scope
      ? `이 대화의 PR #${scope.pr} 리뷰 결과(여러 리뷰라면 모두)를 하나의 목록으로 합치고 중복을 없애세요.`
      : `기준 브랜치 ${scope.base} 대비 바뀐 내용(\`git diff ${scope.mergeBase ?? scope.base}\`, 커밋하지 않은 변경 포함)을 직접 리뷰하세요. 이 변경을 쓰지 않은 리뷰어로서 버그·보안·회귀를 찾으세요.`,
    "",
    ...criteriaLines(criteria),
    FINDINGS_FORMAT,
    ...(knownKinds.length > 0 ? [`이 저장소에서 이미 쓴 유형 이름: ${knownKinds.slice(0, 30).join(", ")}`] : []),
    ...(incidents.length > 0
      ? ["", "이 저장소에서 병합 뒤 문제가 됐던 변경입니다. 같은 실수가 없는지 함께 보세요:", ...incidents.map((line) => `- ${line}`)]
      : []),
  ].join("\n");

const FENCE = new RegExp(`\`\`\`${FINDINGS_FENCE}\\s*\\n([\\s\\S]*?)\`\`\``);

// 한글 등급도 받음
const SEVERITY_ALIAS: Readonly<Record<string, Severity>> = {
  important: "important",
  중요: "important",
  normal: "normal",
  보통: "normal",
  minor: "minor",
  nit: "minor",
  사소: "minor",
};

const RawFindingSchema = z.object({
  severity: z.string(),
  title: z.string().min(1),
  where: z.string().nullish(),
  skill: z.string().nullish(),
  criterion: z.number().int().min(1).nullish(),
  kind: z.string().nullish(),
});

// 유형 이름 정리: 소문자 kebab-case만 (모르면 null)
const kindOf = (value: string | null | undefined): string | null => {
  const kind = (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return kind === "" ? null : kind;
};

/**
 * 답의 지적 목록 블록 → 판정 기본값을 채운 지적
 * @returns 블록이 없거나 JSON이 깨졌으면 null (빈 배열은 "지적 없음")
 */
export const parseFindings = (text: string): readonly Finding[] | null => {
  const body = FENCE.exec(text)?.[1];
  const parsed = ((): unknown => {
    try {
      return body === undefined ? null : JSON.parse(body);
    } catch {
      return null;
    }
  })();
  return Array.isArray(parsed)
    ? parsed
        .map((item) => RawFindingSchema.safeParse(item))
        .flatMap((result) => (result.success ? [result.data] : []))
        .map((raw, index): Finding => {
          const severity = SEVERITY_ALIAS[raw.severity.trim().toLowerCase()] ?? "normal";
          return {
            id: `f${index + 1}`,
            severity,
            title: raw.title.slice(0, 300),
            where: raw.where?.slice(0, 300) ?? null,
            skill: raw.skill?.slice(0, 100) ?? null,
            criterion: raw.criterion ?? null,
            kind: kindOf(raw.kind),
            verdict: defaultVerdict(severity),
            reason: null,
          };
        })
    : null;
};

// 고칠 지적을 구현 대화로 (첫 줄이 표식: 출처 블록·가짜 에이전트가 읽음)
export const REVIEW_FIX_TITLE = "리뷰 지적을 고쳐 주세요.";
export const reviewFixMessage = (findings: readonly Finding[]): string =>
  [
    REVIEW_FIX_TITLE,
    "",
    ...findings.map(
      (finding) => `- [${SEVERITY_TEXT[finding.severity]}] ${finding.title}${finding.where ? ` · ${finding.where}` : ""}`,
    ),
    "",
    "목록 밖의 변경은 하지 마세요. 고친 뒤 관련 완료 기준 명령을 다시 실행해 결과를 보여 주세요. 커밋·푸시는 하지 마세요.",
  ].join("\n");

// 기각 사유 PR 댓글 (23-G-07b: PR 댓글과 판정 기록에 남음)
export const dismissCommentOf = (findings: readonly Finding[]): string | null => {
  const dismissed = findings.filter((finding) => finding.verdict === "dismiss" && finding.reason?.trim());
  return dismissed.length > 0
    ? [
        "ADE 리뷰 지적 기각:",
        ...dismissed.map(
          (finding) => `- [${SEVERITY_TEXT[finding.severity]}] ${finding.title} — ${finding.reason?.trim() ?? ""}`,
        ),
      ].join("\n")
    : null;
};
