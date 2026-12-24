import { z } from "zod";
import type { PullRequestInfo } from "./pr.mts";
import { AdoptedFindingSchema } from "./task-ledger.mts";
import { TaskReviewSchema } from "./task-review.mts";

// 작업 계획표: 작업 공간 하나에 진행 중인 계획 0~1개. 사람이 만들고 상태도 사람이 바꿈 (Claude는 제안만)

export const STEP_STATUSES = ["waiting", "active", "done", "skipped"] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];
export const STEP_STATUS_TEXT: Record<StepStatus, string> = {
  waiting: "대기",
  active: "진행",
  done: "끝",
  skipped: "건너뜀",
};

export const FINISH_STEPS = ["verify", "review", "ship"] as const;
export type FinishStep = (typeof FINISH_STEPS)[number];
export const FINISH_STEP_TEXT: Record<FinishStep, string> = { verify: "검증", review: "리뷰", ship: "PR·병합" };

// 사용자 단계는 "s1".., 마무리 단계는 FinishStep 그대로
export type StepId = string;

export const PlanStepSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(80),
  status: z.enum(STEP_STATUSES),
  summary: z.string().max(200).nullable().default(null),
});
export type PlanStep = z.infer<typeof PlanStepSchema>;

export const ChatLinkSchema = z.object({
  tab: z.string().min(1),
  session: z.string().nullable().default(null),
  step: z.string().min(1),
  // 단계 맥락 문구 (시작한 채팅에 붙이면 다음 메시지로 한 번 보냄)
  brief: z.string().max(4000).nullable().default(null),
  sentAt: z.number().nullable().default(null),
});
export type ChatLink = z.infer<typeof ChatLinkSchema>;

export const CheckResultSchema = z.object({
  command: z.string(),
  passed: z.boolean(),
  exitCode: z.number().nullable(),
  tail: z.string().max(4000),
  ms: z.number(),
});
export type CheckResult = z.infer<typeof CheckResultSchema>;

export const PlanChecksSchema = z.object({
  results: z.array(CheckResultSchema),
  // 검사한 작업 트리 지문 (바뀌면 stale)
  tree: z.string().nullable(),
  // 검사한 커밋 (커밋하지 않은 변경 위에서 돌렸으면 null)
  head: z.string().nullable(),
  at: z.number(),
});
export type PlanChecks = z.infer<typeof PlanChecksSchema>;

export const SuggestionSchema = z.object({
  id: z.string().min(1),
  chat: z.string().min(1),
  kind: z.enum(["done", "decision"]),
  step: z.string().nullable(),
  text: z.string().min(1).max(300),
});
export type Suggestion = z.infer<typeof SuggestionSchema>;

export const PlanSchema = z.object({
  goal: z.string().max(2000),
  steps: z.array(PlanStepSchema).max(12).default([]),
  // 지금까지 준 가장 큰 단계 번호 (지운 id 재사용 방지)
  stepSeq: z.number().int().min(0).default(0),
  decisions: z.array(z.string().max(300)).max(20).default([]),
  chats: z.array(ChatLinkSchema).default([]),
  suggestions: z.array(SuggestionSchema).max(10).default([]),
  checks: PlanChecksSchema.nullable().default(null),
  extraChecks: z.array(z.string()).max(10).default([]),
  review: TaskReviewSchema.nullable().default(null),
  // 이 계획에만 더한 리뷰 스킬 (다음 리뷰부터)
  extraSkills: z.array(z.string().max(100)).max(20).default([]),
  // 리뷰 판정에서 고치기로 채택한 지적 (병합 때 원장에 남김)
  adopted: z.array(AdoptedFindingSchema).max(100).default([]),
  pr: z.number().nullable().default(null),
  hiddenFinish: z.array(z.enum(FINISH_STEPS)).default([]),
  createdAt: z.number(),
  closedAt: z.number().nullable().default(null),
  // 병합으로 닫힌 계획 안내("계획이 닫혔어요")를 사람이 [나중에]로 접음
  closedNoticeSeen: z.boolean().default(false),
  draft: z.boolean().default(false),
  // 병합 전 직접 연 고위험 파일
  viewed: z
    .object({ tree: z.string(), paths: z.array(z.string()) })
    .nullable()
    .default(null),
});
export type Plan = z.infer<typeof PlanSchema>;

export const parsePlan = (value: unknown): Plan | null => {
  const parsed = PlanSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export const newPlan = (goal: string, now: number): Plan =>
  PlanSchema.parse({ goal: goal.slice(0, 2000), createdAt: now, draft: true });

// 단계 초안 반영: id s1.., 첫 단계만 진행
export const withDraft = (plan: Plan, steps: readonly string[], decisions: readonly string[]): Plan => {
  // 지운 번호 재사용 방지: 번호는 줄이지 않고 이어서 부여
  const base = plan.steps.reduce((max, s) => Math.max(max, Number(s.id.slice(1)) || 0), plan.stepSeq);
  const next: PlanStep[] = steps
    .map((name) => name.trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 12)
    .map((name, index) => ({
      id: `s${base + index + 1}`,
      name,
      status: index === 0 ? "active" : "waiting",
      summary: null,
    }));
  return {
    ...plan,
    steps: next,
    stepSeq: base + next.length,
    // 바뀐 단계에 붙은 채팅은 새 첫 단계로, 제안은 버림 (마무리 단계는 그대로)
    chats: plan.chats.flatMap((c) => (isFinishStep(c.step) ? [c] : next[0] ? [{ ...c, step: next[0].id }] : [])),
    suggestions: plan.suggestions.filter((x) => x.step === null || isFinishStep(x.step)),
    decisions: decisions
      .map((d) => d.trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, 20),
  };
};

export const startPlan = (plan: Plan): Plan => ({ ...plan, draft: false });

const isFinishStep = (step: StepId | null): boolean => FINISH_STEPS.some((f) => f === step);

// [이대로 시작]: 초안에 붙은 단계 채팅은 첫 단계로 (리뷰·PR 채팅은 그대로), 진행 단계가 없으면 첫 단계 진행
export const beginPlan = (plan: Plan): Plan => {
  const first = plan.steps[0];
  const attached = first
    ? { ...plan, chats: plan.chats.map((c) => (isFinishStep(c.step) ? c : { ...c, step: first.id })) }
    : plan;
  const begun = first && !plan.steps.some((s) => s.status === "active");
  return startPlan(begun ? setStepStatus(attached, first.id, "active") : attached);
};

const mapStep = (plan: Plan, step: StepId, fn: (s: PlanStep) => PlanStep): Plan => ({
  ...plan,
  steps: plan.steps.map((s) => (s.id === step ? fn(s) : s)),
});

export const setStepStatus = (plan: Plan, step: StepId, status: StepStatus, summary?: string): Plan =>
  mapStep(plan, step, (s) => ({ ...s, status, summary: summary === undefined ? s.summary : summary.slice(0, 200) }));

export const renameStep = (plan: Plan, step: StepId, name: string): Plan =>
  mapStep(plan, step, (s) => ({ ...s, name: name.trim().slice(0, 80) || s.name }));

// 순서만 바꿈 (to는 0부터)
export const moveStep = (plan: Plan, step: StepId, to: number): Plan => {
  const moving = plan.steps.find((s) => s.id === step);
  const rest = plan.steps.filter((s) => s.id !== step);
  const at = Math.max(0, Math.min(to, rest.length));
  return moving ? { ...plan, steps: [...rest.slice(0, at), moving, ...rest.slice(at)] } : plan;
};

// 새 id는 지금까지 준 가장 큰 번호 다음 (지운 번호 재사용 안 함)
export const addStep = (plan: Plan, name: string): Plan => {
  const next = plan.steps.reduce((max, s) => Math.max(max, Number(s.id.slice(1)) || 0), plan.stepSeq) + 1;
  const trimmed = name.trim().slice(0, 80);
  return trimmed && plan.steps.length < 12
    ? {
        ...plan,
        stepSeq: next,
        steps: [...plan.steps, { id: `s${next}`, name: trimmed, status: "waiting", summary: null }],
      }
    : plan;
};

// 지운 단계에 붙은 채팅·제안도 함께 뗌
export const removeStep = (plan: Plan, step: StepId): Plan => ({
  ...plan,
  steps: plan.steps.filter((s) => s.id !== step),
  chats: plan.chats.filter((c) => c.step !== step),
  suggestions: plan.suggestions.filter((s) => s.step !== step),
});

// 한 채팅은 한 단계에만 붙으므로 같은 탭 링크는 교체
export const attachChat = (plan: Plan, tab: string, step: StepId): Plan => ({
  ...plan,
  chats: [...plan.chats.filter((c) => c.tab !== tab), { tab, session: null, step, brief: null, sentAt: null }],
});

export const detachChat = (plan: Plan, tab: string): Plan => ({
  ...plan,
  chats: plan.chats.filter((c) => c.tab !== tab),
});

export const linkSession = (plan: Plan, tab: string, session: string): Plan => ({
  ...plan,
  chats: plan.chats.map((c) => (c.tab === tab ? { ...c, session } : c)),
});

// 이 대화의 링크인지: 탭이 닫혀도 세션 id로, 같은 탭이라도 다른 대화(새 대화·다른 지난 대화)는 아님
export const isLinkOf = (link: ChatLink, ref: { tab: string; session: string | null }): boolean =>
  (ref.session !== null && link.session === ref.session) ||
  (link.tab === ref.tab && (link.session === null || link.session === ref.session));

export const chatStepOf = (plan: Plan | null, ref: { tab: string; session: string | null }): StepId | null =>
  plan?.chats.find((c) => isLinkOf(c, ref))?.step ?? null;

// 이 대화의 링크를 모두 뗌 (다른 탭에서 다시 연 대화는 세션 id로 찾은 옛 탭 링크까지)
export const detachRef = (plan: Plan, ref: { tab: string; session: string | null }): Plan => ({
  ...plan,
  chats: plan.chats.filter((c) => !isLinkOf(c, ref)),
});

// 닫은 탭의 시작 전 링크 (세션이 없어 다시 찾을 수 없음): 나중에 같은 id의 탭이 몰래 붙지 않게
export const dropUnstarted = (plan: Plan, tab: string): Plan =>
  plan.chats.some((c) => c.tab === tab && c.session === null)
    ? { ...plan, chats: plan.chats.filter((c) => c.tab !== tab || c.session !== null) }
    : plan;

// 저장된 계획의 시작 전 링크: 탭은 복원하지 않고 탭 id는 실행마다 다시 매겨져 다음 실행의 다른 채팅이 몰래 붙음
export const withoutUnstartedLinks = (plan: Plan): Plan =>
  plan.chats.some((c) => c.session === null) ? { ...plan, chats: plan.chats.filter((c) => c.session !== null) } : plan;

export const suggest = (plan: Plan, s: Omit<Suggestion, "id">): Plan => {
  const id = `${s.chat}:${s.kind}:${s.step ?? ""}`;
  return { ...plan, suggestions: [...plan.suggestions.filter((x) => x.id !== id), { ...s, id }].slice(-10) };
};

export const dismissSuggestion = (plan: Plan, id: string): Plan => ({
  ...plan,
  suggestions: plan.suggestions.filter((s) => s.id !== id),
});

// 수락: 끝 제안은 단계를 끝으로, 확정 제안은 확정 사항에 더함
export const acceptSuggestion = (plan: Plan, id: string): Plan => {
  const found = plan.suggestions.find((s) => s.id === id);
  const left = dismissSuggestion(plan, id);
  return !found
    ? plan
    : found.kind === "decision"
      ? { ...left, decisions: [...left.decisions, found.text.slice(0, 300)].slice(0, 20) }
      : found.step
        ? setStepStatus(left, found.step, "done", found.text)
        : left;
};

export const closePlan = (plan: Plan, now: number): Plan => ({ ...plan, closedAt: now });

export const isOpenPlan = (plan: Plan | null): plan is Plan =>
  plan !== null && plan.closedAt === null && (!plan.draft || plan.steps.length > 0);

export const currentStepOf = (plan: Plan): PlanStep | null =>
  plan.steps.find((s) => s.status === "active") ?? plan.steps.find((s) => s.status === "waiting") ?? null;

export const PLAN_STEP_FENCE = "ade-step";
export const PLAN_ATTACH_TITLE = "이 대화를 작업 계획의 한 단계로 이어 갑니다.";

const stepText = (plan: Plan, s: PlanStep, index: number, here: boolean): string => {
  const mark =
    s.status === "done" ? `(끝${s.summary ? `: ${s.summary}` : ""})` : s.status === "skipped" ? "(건너뜀)" : "";
  const text = `${index + 1} ${s.name}${mark}`;
  return here ? `[${text} ← 이 대화]` : text;
};

export const BRIEF_MAX = 4000;

// 본문이 넘치면 본문만 잘라 끝의 ade-step 규칙은 지킴 (ChatLink.brief 상한)
const fitBrief = (body: string, tail: string): string =>
  `${body}\n${tail}`.length <= BRIEF_MAX
    ? `${body}\n${tail}`
    : `${body.slice(0, BRIEF_MAX - tail.length - 1)}\n${tail}`;

// 작업 맥락 문구: 단계 채팅은 단계 목록까지, 리뷰 채팅은 목표·확정 사항만
export const briefOf = (plan: Plan, step: StepId, kind: "step" | "review"): string => {
  const head = [`목표: ${plan.goal}`, `확정 사항: ${plan.decisions.length ? plan.decisions.join(" · ") : "없음"}`];
  const index = plan.steps.findIndex((s) => s.id === step);
  return kind === "review"
    ? fitBrief(
        ["이 대화는 ADE 작업 계획의 변경을 검토합니다.", ...head].join("\n"),
        "구현 대화 내용 없이 변경 전체를 보세요.",
      )
    : fitBrief(
        [
          "이 대화는 ADE 작업 계획의 한 단계입니다.",
          ...head,
          `단계: ${plan.steps.map((s, i) => stepText(plan, s, i, i === index)).join(" · ")}`,
          ...(index >= 0
            ? [`이 대화의 범위는 ${index + 1}단계입니다. 다른 단계 일은 하지 말고 필요하면 말해 주세요.`]
            : []),
        ].join("\n"),
        [
          // 마무리 단계(검증·리뷰·PR)는 끝 제안을 받지 않음
          ...(isFinishStep(step)
            ? []
            : [
                `이 단계가 끝났다고 보면 답 끝에 \`\`\`${PLAN_STEP_FENCE} 코드 블록으로 {"done":true,"summary":"한 줄"}을 쓰세요.`,
              ]),
          `확정 사항을 바꿔야 하면 \`\`\`${PLAN_STEP_FENCE} 블록에 {"decision":"새 확정 사항"}을 쓰세요. 사용자가 승인해야 반영됩니다.`,
        ].join("\n"),
      );
};

const StepBlockSchema = z.union([
  z.object({ done: z.literal(true), summary: z.string().min(1).max(200) }).strict(),
  z.object({ decision: z.string().min(1).max(300) }).strict(),
]);

// Claude 답에서 ade-step 블록 읽기 (없거나 깨지면 null)
export const parseStepBlock = (
  text: string,
): { readonly done: true; readonly summary: string } | { readonly decision: string } | null => {
  const body = new RegExp("```" + PLAN_STEP_FENCE + "\\s*\\n([\\s\\S]*?)```").exec(text)?.[1];
  const json = (() => {
    try {
      return body === undefined ? null : (JSON.parse(body) as unknown);
    } catch {
      return null;
    }
  })();
  const parsed = StepBlockSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
};

export type ChecksFreshness = "none" | "fresh" | "stale" | "unknown";

// 지문을 못 읽었으면(null) 같은지 알 수 없음 (둘 다 null이어도 같은 코드라 할 수 없음)
export const checksFreshness = (checks: PlanChecks | null, tree: string | null): ChecksFreshness =>
  checks === null
    ? "none"
    : checks.tree === null || tree === null
      ? "unknown"
      : checks.tree === tree
        ? "fresh"
        : "stale";

// PR 요청에 넣을 계획 내용 (목업 24-10c): Claude가 PR 본문의 Testing·Risk·How to revert를 채움
export type PlanPrContext = {
  readonly goal: string;
  readonly steps: readonly { readonly name: string; readonly summary: string | null }[];
  readonly decisions: readonly string[];
  readonly checks: readonly { readonly command: string; readonly passed: boolean }[];
  // 검사한 트리와 지금 트리가 같은지 (모르면 unknown)
  readonly freshness: ChecksFreshness;
};

export const planPrContextOf = (plan: Plan, tree: string | null): PlanPrContext => ({
  goal: plan.goal,
  steps: plan.steps.map((s) => ({ name: s.name, summary: s.summary })),
  decisions: plan.decisions,
  checks: plan.checks?.results.map((r) => ({ command: r.command, passed: r.passed })) ?? [],
  freshness: checksFreshness(plan.checks, tree),
});

/**
 * 계획에 기록할 PR 번호: 열린 계획에 아직 PR이 없고, 지금 브랜치에서 확인한 열린 PR일 때만
 * @param prBranch - PR을 확인한 브랜치 (브랜치를 바꾼 직후의 옛 조회 결과를 거름)
 */
export const prToRecordOf = (
  plan: Plan | null,
  pr: Pick<PullRequestInfo, "number" | "state"> | null,
  prBranch: string | null,
  branch: string | null,
): number | null =>
  isOpenPlan(plan) &&
  plan.pr === null &&
  pr !== null &&
  (pr.state === "open" || pr.state === "draft") &&
  branch !== null &&
  prBranch === branch
    ? pr.number
    : null;

// package.json scripts에서 검사 명령 후보 (build는 검사가 아니라 제외)
export const checkCandidatesOf = (scripts: readonly string[]): readonly string[] =>
  (
    [
      ["typecheck", "npm run typecheck"],
      ["test", "npm test"],
      ["lint", "npm run lint"],
    ] as const
  )
    .filter(([name]) => scripts.includes(name))
    .map(([, command]) => command);

// 검사 실패 고치기 요청 첫 줄 (대화에서 요약 블록으로 보이는 표식이라 바꾸면 지난 대화 표시가 깨짐)
export const CHECK_FIX_TITLE = "ADE가 돌린 검사가 실패했어요. 고쳐 주세요.";

/**
 * 실패한 검사 하나를 고치게 하는 요청: 명령과 출력 끝부분 (출력 안의 ```에 막히지 않게 울타리를 더 길게)
 */
export const checkFixRequestOf = (result: CheckResult): string => {
  const fence = "`".repeat(Math.max(3, ...(result.tail.match(/`+/g) ?? []).map((run) => run.length + 1)));
  return [
    [CHECK_FIX_TITLE, `명령: ${result.command}`, `종료 코드: ${result.exitCode ?? "없음"}`].join("\n"),
    `출력 끝부분:\n${fence}\n${result.tail}\n${fence}`,
    [
      "진행 방법:",
      "1. 출력으로 원인을 찾아 고치세요. 검사를 끄거나 테스트를 지워서 통과시키지 마세요.",
      "2. 고친 뒤 같은 명령을 다시 돌려 통과하는지 알려 주세요.",
      "3. 커밋·푸시는 하지 마세요.",
    ].join("\n"),
  ].join("\n\n");
};
