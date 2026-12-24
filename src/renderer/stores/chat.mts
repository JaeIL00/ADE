import type { AlwaysScope } from "#shared/domain/permission-rules.mts";
import { createChatScoped } from "./scope.mts";
import type {
  AgentEvent,
  McpStatus,
  SessionRule,
  RateLimitInfo,
  RiskLevel,
  ToolResult,
  TurnEnding,
  TurnFailure,
  TurnContext,
  TurnUsage,
} from "#shared/domain/agent.mts";
import type { BlockId, ProjectPath, RequestId, ToolUseId, TurnId } from "#shared/domain/brand.mts";
import { type TodoItem, type ToolCall, sdkToolNameOf } from "#shared/domain/tool.mts";
import type { ReplayItem } from "#shared/domain/replay.mts";
import { sessionTotals } from "#shared/domain/usage.mts";
import type { SentAttachment } from "#shared/domain/attachment.mts";
import {
  type Job,
  applyTaskDone,
  applyTaskPatch,
  applyTaskProgress,
  applyTaskStart,
  applyTasksUpdate,
  type SubagentStat,
  clearFinishedJobs,
  dropForeground,
  finishedSubagentStats,
} from "#shared/domain/jobs.mts";
import type { AskQuestion } from "#shared/domain/question.mts";
import type { IpcError } from "#shared/ipc/rpc.mts";
import { assertNever } from "#shared/result.mts";
import { type PonytailBand, initialBand, nextBand } from "./ponytail-band.mts";

export type ChatBlock = {
  readonly id: BlockId;
  readonly kind: "text" | "thinking";
  readonly text: string;
  // thinking 첫·마지막 조각을 받은 시각 (불러온 기록엔 없음 — 그때는 시간 없이 "생각")
  readonly startedAt?: number;
  readonly updatedAt?: number;
  // thinking 블록의 추정 토큰 (SDK thinking_tokens, 블록마다 따로 셈)
  readonly tokens?: number;
};

export type ChatTool = {
  readonly toolUseId: ToolUseId;
  readonly tool: ToolCall;
  readonly parentToolUseId: ToolUseId | null;
  readonly risk: RiskLevel;
  readonly result: ToolResult | null;
  // Write가 이미 있는 파일을 통째로 바꿈 (승인 요청에서 알게 됨 — 결정 후에도 미리보기 "−0"을 숨김)
  readonly overwrite?: true;
  // 사용자가 승인을 거부했거나 승인 대기 중 중단됨 — 도구 실패가 아니라 사용자 결정 (사유는 기본 문구가 아닐 때만)
  // auto: 묻지 않고 거부됨 (자동 모드 분류기·거부 규칙)
  readonly declined?: { readonly by: "denied" | "cancelled" | "auto"; readonly reason: string | null };
  // 이 도구에 걸린 훅 결과 (CH-15, PreToolUse·PostToolUse): 카드 아래 한 줄
  readonly hooks?: readonly ToolHook[];
  // 끝난 서브에이전트의 통계 (턴 끝에 작업 목록에서 빠지므로 카드에 남김, 목업 14-16)
  readonly subagent?: SubagentStat;
  // 위험 명령(R3)이 승인을 묻지 않고 실행됨 (전체 허용 모드·허용 규칙, 목업 06-10b): 카드에 흔적
  // 실시간으로 본 턴에만 — 지난 대화 기록에는 승인 여부가 남지 않음
  readonly unapproved?: true;
};

// 훅 결과: blocked = 종료 코드 2(도구를 막음), error = 그 밖의 실패
export type ToolHook = {
  readonly name: string;
  readonly outcome: "success" | "blocked" | "error" | "cancelled";
  readonly detail: string | null;
  // 걸린 시간 (모르면 없음, 목업 14-10)
  readonly durationMs?: number | null;
};

// 도구 단위 훅 이벤트 (나머지 — SessionStart·Stop 등은 대화 전체에 걸려 카드에 붙이지 않음)
const TOOL_HOOK_EVENTS = new Set(["PreToolUse", "PostToolUse", "PostToolUseFailure"]);

// 훅 이름 "PreToolUse:Bash"의 도구 이름과 맞는지 (서브에이전트는 Task·Agent 둘 다)
const hookMatches = (call: ToolCall, hookTool: string): boolean =>
  sdkToolNameOf(call) === hookTool || (call.kind === "task" && hookTool === "Agent");

const hookOutcomeOf = (outcome: string | null, exitCode: number | null): ToolHook["outcome"] =>
  exitCode === 2 ? "blocked" : outcome === "error" ? "error" : outcome === "cancelled" ? "cancelled" : "success";

/**
 * 끝난 도구 훅을 마지막 턴의 그 도구 카드에 붙임 (훅 응답에는 도구 id가 없어 이름이 맞는 가장 최근 도구)
 * @returns 붙일 도구가 없으면 그대로
 */
const attachHook = (
  state: ChatState,
  hook: {
    readonly name: string;
    readonly event: string | null;
    readonly outcome: ToolHook["outcome"];
    readonly detail: string | null;
    readonly durationMs?: number | null;
  },
): ChatState => {
  const turn = state.turns.at(-1);
  const hookTool = hook.name.split(":").slice(1).join(":");
  const target =
    turn && hook.event && TOOL_HOOK_EVENTS.has(hook.event)
      ? [...turn.items]
          .reverse()
          .map((item) => (item.kind === "tool" ? turn.tools[item.id] : undefined))
          .find((tool) => tool !== undefined && hookMatches(tool.tool, hookTool))
      : undefined;
  return turn && target
    ? updateTurn(state, turn.id, (current) => ({
        ...current,
        tools: {
          ...current.tools,
          [target.toolUseId]: {
            ...target,
            hooks: [
              ...(target.hooks ?? []),
              {
                name: hook.name,
                outcome: hook.outcome,
                detail: hook.detail,
                ...(typeof hook.durationMs === "number" ? { durationMs: hook.durationMs } : {}),
              },
            ],
          },
        },
      }))
    : state;
};

// 훅이 도구를 막았는지 (CH-15): 저장소 규칙이 제대로 동작한 것이라 도구 실패와 구분
export const blockedByHook = (tool: ChatTool): boolean =>
  tool.hooks?.some((hook) => hook.outcome === "blocked") ?? false;

// 도구가 실제로 실패했는지 (거부·중단·훅이 막음은 실패가 아님)
export const toolFailed = (tool: ChatTool): boolean =>
  tool.result?.isError === true && tool.declined === undefined && !blockedByHook(tool);

// 턴 안의 순서: 텍스트·thinking 블록과 도구 카드가 도착한 순서대로
export type ChatItem =
  | { readonly kind: "block"; readonly id: BlockId }
  | { readonly kind: "tool"; readonly id: ToolUseId }
  // 함께 시작했거나 응답 중에 보내 이 턴이 가져간 메시지: 가져간 자리에 말풍선으로
  | {
      readonly kind: "message";
      readonly id: string;
      readonly text: string;
      readonly attachments: readonly SentAttachment[];
    }
  // 대화 압축 구분선: 이 지점 앞의 대화는 Claude에게 요약으로만 남음
  | {
      readonly kind: "compact";
      readonly id: string;
      readonly trigger: "manual" | "auto";
      readonly preTokens: number | null;
      readonly postTokens: number | null;
    };

// 전체 허용 모드를 켜고 끈 기록 (목업 06-10b: 언제 켰는지 대화에서 추적). 지난 대화 기록에는 남지 않음
export type ModeMark = { readonly on: boolean; readonly at: number };

export type ChatTurn = {
  readonly id: TurnId;
  readonly origin: "user" | "auto";
  // 사용자가 쓴 글 (첨부 직렬화 전, 자동 턴이면 null)
  readonly userText: string | null;
  // 함께 보낸 첨부 (말풍선 위 첨부 줄, 이어가기 턴은 빈 목록)
  readonly userAttachments: readonly SentAttachment[];
  // 보낸 메시지 id: 되감기 지점 (지난 대화 턴·자동 턴은 null, M4-08)
  readonly userMessageId: string | null;
  // JSONL 사용자 메시지 uuid (라이브 턴은 userMessageId, 지난 턴은 재구성 uuid): 긴 대화 숨김의 턴 연결 키
  readonly sourceId: string | null;
  readonly items: readonly ChatItem[];
  readonly blocks: Readonly<Record<string, ChatBlock>>;
  readonly tools: Readonly<Record<string, ChatTool>>;
  // 아직 블록이 없는 thinking의 추정 토큰: 토큰이 블록보다 먼저 옴. at은 그때 항목 수 (사이에 다른 항목이 끼면 버림)
  readonly pendingThinkingTokens: { readonly estimated: number; readonly at: number } | null;
  // 이 턴 앞(첫 턴 전에 켬)·뒤(턴 중·턴 사이에 켜고 끔)의 모드 기록
  readonly modeMarksBefore?: readonly ModeMark[];
  readonly modeMarks?: readonly ModeMark[];
  readonly end: {
    readonly ending: TurnEnding;
    readonly resultText: string | null;
    readonly usage: TurnUsage;
    readonly costUsd: number;
    // 걸린 시간 (지난 대화 기록에는 없어 null)
    readonly durationMs: number | null;
    readonly touchedPaths: readonly ProjectPath[];
    readonly context: TurnContext | null;
    // 사용자가 할 일이 정해진 API 실패 (로그인 만료 등): 오류 문구 대신 안내 카드
    readonly failure?: TurnFailure;
    // 사용자가 무엇으로 중단했는지 (목업 05-09 "사용자가 중단함 · ⌘.", 앱 밖 사유면 없음)
    readonly interruptedBy?: InterruptTrigger;
    // Claude 프로세스(Agent Host)가 죽어 멈춤 — 사용자가 중단한 것이 아님 (MP, 목업 05 "안내 / 프로세스 종료")
    readonly crashed?: true;
  } | null;
};

export type ChatApproval = {
  readonly requestId: RequestId;
  readonly toolUseId: ToolUseId | null;
  readonly tool: ToolCall;
  readonly risk: RiskLevel;
  readonly title: string | null;
  readonly displayName: string | null;
  readonly reason: string | null;
  readonly protectedBranch: string | null;
  // Write가 이미 있는 파일을 통째로 바꿈
  readonly overwrite: boolean;
  // 한 키로 승인되면 안 되는 요청 (CLI 안전 힌트)
  readonly defaultToNo: boolean;
  // "이 대화에서 항상 허용"의 범위 (비어 있으면 버튼을 숨김)
  readonly always: readonly AlwaysScope[];
  // 결정 후 카드는 한 줄로 접힘 (DS 11.9). 중단·Host 종료로 취소되면 cancelled
  readonly status: "pending" | "allowed" | "allowedSession" | "denied" | "cancelled";
  readonly denyReason: string | null;
};

// Claude의 질문 (AskUserQuestion, M0-S15): 답하면 한 줄 요약으로 접힘
export type ChatQuestion = {
  readonly requestId: RequestId;
  readonly toolUseId: ToolUseId | null;
  readonly questions: readonly AskQuestion[];
  readonly status: "pending" | "answered" | "skipped" | "cancelled";
  // 질문 문장 → 답 (답한 뒤)
  readonly answers: Readonly<Record<string, string>> | null;
};

// 보냈지만 아직 턴이 시작되지 않은 메시지 (id: 보낼 때 만든 id, 지난 대화 재구성은 JSONL uuid — 옛 기록엔 없을 수 있음)
export type QueuedMessage = {
  readonly text: string;
  readonly attachments: readonly SentAttachment[];
  readonly id?: string;
};

// 턴 사용량 (세션 누적 계산 단위)
export type TurnUsageEnd = Pick<NonNullable<ChatTurn["end"]>, "usage" | "costUsd" | "context">;

// 과거 보기 모드 전에 보던 최신 창 (최신으로 돌아갈 때 그대로 복원)
type ParkedWindow = {
  readonly turns: readonly ChatTurn[];
  readonly before: number;
  readonly resumed: ChatState["resumed"];
  readonly rewound: ChatState["rewound"];
};

// 긴 대화 숨김 (메모리 상한): 창 밖 턴은 store에 두지 않고 JSONL에서 다시 불러옴
export type ChatHistory = {
  // 다시 불러올 JSONL 세션
  readonly sessionId: string;
  // 창 앞·뒤(과거 보기 모드)에 숨긴 턴 수
  readonly before: number;
  readonly after: number;
  readonly parked: ParkedWindow | null;
  // 세션 첫 프롬프트 (창 밖이어도 브랜치 이름 제안에 씀)
  readonly firstPrompt: string | null;
  // 창에서 빠진 라이브 턴의 사용량 합 (지난 턴은 사용량 0이라 다시 불러와도 중복 없음)
  readonly hiddenUsage: TurnUsageEnd | null;
};

// 중단을 누른 곳 (목업 05-09): 입력창 Esc · 앱 메뉴 단축키(⌘.) · 중단 버튼
export type InterruptTrigger = "shortcut" | "button";

export type ChatState = {
  // 사용자가 중단을 요청한 방법 (턴이 중단으로 끝나면 그 턴에 남김)
  readonly interruptBy?: InterruptTrigger | null;
  readonly session: {
    readonly id: string;
    readonly model: string;
    readonly cliVersion: string | null;
    readonly mcp: readonly McpStatus[];
    readonly slashCommands: readonly string[];
  } | null;
  readonly turns: readonly ChatTurn[];
  // 보냈지만 아직 턴이 시작되지 않은 메시지 (대기 메시지 표시)
  readonly queued: readonly QueuedMessage[];
  readonly approvals: readonly ChatApproval[];
  readonly questions: readonly ChatQuestion[];
  readonly todos: readonly TodoItem[];
  // 백그라운드 작업 (M3-06): 실행 중 + 끝난 작업
  readonly jobs: readonly Job[];
  readonly status: string | null;
  // 실행 중인 훅 이름 (M0-S1: 수십 초 걸릴 수 있음)
  readonly hooks: Readonly<Record<string, string>>;
  readonly rateLimit: { readonly info: RateLimitInfo; readonly receivedAt: number } | null;
  // "이 대화에서 항상 허용" 규칙 (CH-17, Host가 알려 줌)
  readonly sessionRules: readonly SessionRule[];
  // API 재시도 중 (목업 05-08): 이번 시도·최대·원인, 지금까지 기다린 합계
  readonly retry: ChatRetry | null;
  // 재시도 뒤 응답이 다시 오기 시작함 ("재시도 2회 후 연결됨 · 14초 지연", 턴이 끝나면 지움)
  readonly retryRecovered: { readonly attempts: number; readonly waitedMs: number } | null;
  readonly error: IpcError | null;
  readonly running: boolean;
  // 이어가는 지난 대화 (M3-03): 앞의 turnCount개 턴은 JSONL에서 재구성, 그 뒤에 구분선
  // endedAt: 이어간 대화의 마지막 기록 시각 (이어가기 구분선 "어제 18:20까지의 대화", 모르면 null)
  readonly resumed: { readonly sessionId: string; readonly turnCount: number; readonly endedAt: number | null } | null;
  // 보고 있는 대화가 앱 밖(터미널 claude --resume 등)에서 이어짐 (목업 10-12 배너, 다시 불러오면 지움)
  readonly externalUpdate: boolean;
  // 대화를 되감은 위치 (그 앞 turnCount개 턴만 남음, 구분선 "여기로 되감음 · 시각")
  readonly rewound: { readonly turnCount: number; readonly at: number } | null;
  // 긴 대화 숨김 상태 (숨긴 적 없고 이어가지도 않았으면 null)
  readonly history: ChatHistory | null;
  // 첫 턴 전에 켠 전체 허용 모드 기록 (첫 턴 앞에 붙임)
  readonly pendingModeMarks: readonly ModeMark[];
  // 지난 대화를 불러오는 중 (목업 10-08): 고른 대화 id — 기록이 오기 전에도 선택·화면이 바로 반응하게
  readonly loadingSession: string | null;
  // ponytail 작업 띠 누적값 (라이브 이벤트만 셈, 지난 대화 재구성은 0부터)
  readonly ponytail: PonytailBand;
};

// 범위 재생 결과 중 store가 쓰는 값
export type ReplayWindow = { readonly before: number; readonly after: number; readonly firstPrompt: string | null };

// 앱 안에서 생기는 동작 (Host 이벤트가 아닌 것)
export type LocalAction =
  | {
      readonly type: "local.sent";
      readonly text: string;
      readonly attachments?: readonly SentAttachment[];
      readonly id?: string;
    }
  // 보내기 실패: 대기 메시지에서 뺌 (남으면 다음 턴이 이 메시지를 자기 것으로 가져감)
  | { readonly type: "local.unsent"; readonly id: string }
  | {
      readonly type: "local.approvalResolved";
      readonly requestId: RequestId;
      readonly status: "allowed" | "allowedSession" | "denied";
      readonly reason?: string;
    }
  | {
      readonly type: "local.questionResolved";
      readonly requestId: RequestId;
      readonly answers: Readonly<Record<string, string>> | null;
    }
  | { readonly type: "local.hostCrashed" }
  | { readonly type: "local.reset" }
  | { readonly type: "local.interruptRequested"; readonly trigger: InterruptTrigger }
  // 대화 되감기 완료: 대상 턴부터 뒤를 지움 (코드만 되감으면 화면은 그대로)
  | { readonly type: "local.rewound"; readonly turnId: TurnId; readonly at: number }
  // 지난 대화 불러오기 시작·실패 (목업 10-08, null = 끝)
  | { readonly type: "local.loadingSession"; readonly sessionId: string | null }
  // 전체 허용 모드를 켜거나 끔 (목업 06-10b)
  | { readonly type: "local.modeMark"; readonly on: boolean; readonly at: number }
  | {
      readonly type: "local.hydrate";
      readonly sessionId: string;
      readonly items: readonly ReplayItem[];
      readonly page?: ReplayWindow;
      readonly endedAt?: number | null;
    }
  // 긴 대화 숨김: 창 앞 턴 잘라내기 · 앞에 다시 불러오기 · 과거 보기(점프) · 최신 창 복원
  | { readonly type: "local.trim"; readonly keep: number }
  | { readonly type: "local.prepend"; readonly items: readonly ReplayItem[]; readonly before: number }
  | {
      readonly type: "local.jump";
      readonly items: readonly ReplayItem[];
      readonly before: number;
      readonly after: number;
    }
  | { readonly type: "local.restore" }
  // 작업 탭 [지우기] (목업 14-08): 끝난 백그라운드 작업을 목록에서 뺌
  | { readonly type: "local.finishedJobsCleared" };

export type ChatRetry = {
  readonly attempt: number;
  readonly delayMs: number;
  readonly maxRetries: number;
  // HTTP 상태 (연결 오류면 null)와 SDK 오류 종류 (overloaded·rate_limit·server_error …)
  readonly status: number | null;
  readonly cause: string | null;
  readonly waitedMs: number;
};

export type ChatAction = AgentEvent | LocalAction;

export const initialChat: ChatState = {
  session: null,
  turns: [],
  queued: [],
  approvals: [],
  questions: [],
  todos: [],
  jobs: [],
  status: null,
  hooks: {},
  rateLimit: null,
  sessionRules: [],
  retry: null,
  retryRecovered: null,
  error: null,
  running: false,
  resumed: null,
  rewound: null,
  history: null,
  externalUpdate: false,
  pendingModeMarks: [],
  loadingSession: null,
  ponytail: initialBand,
};

// 대상 턴만 바꿈: 끝난 턴 객체는 참조를 유지해 다시 그리지 않음
// 스트리밍 조각은 거의 항상 마지막 턴이라 먼저 확인 (긴 대화에서 조각마다 전체를 훑지 않게)
const updateTurn = (state: ChatState, turnId: TurnId, update: (turn: ChatTurn) => ChatTurn): ChatState => {
  const lastIndex = state.turns.length - 1;
  const index = state.turns[lastIndex]?.id === turnId ? lastIndex : state.turns.findIndex((turn) => turn.id === turnId);
  const turn = state.turns[index];
  return turn ? { ...state, turns: state.turns.with(index, update(turn)) } : state;
};

// 도구 결과가 속한 턴 (서브에이전트 도구는 이전 블록 뒤에 올 수 있어 뒤에서부터 찾음)
// 결과가 온 도구의 호출 (작업 띠 테스트·편집 판정)
const toolCallOf = (state: ChatState, toolUseId: ToolUseId): ToolCall | null => {
  const turnId = turnOfTool(state, toolUseId);
  return state.turns.find((turn) => turn.id === turnId)?.tools[toolUseId]?.tool ?? null;
};

const turnOfTool = (state: ChatState, toolUseId: ToolUseId): TurnId | null =>
  state.turns.findLast((turn) => toolUseId in turn.tools)?.id ?? null;

// 승인 결정을 대화의 도구 항목에도 남김 (승인 목록은 턴이 끝나면 정리됨)
const declineTool = (
  state: ChatState,
  toolUseId: ToolUseId | null,
  declined: NonNullable<ChatTool["declined"]>,
): ChatState => {
  const turnId = toolUseId ? turnOfTool(state, toolUseId) : null;
  return turnId && toolUseId
    ? updateTurn(state, turnId, (turn) => {
        const entry = turn.tools[toolUseId];
        return entry ? { ...turn, tools: { ...turn.tools, [toolUseId]: { ...entry, declined } } } : turn;
      })
    : state;
};

// 거부 기본 문구 (사유 없이 거부)
const DEFAULT_DENY = "사용자가 거부했습니다.";

const appendDelta = (
  turn: ChatTurn,
  blockId: BlockId,
  kind: ChatBlock["kind"],
  text: string,
  at?: number,
): ChatTurn => {
  const existing = turn.blocks[blockId];
  const startedAt = existing?.startedAt ?? at;
  // 새 thinking 블록은 바로 앞에 먼저 온 토큰을 가져감
  const pending = turn.pendingThinkingTokens;
  const adopted = !existing && kind === "thinking" && pending?.at === turn.items.length ? pending.estimated : null;
  const tokens = existing?.tokens ?? adopted;
  return {
    ...turn,
    items: existing ? turn.items : [...turn.items, { kind: "block", id: blockId }],
    blocks: {
      ...turn.blocks,
      [blockId]: {
        id: blockId,
        kind,
        text: (existing?.text ?? "") + text,
        ...(startedAt === undefined ? {} : { startedAt }),
        ...(at === undefined
          ? existing?.updatedAt === undefined
            ? {}
            : { updatedAt: existing.updatedAt }
          : { updatedAt: at }),
        ...(tokens === null || tokens === undefined ? {} : { tokens }),
      },
    },
    pendingThinkingTokens: adopted === null ? turn.pendingThinkingTokens : null,
  };
};

/**
 * thinking 추정 토큰을 그 블록에 붙임 (SDK thinking_tokens: 값은 블록마다 0부터 다시 셈)
 * 마지막 항목이 생각 중인 블록이면 그 블록에, 아니면 다음에 올 thinking 블록 몫으로 둠
 */
const attachThinkingTokens = (turn: ChatTurn, estimated: number): ChatTurn => {
  const last = turn.items.at(-1);
  const block = last?.kind === "block" ? turn.blocks[last.id] : undefined;
  // 값이 줄었으면 새 블록의 셈 (앞 블록 값을 덮지 않게)
  return block?.kind === "thinking" && estimated >= (block.tokens ?? 0)
    ? { ...turn, blocks: { ...turn.blocks, [block.id]: { ...block, tokens: estimated } } }
    : { ...turn, pendingThinkingTokens: { estimated, at: turn.items.length } };
};

// 턴 끝 사용량 합을 하나로 (세션 누적과 같은 규칙: 컨텍스트는 마지막 값)
const foldUsage = (ends: readonly TurnUsageEnd[]): TurnUsageEnd => {
  const totals = sessionTotals(ends);
  return {
    usage: {
      inputTokens: totals.inputTokens,
      outputTokens: totals.outputTokens,
      cacheReadTokens: totals.cacheReadTokens,
      cacheCreationTokens: totals.cacheCreationTokens,
    },
    costUsd: totals.costUsd,
    context: totals.context,
  };
};

// 창 앞쪽 턴 수가 바뀌면 구분선 위치(창 안 index)도 같이 이동
const shiftCount = <T extends { readonly turnCount: number }>(value: T | null, delta: number): T | null =>
  value ? { ...value, turnCount: value.turnCount + delta } : null;

const firstPromptOf = (turns: readonly ChatTurn[]): string | null =>
  turns.find((turn) => turn.userText !== null)?.userText ?? null;

// 과거 보기 모드면 보던 최신 창으로 되돌림
const restoreWindow = (state: ChatState): ChatState => {
  const parked = state.history?.parked;
  return state.history && parked
    ? {
        ...state,
        turns: parked.turns,
        resumed: parked.resumed,
        rewound: parked.rewound,
        history: { ...state.history, before: parked.before, after: 0, parked: null },
      }
    : state;
};

const cancelPending = <T extends { readonly status: string }>(items: readonly T[]): readonly T[] =>
  items.map((item) => (item.status === "pending" ? { ...item, status: "cancelled" as const } : item));

// 재시도 중에 응답(글·생각·도구)이 다시 오면 경고를 "연결됨" 기록으로 바꿈 (목업 05-08b) — 그대로 두면 턴 끝까지 경고가 남았음
const settleRetry = (state: ChatState): ChatState =>
  state.retry
    ? { ...state, retry: null, retryRecovered: { attempts: state.retry.attempt, waitedMs: state.retry.waitedMs } }
    : state;

/**
 * 채팅 상태 전이 (순수 함수, ARCH 10.2)
 */
export const applyChatAction = (state: ChatState, action: ChatAction): ChatState => {
  switch (action.type) {
    // 모델 목록 갱신은 설정 바 스토어가 처리 (대화 상태와 무관)
    case "models.changed":
      return state;
    // 커밋 메시지 스트리밍은 Git 패널이 직접 구독
    case "commit.partial":
      return state;
    // 보고 있는 대화가 바깥에서 이어짐: 자동으로 다시 그리지 않고 배너만 (읽던 위치를 지킴, 목업 10-12)
    case "sessions.changed":
      return action.external &&
        !state.running &&
        !state.externalUpdate &&
        action.sessionId === (state.session?.id ?? state.resumed?.sessionId)
        ? { ...state, externalUpdate: true }
        : state;
    case "session.init":
      return {
        ...state,
        session: {
          id: action.sessionId,
          model: action.model,
          cliVersion: action.cliVersion,
          mcp: action.mcp,
          slashCommands: action.slashCommands,
        },
      };
    case "turn.start": {
      // 과거 보기 중 새 턴이 오면 최신 창으로 돌아가서 붙임
      const base = restoreWindow(state);
      // 이 턴을 연 메시지: Host가 알려 준 id로 (지난 대화 재구성은 id 없이 방금 넣은 하나)
      const message =
        action.origin === "auto"
          ? null
          : ((action.userMessageId ? base.queued.find(({ id }) => id === action.userMessageId) : base.queued[0]) ??
            null);
      const turn: ChatTurn = {
        id: action.turnId,
        origin: action.origin,
        userText: message?.text ?? null,
        userAttachments: message?.attachments ?? [],
        userMessageId: action.userMessageId ?? null,
        sourceId: action.userMessageId ?? message?.id ?? null,
        items: [],
        blocks: {},
        tools: {},
        pendingThinkingTokens: null,
        ...(base.pendingModeMarks.length > 0 ? { modeMarksBefore: base.pendingModeMarks } : {}),
        end: null,
      };
      return {
        ...base,
        pendingModeMarks: [],
        turns: [...base.turns, turn],
        queued: base.queued.filter((queued) => queued !== message),
        running: true,
        error: null,
        retry: null,
        retryRecovered: null,
      };
    }
    // 턴이 첫 메시지 말고도 가져간 메시지 (함께 시작했거나 응답 중 끼어듦): 가져간 자리에 말풍선으로
    case "messages.absorbed": {
      const absorbed = action.messageIds.flatMap((id) => {
        const message = state.queued.find((queued) => queued.id === id);
        return message ? [{ kind: "message" as const, id, text: message.text, attachments: message.attachments }] : [];
      });
      return {
        ...updateTurn(state, action.turnId, (turn) => ({ ...turn, items: [...turn.items, ...absorbed] })),
        queued: state.queued.filter((message) => !action.messageIds.includes(message.id ?? "")),
      };
    }
    case "text.delta":
      return updateTurn(settleRetry(state), action.turnId, (turn) =>
        appendDelta(turn, action.blockId, "text", action.text),
      );
    case "thinking.delta":
      return updateTurn(settleRetry(state), action.turnId, (turn) =>
        appendDelta(turn, action.blockId, "thinking", action.text, action.at),
      );
    case "thinking.tokens":
      return updateTurn(state, action.turnId, (turn) => attachThinkingTokens(turn, action.estimated));
    case "tool.start":
      return updateTurn(settleRetry(state), action.turnId, (turn) => ({
        ...turn,
        items: turn.tools[action.toolUseId] ? turn.items : [...turn.items, { kind: "tool", id: action.toolUseId }],
        tools: {
          ...turn.tools,
          [action.toolUseId]: {
            toolUseId: action.toolUseId,
            tool: action.tool,
            parentToolUseId: action.parentToolUseId ?? null,
            risk: action.risk,
            result: null,
          },
        },
      }));
    case "tool.result": {
      const turnId = turnOfTool(state, action.toolUseId);
      return turnId
        ? updateTurn(state, turnId, (turn) => {
            const tool = turn.tools[action.toolUseId];
            // 승인 요청이 없었는데 위험 명령이 성공함 = 묻지 않고 실행됨
            const unapproved =
              tool?.risk === "R3" &&
              !action.result.isError &&
              !state.approvals.some((approval) => approval.toolUseId === action.toolUseId);
            return tool
              ? {
                  ...turn,
                  tools: {
                    ...turn.tools,
                    [action.toolUseId]: { ...tool, result: action.result, ...(unapproved ? { unapproved: true } : {}) },
                  },
                }
              : turn;
          })
        : state;
    }
    case "approval.request": {
      // 덮어쓰기면 대화의 도구 항목에도 표시 (승인은 턴이 끝나면 정리되므로)
      const turn = state.turns.at(-1);
      const marked =
        action.overwrite && action.toolUseId && turn?.tools[action.toolUseId]
          ? updateTurn(state, turn.id, (current) => {
              const id = action.toolUseId as ToolUseId;
              const entry = current.tools[id];
              return entry ? { ...current, tools: { ...current.tools, [id]: { ...entry, overwrite: true } } } : current;
            })
          : state;
      return {
        ...marked,
        approvals: [
          ...state.approvals,
          {
            requestId: action.requestId,
            toolUseId: action.toolUseId,
            tool: action.tool,
            risk: action.risk,
            title: action.title,
            displayName: action.displayName,
            reason: action.reason,
            protectedBranch: action.protectedBranch ?? null,
            overwrite: action.overwrite === true,
            defaultToNo: action.defaultToNo === true,
            always: action.always ?? [],
            status: "pending",
            denyReason: null,
          },
        ],
      };
    }
    case "permission.denied":
      return declineTool(state, action.toolUseId, { by: "auto", reason: action.reason });
    // 예약된 프롬프트 수는 Host의 유휴 정지가 씀
    case "session.crons":
      return state;
    case "approval.cancelled":
      return {
        ...declineTool(
          state,
          state.approvals.find((approval) => approval.requestId === action.requestId && approval.status === "pending")
            ?.toolUseId ?? null,
          { by: "cancelled", reason: null },
        ),
        approvals: state.approvals.map((approval) =>
          approval.requestId === action.requestId ? { ...approval, status: "cancelled" } : approval,
        ),
      };
    case "question.request":
      return {
        ...state,
        questions: [
          ...state.questions,
          {
            requestId: action.requestId,
            toolUseId: action.toolUseId,
            questions: action.questions,
            status: "pending",
            answers: null,
          },
        ],
      };
    case "question.cancelled":
      return {
        ...state,
        questions: state.questions.map((question) =>
          question.requestId === action.requestId ? { ...question, status: "cancelled" } : question,
        ),
      };
    case "todo.update":
      return { ...state, todos: action.items };
    case "tasks.update":
      return { ...state, jobs: applyTasksUpdate(state.jobs, action.tasks, action.at) };
    case "task.start":
      return { ...state, jobs: applyTaskStart(state.jobs, action) };
    case "task.patch":
      return { ...state, jobs: applyTaskPatch(state.jobs, action) };
    case "task.progress":
      return { ...state, jobs: applyTaskProgress(state.jobs, action) };
    case "task.done":
      return { ...state, jobs: applyTaskDone(state.jobs, action) };
    case "hook.progress": {
      const running = {
        ...state,
        hooks:
          action.phase === "started"
            ? { ...state.hooks, [action.hookId]: action.name }
            : Object.fromEntries(Object.entries(state.hooks).filter(([id]) => id !== action.hookId)),
      };
      return action.phase === "done"
        ? attachHook(running, {
            name: action.name,
            event: action.event ?? null,
            outcome: hookOutcomeOf(action.outcome, action.exitCode ?? null),
            detail: action.detail ?? null,
            durationMs: action.durationMs ?? null,
          })
        : running;
    }
    case "status":
      return { ...state, status: action.text };
    case "api.retry":
      return {
        ...state,
        retryRecovered: null,
        retry: {
          attempt: action.attempt,
          delayMs: action.delayMs,
          maxRetries: action.maxRetries ?? 0,
          status: action.status ?? null,
          cause: action.cause ?? null,
          waitedMs: (state.retry?.waitedMs ?? 0) + action.delayMs,
        },
      };
    case "context.compacted": {
      // 진행 중(또는 마지막) 턴의 그 자리에 구분선
      const turn = state.turns.at(-1);
      return turn
        ? updateTurn(state, turn.id, (current) => ({
            ...current,
            items: [
              ...current.items,
              {
                kind: "compact",
                id: `compact-${current.items.length}`,
                trigger: action.trigger,
                preTokens: action.preTokens,
                postTokens: action.postTokens,
              },
            ],
          }))
        : state;
    }
    case "permissions.sessionRules":
      return { ...state, sessionRules: action.rules };
    case "session.mcp":
      return state.session ? { ...state, session: { ...state.session, mcp: action.mcp } } : state;
    // 권한 모드는 설정 바 스토어가 가짐 (대화 컨트롤러가 반영)
    case "permissions.mode":
      return state;
    // ponytail 레벨·지표는 작업 띠 누적값이 가짐 (store dispatch)
    case "ponytail.level":
    case "ponytail.metrics":
      return state;
    case "rateLimit":
      return { ...state, rateLimit: { info: action.info, receivedAt: action.receivedAt } };
    case "turn.end": {
      const stats = finishedSubagentStats(state.jobs);
      // 끝났는데 결과가 없는 도구(중단·오류로 끝난 턴): 돌던 표시가 영원히 돌지 않게 "중단됨"으로 (목업 05-09)
      const cut = action.ending !== "completed";
      return {
        ...updateTurn(state, action.turnId, (turn) => ({
          ...turn,
          tools: Object.fromEntries(
            Object.entries(turn.tools).map(([id, tool]) => {
              const stat = stats.get(id);
              const withStat = stat ? { ...tool, subagent: stat } : tool;
              return [
                id,
                cut && withStat.result === null && !withStat.declined
                  ? { ...withStat, declined: { by: "cancelled" as const, reason: null } }
                  : withStat,
              ];
            }),
          ),
          end: {
            ending: action.ending,
            resultText: action.resultText,
            usage: action.usage,
            costUsd: action.costUsd,
            durationMs: action.durationMs ?? null,
            touchedPaths: action.touchedPaths,
            context: action.context ?? null,
            ...(action.failure ? { failure: action.failure } : {}),
            ...(action.ending === "interrupted" && state.interruptBy ? { interruptedBy: state.interruptBy } : {}),
          },
        })),
        interruptBy: null,
        running: false,
        status: null,
        retry: null,
        retryRecovered: null,
        // 끝난 턴의 대기 승인·질문은 남기지 않음
        approvals: state.approvals.filter((approval) => approval.status === "pending"),
        questions: state.questions.filter((question) => question.status === "pending"),
        jobs: dropForeground(state.jobs),
      };
    }
    case "error":
      return { ...state, error: action.error, running: false };
    case "local.sent":
      return {
        ...state,
        queued: [
          ...state.queued,
          {
            text: action.text,
            attachments: action.attachments ?? [],
            ...(action.id ? { id: action.id } : {}),
          },
        ],
      };
    case "local.unsent":
      return { ...state, queued: state.queued.filter((message) => message.id !== action.id) };
    case "local.approvalResolved":
      return {
        ...(action.status === "denied"
          ? declineTool(
              state,
              state.approvals.find((approval) => approval.requestId === action.requestId)?.toolUseId ?? null,
              { by: "denied", reason: action.reason && action.reason !== DEFAULT_DENY ? action.reason : null },
            )
          : state),
        approvals: state.approvals.map((approval) =>
          approval.requestId === action.requestId
            ? { ...approval, status: action.status, denyReason: action.reason ?? null }
            : approval,
        ),
      };
    case "local.questionResolved":
      return {
        ...state,
        questions: state.questions.map((question) =>
          question.requestId === action.requestId
            ? { ...question, status: action.answers ? "answered" : "skipped", answers: action.answers }
            : question,
        ),
      };
    case "local.hostCrashed": {
      // Host가 죽으면 대기 승인은 "중단됨", 진행 중 턴은 중단으로 끝냄 (M2-05)
      const last = state.turns.at(-1);
      const interrupted =
        last && !last.end
          ? updateTurn(state, last.id, (turn) => ({
              ...turn,
              // 돌던 도구는 "중단됨" (turn.end와 같은 규칙)
              tools: Object.fromEntries(
                Object.entries(turn.tools).map(([id, tool]) => [
                  id,
                  tool.result === null && !tool.declined
                    ? { ...tool, declined: { by: "cancelled" as const, reason: null } }
                    : tool,
                ]),
              ),
              end: {
                ending: "interrupted",
                resultText: null,
                usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 },
                costUsd: 0,
                durationMs: null,
                touchedPaths: [],
                context: null,
                crashed: true,
              },
            }))
          : state;
      return {
        ...interrupted,
        approvals: cancelPending(state.approvals),
        questions: cancelPending(state.questions),
        // 죽은 Host가 받아 둔 메시지는 새 Host로 넘어가지 않음
        queued: [],
        running: false,
        status: null,
        hooks: {},
      };
    }
    case "local.interruptRequested":
      return state.running ? { ...state, interruptBy: action.trigger } : state;
    case "local.reset":
      // 사용량(세션당 한 번 옴, M0-S2)은 계정 단위라 새 대화에서도 유지
      return { ...initialChat, rateLimit: state.rateLimit };
    case "local.loadingSession":
      return { ...state, loadingSession: action.sessionId };
    // 대화가 비었으면 켠 기록만 첫 턴 앞으로 (끈 기록은 새 대화의 기본 모드 복귀와 구분되지 않아 남기지 않음)
    case "local.modeMark": {
      const last = state.turns.at(-1);
      const mark = { on: action.on, at: action.at };
      return last
        ? updateTurn(state, last.id, (turn) => ({ ...turn, modeMarks: [...(turn.modeMarks ?? []), mark] }))
        : action.on
          ? { ...state, pendingModeMarks: [...state.pendingModeMarks, mark] }
          : state;
    }
    case "local.rewound": {
      const index = state.turns.findIndex((turn) => turn.id === action.turnId);
      return index < 0
        ? state
        : {
            ...state,
            turns: state.turns.slice(0, index),
            queued: [],
            approvals: [],
            questions: [],
            todos: [],
            running: false,
            status: null,
            hooks: {},
            error: null,
            rewound: { turnCount: index, at: action.at },
          };
    }
    case "local.hydrate": {
      const replayed = replayState(action.items);
      return {
        ...replayed,
        rateLimit: state.rateLimit,
        queued: [],
        running: false,
        resumed: { sessionId: action.sessionId, turnCount: replayed.turns.length, endedAt: action.endedAt ?? null },
        history: {
          sessionId: action.sessionId,
          before: action.page?.before ?? 0,
          after: action.page?.after ?? 0,
          parked: null,
          firstPrompt: action.page?.firstPrompt ?? firstPromptOf(replayed.turns),
          hiddenUsage: null,
        },
      };
    }
    case "local.trim": {
      // 진행 중·과거 보기 중·다시 불러올 세션이 없으면 자르지 않음
      // 이어간 대화는 같은 JSONL에 이어 쓰므로 처음 세션 id 유지
      const sessionId = state.history?.sessionId ?? state.session?.id ?? null;
      const drop = state.turns.length - action.keep;
      const dropped = state.turns.slice(0, Math.max(0, drop));
      const ends = dropped.flatMap((turn) => (turn.end ? [turn.end] : []));
      const previous = state.history?.hiddenUsage;
      return drop <= 0 || sessionId === null || state.running || state.history?.parked
        ? state
        : {
            ...state,
            turns: state.turns.slice(drop),
            resumed: shiftCount(state.resumed, -drop),
            rewound: shiftCount(state.rewound, -drop),
            history: {
              sessionId,
              before: (state.history?.before ?? 0) + drop,
              after: state.history?.after ?? 0,
              parked: null,
              firstPrompt: state.history?.firstPrompt ?? firstPromptOf(state.turns),
              hiddenUsage: ends.length > 0 ? foldUsage([...(previous ? [previous] : []), ...ends]) : (previous ?? null),
            },
          };
    }
    case "local.prepend": {
      const added = replayState(action.items).turns;
      return state.history
        ? {
            ...state,
            turns: [...added, ...state.turns],
            resumed: shiftCount(state.resumed, added.length),
            rewound: shiftCount(state.rewound, added.length),
            history: { ...state.history, before: action.before },
          }
        : state;
    }
    case "local.jump": {
      const history = state.history;
      return history
        ? {
            ...state,
            turns: replayState(action.items).turns,
            // 지난 턴만 보이므로 구분선 없음 (복원 때 되돌림)
            resumed: state.resumed && { ...state.resumed, turnCount: 0 },
            rewound: null,
            history: {
              ...history,
              before: action.before,
              after: action.after,
              parked: history.parked ?? {
                turns: state.turns,
                before: history.before,
                resumed: state.resumed,
                rewound: state.rewound,
              },
            },
          }
        : state;
    }
    case "local.finishedJobsCleared": {
      const jobs = clearFinishedJobs(state.jobs);
      return jobs === state.jobs ? state : { ...state, jobs };
    }
    case "local.restore":
      return restoreWindow(state);
    default:
      return assertNever(action);
  }
};

// 지난 대화 항목을 턴으로 재구성 (프롬프트는 보낸 메시지처럼 넣어 turn.start가 가져감)
// 기록에는 승인 이벤트가 없어 모든 위험 명령이 "승인 없이"로 보이므로 그 표시는 뺌
const withoutUnapproved = (turn: ChatTurn): ChatTurn =>
  Object.values(turn.tools).some((tool) => tool.unapproved)
    ? {
        ...turn,
        tools: Object.fromEntries(
          Object.entries(turn.tools).map(([id, tool]) => [
            id,
            Object.fromEntries(Object.entries(tool).filter(([key]) => key !== "unapproved")) as ChatTool,
          ]),
        ),
      }
    : turn;

const replayState = (items: readonly ReplayItem[]): ChatState => {
  const replayed = items.reduce<ChatState>(
    (acc, item) =>
      applyChatAction(
        acc,
        item.kind === "prompt"
          ? { type: "local.sent", text: item.text, ...(item.uuid ? { id: item.uuid } : {}) }
          : item.event,
      ),
    initialChat,
  );
  return { ...replayed, turns: replayed.turns.map(withoutUnapproved) };
};

type ChatStore = ChatState & { readonly dispatch: (action: ChatAction) => void };

export const useChatStore = createChatScoped<ChatStore>()((set) => ({
  ...initialChat,
  dispatch: (action) =>
    set((state) => {
      const next = applyChatAction(state, action);
      const band = action.type.startsWith("local.")
        ? next.ponytail
        : nextBand(next.ponytail, action as AgentEvent, (id) => toolCallOf(state, id as ToolUseId));
      return band === next.ponytail ? next : { ...next, ponytail: band };
    }),
}));
