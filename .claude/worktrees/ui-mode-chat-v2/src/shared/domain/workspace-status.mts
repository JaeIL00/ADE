import { z } from "zod";

// 작업 공간 상태 문법 (설계 5.1): 작업 공간마다 우선순위가 가장 높은 상태 하나

// 첫 요청 글자 수 (요약에 싣는 만큼)
export const FIRST_PROMPT_MAX = 300;

// Agent Host가 Main에 직접 보내는 대화 상태 요약 (렌더러가 휴면해도 레일·알림 유지)
export const AgentStatusSummarySchema = z.object({
  running: z.boolean(),
  // 이번 턴 시작 시각 (응답 중일 때)
  turnStartedAt: z.number().nullable(),
  pendingApprovals: z.number().int().min(0),
  pendingQuestions: z.number().int().min(0),
  // 가장 오래 기다린 승인·질문이 생긴 시각 (⌥⌘A 순서·"승인 1 · 5분")
  waitingSince: z.number().nullable(),
  // 첫 승인 요청 요약 ("Bash: npm test")
  approvalTitle: z.string().max(200).nullable(),
  error: z.boolean(),
  // 한도 대기: 풀리는 시각 (초), 모르면 0
  rateLimitResetAt: z.number().nullable(),
  lastTurnEndAt: z.number().nullable(),
  // 마지막 응답 한 줄 (개요 카드·완료 알림)
  lastText: z.string().max(300).nullable(),
  // 지금 대화 세션 (휴면한 화면을 깨울 때 이어서 엶)
  sessionId: z.string().nullable(),
  // 지금 대화의 첫 요청 (작업 공간이 무엇을 하려고 시작됐는지, 설계 v0.4 — 레일 hover 카드·그리드 칸 머리)
  firstPrompt: z.string().max(FIRST_PROMPT_MAX).nullable(),
  // 응답 중인데 한동안 새 출력이 없음: 마지막 출력 시각과 그때 실행 중이던 도구
  quietSince: z.number().nullable(),
  quietTool: z.string().max(100).nullable(),
});
export type AgentStatusSummary = z.infer<typeof AgentStatusSummarySchema>;

export const IDLE_AGENT_STATUS: AgentStatusSummary = {
  running: false,
  turnStartedAt: null,
  pendingApprovals: 0,
  pendingQuestions: 0,
  waitingSince: null,
  approvalTitle: null,
  error: false,
  rateLimitResetAt: null,
  lastTurnEndAt: null,
  lastText: null,
  sessionId: null,
  firstPrompt: null,
  quietSince: null,
  quietTool: null,
};

// 둘 중 작은 값 (없는 쪽은 무시)
const earliest = (a: number | null, b: number | null): number | null =>
  a === null ? b : b === null ? a : Math.min(a, b);

// 둘 중 큰 값 (없는 쪽은 무시)
const latest = (a: number | null, b: number | null): number | null =>
  a === null ? b : b === null ? a : Math.max(a, b);

/**
 * 작업 공간 하나의 대화 탭 요약을 합침 (레일·알림·개요는 작업 공간 단위)
 * 응답 중·오류는 하나라도, 승인·질문은 합, 세션·첫 요청은 첫 탭 것 (없으면 다음 탭), 마지막 응답은 가장 늦게 끝난 탭
 * @param summaries - 첫 탭부터 탭 순서
 */
export const mergeAgentStatuses = (summaries: readonly AgentStatusSummary[]): AgentStatusSummary =>
  summaries.length <= 1
    ? (summaries[0] ?? IDLE_AGENT_STATUS)
    : summaries.reduce((merged, next) => ({
        running: merged.running || next.running,
        turnStartedAt: earliest(merged.turnStartedAt, next.turnStartedAt),
        pendingApprovals: merged.pendingApprovals + next.pendingApprovals,
        pendingQuestions: merged.pendingQuestions + next.pendingQuestions,
        waitingSince: earliest(merged.waitingSince, next.waitingSince),
        approvalTitle: merged.approvalTitle ?? next.approvalTitle,
        error: merged.error || next.error,
        rateLimitResetAt: latest(merged.rateLimitResetAt, next.rateLimitResetAt),
        lastTurnEndAt: latest(merged.lastTurnEndAt, next.lastTurnEndAt),
        lastText:
          (next.lastTurnEndAt ?? 0) > (merged.lastTurnEndAt ?? 0)
            ? (next.lastText ?? merged.lastText)
            : merged.lastText,
        sessionId: merged.sessionId ?? next.sessionId,
        firstPrompt: merged.firstPrompt ?? next.firstPrompt,
        quietSince: earliest(merged.quietSince, next.quietSince),
        quietTool:
          earliest(merged.quietSince, next.quietSince) === merged.quietSince ? merged.quietTool : next.quietTool,
      }));

/**
 * agent Host가 죽은 뒤의 요약: 진행 중인 턴·승인·질문은 사라졌으므로 지움 (마지막 응답·대화·첫 요청은 유지)
 * 그대로 두면 응답 중으로 남아 동시 응답 한도·창 닫기 확인이 틀어졌음
 */
export const statusAfterAgentLost = (summary: AgentStatusSummary): AgentStatusSummary => ({
  ...summary,
  running: false,
  turnStartedAt: null,
  pendingApprovals: 0,
  pendingQuestions: 0,
  waitingSince: null,
  approvalTitle: null,
  quietSince: null,
  quietTool: null,
});

// 설정 스크립트 진행 (6.1)
export const SetupPhaseSchema = z.object({
  phase: z.enum(["running", "failed", "done"]),
  // 지금 단계 문구 ("npm ci")
  label: z.string().max(200),
  exitCode: z.number().nullable(),
});
export type SetupPhase = z.infer<typeof SetupPhaseSchema>;

export type WorkspaceState =
  | { readonly kind: "approval"; readonly count: number; readonly since: number | null }
  | { readonly kind: "question"; readonly count: number; readonly since: number | null }
  | { readonly kind: "error" }
  | { readonly kind: "rateLimit"; readonly resetAt: number | null }
  // quiet: 응답 중인데 한동안 새 출력이 없음 (마지막 출력 시각·실행 중인 도구)
  | {
      readonly kind: "running";
      readonly since: number | null;
      readonly quiet?: { readonly since: number; readonly tool: string | null };
    }
  | { readonly kind: "queued"; readonly position: number }
  | { readonly kind: "setup"; readonly label: string; readonly failed: boolean }
  | { readonly kind: "unseen" }
  | { readonly kind: "idle"; readonly at: number | null };

export type WorkspaceStateInput = {
  readonly status: AgentStatusSummary;
  // 동시 응답 한도에 걸려 기다리는 순번 (8.1, 없으면 null)
  readonly queuedPosition: number | null;
  readonly setup: SetupPhase | null;
  // 뒤에서 턴이 끝났고 아직 들어가 보지 않음
  readonly unseen: boolean;
};

/**
 * 상태 하나 (순위: 승인 > 질문 > 오류 > 한도 > 응답 중 > 차례 대기 > 설정 중 > 새 결과 > 대기)
 */
export const workspaceStateOf = ({ status, queuedPosition, setup, unseen }: WorkspaceStateInput): WorkspaceState =>
  status.pendingApprovals > 0
    ? { kind: "approval", count: status.pendingApprovals, since: status.waitingSince }
    : status.pendingQuestions > 0
      ? { kind: "question", count: status.pendingQuestions, since: status.waitingSince }
      : status.error || setup?.phase === "failed"
        ? setup?.phase === "failed"
          ? { kind: "setup", label: setup.label, failed: true }
          : { kind: "error" }
        : status.rateLimitResetAt !== null
          ? { kind: "rateLimit", resetAt: status.rateLimitResetAt || null }
          : status.running
            ? {
                kind: "running",
                since: status.turnStartedAt,
                ...(status.quietSince !== null ? { quiet: { since: status.quietSince, tool: status.quietTool } } : {}),
              }
            : queuedPosition !== null
              ? { kind: "queued", position: queuedPosition }
              : setup?.phase === "running"
                ? { kind: "setup", label: setup.label, failed: false }
                : unseen
                  ? { kind: "unseen" }
                  : { kind: "idle", at: status.lastTurnEndAt };

// 나를 기다리는 상태 (주의)
export const needsAttention = (state: WorkspaceState): boolean =>
  state.kind === "approval" || state.kind === "question";

// 경과 시간 짧은 문구 ("5분", "2시간")
const elapsedText = (since: number, now: number): string => {
  const minutes = Math.floor((now - since) / 60_000);
  return minutes < 60 ? `${Math.max(minutes, 0)}분` : `${Math.floor(minutes / 60)}시간`;
};

// 조용해진 대화 (레일·칸에서 눈에 띄게)
export const isQuiet = (state: WorkspaceState): boolean => state.kind === "running" && state.quiet !== undefined;

/**
 * 상태 문구 (레일 hover 카드·전환기·개요)
 * @param resetText - 한도가 풀리는 시각 문구 ("14:05")
 */
export const workspaceStateText = (state: WorkspaceState, now: number, resetText: string | null = null): string =>
  state.kind === "approval"
    ? `승인 대기${state.count > 1 ? ` ${state.count}` : ""}`
    : state.kind === "question"
      ? "질문 대기"
      : state.kind === "error"
        ? "오류"
        : state.kind === "rateLimit"
          ? `한도 대기${resetText ? ` · ${resetText}` : ""}`
          : state.kind === "running"
            ? state.quiet
              ? `${elapsedText(state.quiet.since, now)}째 새 출력 없음${state.quiet.tool ? ` · ${state.quiet.tool} 실행 중` : ""}`
              : `응답 중${state.since !== null ? ` · ${elapsedText(state.since, now)}` : ""}`
            : state.kind === "queued"
              ? `차례 대기 ${state.position}번째`
              : state.kind === "setup"
                ? state.failed
                  ? "설정 실패"
                  : `설정 중 · ${state.label}`
                : state.kind === "unseen"
                  ? "새 결과"
                  : "대기";

export type AttentionSummary = {
  readonly total: number;
  readonly running: number;
  readonly quiet: number;
  readonly approvals: number;
  readonly questions: number;
  // 가장 오래 기다린 승인 시각 (5분 넘으면 경과 표시)
  readonly oldestWaiting: number | null;
};

// 상태 바 주의 요약 (4.6)
export const attentionSummaryOf = (states: readonly WorkspaceState[]): AttentionSummary => ({
  total: states.length,
  running: states.filter((state) => state.kind === "running").length,
  quiet: states.filter(isQuiet).length,
  approvals: states.reduce((sum, state) => sum + (state.kind === "approval" ? state.count : 0), 0),
  questions: states.reduce((sum, state) => sum + (state.kind === "question" ? state.count : 0), 0),
  oldestWaiting: states
    .flatMap((state) => (state.kind === "approval" && state.since !== null ? [state.since] : []))
    .reduce<number | null>((oldest, since) => (oldest === null ? since : Math.min(oldest, since)), null),
});

// 승인 경과를 붙이는 기준
export const LONG_WAIT_MS = 5 * 60_000;

/**
 * 상태 바 문구 조각: "작업 공간 4" · "응답 중 1" · "승인 1 · 5분" · "질문 1" (0인 항목은 뺌)
 */
export const attentionParts = (
  summary: AttentionSummary,
  now: number,
): readonly { readonly text: string; readonly warn: boolean }[] =>
  [
    { text: `작업 공간 ${summary.total}`, warn: false, show: true },
    { text: `응답 중 ${summary.running}`, warn: false, show: summary.running > 0 },
    { text: `새 출력 없음 ${summary.quiet}`, warn: true, show: summary.quiet > 0 },
    {
      text: `승인 ${summary.approvals}${
        summary.oldestWaiting !== null && now - summary.oldestWaiting >= LONG_WAIT_MS
          ? ` · ${elapsedText(summary.oldestWaiting, now)}`
          : ""
      }`,
      warn: true,
      show: summary.approvals > 0,
    },
    { text: `질문 ${summary.questions}`, warn: true, show: summary.questions > 0 },
  ]
    .filter((part) => part.show)
    .map(({ text, warn }) => ({ text, warn }));

// 병렬 사용량 경고 기준 (설계 8.3): 5시간 사용률 80% 이상이고 응답 중인 작업 공간이 2개 이상
export const PARALLEL_WARN_PERCENT = 80;
export const PARALLEL_WARN_RUNNING = 2;

export const shouldWarnParallelUsage = (fiveHourPercent: number | null, running: number): boolean =>
  fiveHourPercent !== null && fiveHourPercent >= PARALLEL_WARN_PERCENT && running >= PARALLEL_WARN_RUNNING;

// 경고 문구: "응답 중인 작업 공간 3개 · 5시간 한도 82%. 급하지 않은 작업은 멈춰 두세요."
export const parallelUsageText = (fiveHourPercent: number, running: number): string =>
  `응답 중인 작업 공간 ${running}개 · 5시간 한도 ${fiveHourPercent}%. 급하지 않은 작업은 멈춰 두세요.`;
