import type { AgentEvent } from "#shared/domain/agent.mts";
import { type ToolCall, sdkToolNameOf } from "#shared/domain/tool.mts";
import { isLimited, limitResetAt } from "#shared/domain/usage.mts";
import { type AgentStatusSummary, FIRST_PROMPT_MAX, IDLE_AGENT_STATUS } from "#shared/domain/workspace-status.mts";

// 작업 공간 상태 요약 (설계 13.2): Agent 이벤트를 접어 Main에 직접 보냄 — 렌더러가 휴면해도 레일·알림 유지

export type AgentStatusState = {
  readonly summary: AgentStatusSummary;
  // 대기 중인 승인·질문 id와 생긴 시각
  readonly approvals: ReadonlyMap<string, { readonly at: number; readonly title: string }>;
  readonly questions: ReadonlyMap<string, number>;
  // 지금 턴의 마지막 텍스트 (완료 알림·개요 카드)
  readonly text: string;
  // 결과를 기다리는 메인 대화의 도구 (id → 이름)
  readonly tools: ReadonlyMap<string, string>;
};

// 응답 중 이만큼 새 출력이 없으면 조용해진 것으로 알림
export const QUIET_MS = 300_000;

export const INITIAL_AGENT_STATUS: AgentStatusState = {
  summary: IDLE_AGENT_STATUS,
  approvals: new Map(),
  questions: new Map(),
  text: "",
  tools: new Map(),
};

// 승인 요청 한 줄 요약 ("Bash: npm test")
export const approvalTitleOf = (tool: ToolCall, title: string | null): string =>
  (
    title ??
    (tool.kind === "bash"
      ? `Bash: ${tool.command}`
      : tool.kind === "edit" || tool.kind === "write" || tool.kind === "read"
        ? `${tool.kind === "read" ? "Read" : tool.kind === "edit" ? "Edit" : "Write"}: ${tool.path}`
        : tool.kind === "mcp"
          ? `${tool.server}: ${tool.tool}`
          : tool.kind === "other"
            ? tool.name
            : tool.kind)
  ).slice(0, 200);

// 대기 맵에서 요약 다시 계산
const withPending = (state: AgentStatusState): AgentStatusState => {
  const approvals = [...state.approvals.values()];
  const waiting = [...approvals.map((item) => item.at), ...state.questions.values()];
  return {
    ...state,
    summary: {
      ...state.summary,
      pendingApprovals: approvals.length,
      pendingQuestions: state.questions.size,
      waitingSince: waiting.length > 0 ? Math.min(...waiting) : null,
      approvalTitle: approvals.toSorted((a, b) => a.at - b.at)[0]?.title ?? null,
    },
  };
};

const without = <V,>(map: ReadonlyMap<string, V>, key: string): ReadonlyMap<string, V> =>
  new Map([...map].filter(([id]) => id !== key));

// 여러 줄 응답의 마지막 줄 (개요 카드 한 줄)
const lastLineOf = (text: string): string | null =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .at(-1)
    ?.slice(0, 300) ?? null;

/**
 * 이벤트 하나 반영 (순수 함수)
 * @param now - 이벤트를 받은 시각
 */
export const reduceAgentStatus = (state: AgentStatusState, event: AgentEvent, now: number): AgentStatusState => {
  switch (event.type) {
    case "session.init":
      return { ...state, summary: { ...state.summary, sessionId: event.sessionId } };
    case "turn.start":
      return {
        ...state,
        text: "",
        tools: new Map(),
        summary: { ...state.summary, running: true, turnStartedAt: now, error: false, rateLimitResetAt: null },
      };
    case "text.delta":
      return { ...state, text: `${state.text}${event.text}`.slice(-2000) };
    case "tool.start":
      return event.parentToolUseId
        ? state
        : { ...state, tools: new Map([...state.tools, [event.toolUseId, sdkToolNameOf(event.tool)]]) };
    case "tool.result":
      return { ...state, tools: without(state.tools, event.toolUseId) };
    case "approval.request":
      return withPending({
        ...state,
        approvals: new Map([
          ...state.approvals,
          [event.requestId, { at: now, title: approvalTitleOf(event.tool, event.title) }],
        ]),
      });
    case "approval.cancelled":
      return withPending({ ...state, approvals: without(state.approvals, event.requestId) });
    case "question.request":
      return withPending({ ...state, questions: new Map([...state.questions, [event.requestId, now]]) });
    case "question.cancelled":
      return withPending({ ...state, questions: without(state.questions, event.requestId) });
    case "rateLimit":
      return {
        ...state,
        summary: {
          ...state.summary,
          rateLimitResetAt: isLimited(event.info) ? (limitResetAt(event.info) ?? 0) : null,
        },
      };
    case "turn.end":
      return withPending({
        ...state,
        approvals: new Map(),
        questions: new Map(),
        summary: {
          ...state.summary,
          running: false,
          turnStartedAt: null,
          error: event.ending === "error",
          lastTurnEndAt: now,
          lastText: lastLineOf(event.resultText ?? state.text),
        },
      });
    // 대화가 턴 도중 멈춤 (CLI 종료 등): turn.end가 오지 않으므로 여기서 실행·대기를 끝냄
    case "error":
      return withPending({
        ...state,
        approvals: new Map(),
        questions: new Map(),
        summary: { ...state.summary, running: false, turnStartedAt: null, error: true },
      });
    default:
      return state;
  }
};

// 앱에서 승인·질문에 답함 (Host 이벤트가 따로 없음)
export const resolveAgentRequest = (state: AgentStatusState, requestId: string): AgentStatusState =>
  withPending({
    ...state,
    approvals: without(state.approvals, requestId),
    questions: without(state.questions, requestId),
  });

/**
 * 첫 요청 반영 (순수 함수): 이 대화에서 처음 보낸 메시지만, 이어 연 대화는 기록의 첫 메시지로 바꿈
 * @param replace - 이어 연 대화의 기록에서 읽은 값이면 true (먼저 보낸 메시지보다 우선)
 */
export const withFirstPrompt = (state: AgentStatusState, text: string, replace: boolean): AgentStatusState => {
  const trimmed = text.trim().slice(0, FIRST_PROMPT_MAX);
  return trimmed !== "" && (replace || state.summary.firstPrompt === null)
    ? { ...state, summary: { ...state.summary, firstPrompt: trimmed } }
    : state;
};

// 보낼 만큼 바뀌었는지 (스트리밍 텍스트만 바뀐 것은 보내지 않음)
export const summaryChanged = (a: AgentStatusSummary, b: AgentStatusSummary): boolean =>
  (Object.keys(a) as (keyof AgentStatusSummary)[]).some((key) => a[key] !== b[key]);

// 조용해짐 표시: 새 출력이 오면 지움
const withQuiet = (state: AgentStatusState, since: number | null): AgentStatusState =>
  state.summary.quietSince === since
    ? state
    : {
        ...state,
        summary: {
          ...state.summary,
          quietSince: since,
          quietTool: since === null ? null : ([...state.tools.values()].at(-1)?.slice(0, 100) ?? null),
        },
      };

// 승인·질문을 기다리는 동안은 사용자 차례라 조용한 것이 아님
const expectsOutput = ({ running, pendingApprovals, pendingQuestions }: AgentStatusSummary): boolean =>
  running && pendingApprovals === 0 && pendingQuestions === 0;

/**
 * 상태 추적기: 바뀔 때만 report로 보냄
 * @param quietMs - 응답 중 새 출력이 없을 때 조용해진 것으로 보는 시간
 */
export const createAgentStatusTracker = (
  report: (summary: AgentStatusSummary) => void,
  now = Date.now,
  quietMs = QUIET_MS,
) => {
  const state: { current: AgentStatusState; lastAt: number; timer: ReturnType<typeof setTimeout> | null } = {
    current: INITIAL_AGENT_STATUS,
    lastAt: 0,
    timer: null,
  };
  const set = (next: AgentStatusState): void => {
    const changed = summaryChanged(state.current.summary, next.summary);
    state.current = next;
    changed && report(next.summary);
  };
  const disarm = (): void => {
    state.timer && clearTimeout(state.timer);
    state.timer = null;
  };
  // 글 조각마다 타이머를 다시 걸지 않고, 울렸을 때 마지막 출력부터 남은 시간만큼 다시 기다림
  const arm = (): void => {
    state.timer ??= setTimeout(check, Math.max(quietMs - (now() - state.lastAt), 0));
  };
  const check = (): void => {
    state.timer = null;
    const quiet = now() - state.lastAt >= quietMs;
    quiet ? set(withQuiet(state.current, state.lastAt)) : arm();
  };
  const apply = (next: AgentStatusState): void => {
    state.lastAt = now();
    set(withQuiet(next, null));
    expectsOutput(state.current.summary) ? arm() : disarm();
  };
  return {
    event: (event: AgentEvent): void => apply(reduceAgentStatus(state.current, event, now())),
    resolved: (requestId: string): void => apply(resolveAgentRequest(state.current, requestId)),
    // 보낸 메시지 (첫 것만 첫 요청으로) · 이어 연 대화의 기록 첫 메시지 (replace)
    prompt: (text: string, replace = false): void => set(withFirstPrompt(state.current, text, replace)),
    // 새 대화를 시작하면 이전 대화의 상태를 비움
    reset: (): void => apply(INITIAL_AGENT_STATUS),
    current: (): AgentStatusSummary => state.current.summary,
  };
};
