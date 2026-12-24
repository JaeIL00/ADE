import { isAbsolute, relative } from "node:path";
import { COMPACTING_STATUS, PERMISSION_MODES, type PermissionMode } from "#shared/domain/agent.mts";
import type {
  AgentEvent,
  ChatConfig,
  ImageAttachment,
  RateLimitInfo,
  RateLimitWindow,
  TaskUsage,
  ToolResult,
  TurnEnding,
  TurnFailure,
  TurnContext,
  TurnUsage,
  UserMessageInput,
} from "#shared/domain/agent.mts";
import type { BlockId, ProjectPath, SessionId, ToolUseId, TurnId } from "#shared/domain/brand.mts";
import type { ContextBreakdown, ContextCategory } from "#shared/domain/usage.mts";
import { PLANS_DIR } from "#shared/domain/plan-file.mts";
import { type PonytailLevel, ponytailLevelOf } from "#shared/domain/ponytail.mts";
import { type PlanTask, addTask, createdTaskId, toTodoItems, updateTask } from "#shared/domain/task-list.mts";
import { type ToolCall, toToolCall } from "#shared/domain/tool.mts";
import { riskOf } from "./risk.mts";
import { type SentMessages, claimMessages, noSentMessages, recordSent } from "./sent-messages.mts";

type Json = Readonly<Record<string, unknown>>;

// 느슨한 접근자 (SDK 형식이 바뀌어도 이 파일만 고침, PRD R3)
const obj = (value: unknown): Json => (value && typeof value === "object" ? (value as Json) : {});
const arr = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

// 훅이 남긴 이유 (stderr 첫 몇 줄, 300자): 카드 아래 한 줄에 "왜 막았는지"
const HOOK_DETAIL_MAX = 300;
const hookDetailOf = (stderr: string | null): string | null => {
  const trimmed = stderr?.trim() ?? "";
  return trimmed ? trimmed.slice(0, HOOK_DETAIL_MAX) : null;
};
const num = (value: unknown): number | null => (typeof value === "number" ? value : null);

/** 어댑터 상태: 턴 번호, 스트림으로 이미 받은 메시지, 턴에서 바뀐 파일 */
export type AdapterState = {
  readonly cwd: string;
  readonly turn: number;
  readonly turnId: TurnId | null;
  readonly sent: SentMessages;
  // 스트림 message_start로 받은 메시지 id (assistant 메시지 본문 중복 방지)
  readonly streamed: ReadonlySet<string>;
  readonly currentMessage: string | null;
  // 결과를 기다리는 변경 도구 (toolUseId → 프로젝트 경로). 성공한 결과만 touched에 넣음
  readonly pendingChanges: ReadonlyMap<string, ProjectPath>;
  readonly touched: ReadonlySet<string>;
  // 이 세션에서 지금까지의 비용 (result.total_cost_usd는 세션 누적 → 턴별로 뺌)
  readonly costSoFar: number;
  // TaskCreate/TaskUpdate 작업 목록 (세션 내내 유지, M0-S15)
  readonly tasks: readonly PlanTask[];
  // id를 결과로 기다리는 TaskCreate (toolUseId → 호출)
  readonly pendingTaskCreates: ReadonlyMap<string, Extract<ToolCall, { kind: "taskCreate" }>>;
  // 이 턴의 API 실패 종류 (assistant error, result와 함께 turn.end로)
  readonly failure: TurnFailure | null;
  // 실행 중인 훅의 시작 시각 (hookId → ms): 끝날 때 걸린 시간 (목업 14-10 느린 훅)
  readonly hookStarts?: ReadonlyMap<string, number>;
};

// turn: 시작 턴 번호 (세션을 바꿔도 화면의 턴 id가 겹치지 않게 이어 셈)
// savedCost: 이어 연 세션의 누적이 시작하는 값
export const createAdapterState = (cwd: string, turn = 0, savedCost = 0): AdapterState => ({
  cwd,
  turn,
  turnId: null,
  sent: noSentMessages,
  streamed: new Set(),
  currentMessage: null,
  pendingChanges: new Map(),
  touched: new Set(),
  costSoFar: savedCost,
  failure: null,
  tasks: [],
  pendingTaskCreates: new Map(),
});

// 사용자 메시지를 보낼 때
export const noteUserMessage = (state: AdapterState, id: string, message: UserMessageInput): AdapterState => ({
  ...state,
  sent: recordSent(state.sent, id, message),
});

export type AdaptResult = {
  readonly state: AdapterState;
  readonly events: readonly AgentEvent[];
  // 변환하지 않은 메시지 종류 (로그용)
  readonly ignored: string | null;
};

const done = (state: AdapterState, events: readonly AgentEvent[], ignored: string | null = null): AdaptResult => ({
  state,
  events,
  ignored,
});

const blockId = (messageId: string, index: number): BlockId => `${messageId}:${index}` as BlockId;

// 프로젝트 기준 경로 (밖이면 null)
const projectPath = (cwd: string, path: string): ProjectPath | null => {
  const rel = isAbsolute(path) ? relative(cwd, path) : path;
  return rel === "" || rel.startsWith("..") ? null : (rel as ProjectPath);
};

const changedPath = (tool: ToolCall): string | null =>
  tool.kind === "edit" || tool.kind === "write" ? tool.path : null;

// CLI가 알려 준 지금 권한 모드 (init·status): Plan 승인으로 나가거나 "항상 허용"으로 바뀐 모드를 설정 바에 맞춤
const modeEventOf = (m: Json): readonly AgentEvent[] => {
  const mode = text(m["permissionMode"]);
  return mode && (PERMISSION_MODES as readonly string[]).includes(mode)
    ? [{ type: "permissions.mode", mode: mode as PermissionMode }]
    : [];
};

// userMessageId: 이 턴을 연 메시지 (없으면 자동 턴)
const onInit = (state: AdapterState, m: Json, userMessageId: string | undefined): AdaptResult => {
  const turn = state.turn + 1;
  const turnId = `turn-${turn}` as TurnId;
  const next: AdapterState = {
    ...state,
    // 실제 작업 폴더 (realpath일 수 있음)
    cwd: text(m["cwd"]) ?? state.cwd,
    turn,
    turnId,
    touched: new Set(),
    pendingChanges: new Map(),
    // 스트림 여부는 같은 턴의 완성 메시지에만 쓰이므로 턴마다 비움 (대화 내내 쌓이지 않게)
    streamed: new Set(),
    currentMessage: null,
  };
  const init: AgentEvent = {
    type: "session.init",
    sessionId: (text(m["session_id"]) ?? "") as SessionId,
    model: text(m["model"]) ?? "",
    cwd: text(m["cwd"]) ?? state.cwd,
    tools: arr(m["tools"]).flatMap((tool) => (typeof tool === "string" ? [tool] : [])),
    slashCommands: arr(m["slash_commands"]).flatMap((command) => (typeof command === "string" ? [command] : [])),
    mcp: arr(m["mcp_servers"]).map((server) => ({
      name: text(obj(server)["name"]) ?? "",
      status: text(obj(server)["status"]) ?? "",
    })),
    cliVersion: text(m["claude_code_version"]),
  };
  return done(next, [
    init,
    ...modeEventOf(m),
    { type: "turn.start", turnId, ...(userMessageId ? { origin: "user", userMessageId } : { origin: "auto" }) },
  ]);
};

// 스트림 조각: 텍스트·thinking 증분만 (도구 입력은 assistant 메시지에서 완성본으로)
const onStream = (state: AdapterState, m: Json): AdaptResult => {
  const event = obj(m["event"]);
  const type = text(event["type"]);
  const turnId = state.turnId;
  const subagent = m["parent_tool_use_id"] !== null && m["parent_tool_use_id"] !== undefined;
  const messageId = text(obj(event["message"])["id"]);
  const withMessage =
    type === "message_start" && messageId && !subagent
      ? { ...state, streamed: new Set([...state.streamed, messageId]), currentMessage: messageId }
      : state;
  const delta = obj(event["delta"]);
  const index = num(event["index"]) ?? 0;
  const current = withMessage.currentMessage;
  const chunk =
    type === "content_block_delta" && delta["type"] === "text_delta"
      ? { kind: "text.delta" as const, value: text(delta["text"]) ?? "" }
      : type === "content_block_delta" && delta["type"] === "thinking_delta"
        ? { kind: "thinking.delta" as const, value: text(delta["thinking"]) ?? "" }
        : null;
  return done(
    withMessage,
    chunk && chunk.value !== "" && turnId && current && !subagent
      ? [{ type: chunk.kind, turnId, blockId: blockId(current, index), text: chunk.value }]
      : [],
  );
};

// 완성된 assistant 메시지: 도구 호출, 스트림을 받지 않은 경우의 본문
// SDK assistant error → 사용자가 할 일이 정해진 실패 (나머지는 원래 문구 그대로)
const FAILURE_OF: Readonly<Record<string, TurnFailure>> = {
  authentication_failed: "auth",
  oauth_org_not_allowed: "auth",
  billing_error: "billing",
  account_on_hold: "billing",
  overloaded: "overloaded",
  server_error: "overloaded",
  model_not_found: "model",
};

export const failureOf = (error: unknown): TurnFailure | null =>
  typeof error === "string" ? (FAILURE_OF[error] ?? null) : null;

const onAssistant = (state: AdapterState, m: Json): AdaptResult => {
  // 메인 대화의 API 오류 메시지: 본문은 CLI 영어 안내("Invalid API key · Please run /login")라 그리지 않고 안내 카드로
  const failure = text(m["parent_tool_use_id"]) ? null : failureOf(m["error"]);
  return failure ? done({ ...state, failure }, []) : onAssistantContent(state, m);
};

const onAssistantContent = (state: AdapterState, m: Json): AdaptResult => {
  const message = obj(m["message"]);
  const messageId = text(message["id"]) ?? "";
  const parent = text(m["parent_tool_use_id"]);
  const turnId = state.turnId ?? ("turn-0" as TurnId);
  const streamed = state.streamed.has(messageId);
  const blocks = arr(message["content"]).map(obj);
  const tools = blocks
    .filter((block) => block["type"] === "tool_use")
    .map((block) => ({
      id: text(block["id"]) ?? "",
      tool: toToolCall(text(block["name"]) ?? "", obj(block["input"])),
    }));
  const textEvents: readonly AgentEvent[] =
    streamed || parent
      ? []
      : blocks.flatMap((block, index): readonly AgentEvent[] => {
          const body =
            block["type"] === "text"
              ? text(block["text"])
              : block["type"] === "thinking"
                ? text(block["thinking"])
                : null;
          return body
            ? [
                {
                  type: block["type"] === "text" ? "text.delta" : "thinking.delta",
                  turnId,
                  blockId: blockId(messageId, index),
                  text: body,
                },
              ]
            : [];
        });
  const toolEvents = tools.flatMap(({ id, tool }): readonly AgentEvent[] => [
    {
      type: "tool.start",
      turnId,
      toolUseId: id as ToolUseId,
      ...(parent ? { parentToolUseId: parent as ToolUseId } : {}),
      tool: parent ? tool : withTaskSubject(tool, state.tasks),
      risk: riskOf(tool),
    },
    ...(tool.kind === "todoWrite" && !parent ? [{ type: "todo.update" as const, items: tool.todos }] : []),
  ]);
  const changes = tools.flatMap(({ id, tool }) => {
    const path = changedPath(tool);
    const inProject = path ? projectPath(state.cwd, path) : null;
    return inProject ? [[id, inProject] as const] : [];
  });
  // 메인 대화의 작업 목록 도구만 (서브에이전트 작업은 화면 목록에 넣지 않음)
  const own = parent ? [] : tools;
  const creates = own.flatMap(({ id, tool }) => (tool.kind === "taskCreate" ? [[id, tool] as const] : []));
  const updates = own.flatMap(({ tool }) => (tool.kind === "taskUpdate" ? [tool] : []));
  const tasks = updates.reduce(updateTask, state.tasks);
  return done(
    {
      ...state,
      pendingChanges: new Map([...state.pendingChanges, ...changes]),
      pendingTaskCreates:
        creates.length > 0 ? new Map([...state.pendingTaskCreates, ...creates]) : state.pendingTaskCreates,
      tasks,
    },
    [...textEvents, ...toolEvents, ...(updates.length > 0 ? [todoUpdate(tasks)] : [])],
  );
};

// TaskUpdate는 id만 실림("작업 #2 완료") → 화면에 그 작업 이름을 보이게 지금 목록에서 채움 (이름을 바꾸는 호출은 그대로)
const withTaskSubject = (tool: ToolCall, tasks: readonly PlanTask[]): ToolCall =>
  tool.kind === "taskUpdate" && tool.subject === null
    ? { ...tool, subject: tasks.find((task) => task.id === tool.taskId)?.content ?? null }
    : tool;

const todoUpdate = (tasks: readonly PlanTask[]): AgentEvent => ({ type: "todo.update", items: toTodoItems(tasks) });

// tool_result 본문 (문자열 또는 text 블록 배열)
const resultText = (content: unknown): string =>
  typeof content === "string"
    ? content
    : arr(content)
        .map((part) => text(obj(part)["text"]) ?? "")
        .join("");

const IMAGE_TYPES: ReadonlySet<string> = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

// tool_result 안의 base64 이미지 블록 (스크린샷 MCP·이미지 Read)
const resultImages = (content: unknown): readonly ImageAttachment[] =>
  arr(content)
    .map(obj)
    .filter((part) => part["type"] === "image")
    .map((part) => obj(part["source"]))
    .flatMap((source) => {
      const mediaType = text(source["media_type"]) ?? "";
      const data = text(source["data"]);
      return source["type"] === "base64" && data && IMAGE_TYPES.has(mediaType)
        ? [{ mediaType: mediaType as ImageAttachment["mediaType"], data }]
        : [];
    });

const onUser = (state: AdapterState, m: Json): AdaptResult => {
  const blocks = arr(obj(m["message"])["content"])
    .map(obj)
    .filter((block) => block["type"] === "tool_result");
  // 성공한 변경 도구의 파일만 턴 변경 목록에 (거부·중단된 Edit 제외)
  const succeeded = blocks
    .filter((block) => block["is_error"] !== true)
    .flatMap((block) => {
      const path = state.pendingChanges.get(text(block["tool_use_id"]) ?? "");
      return path ? [path] : [];
    });
  const finished = new Set(blocks.map((block) => text(block["tool_use_id"]) ?? ""));
  // TaskCreate 결과에서 작업 id (구조화 결과는 메시지당 하나라 결과 블록이 하나일 때만)
  const structured = blocks.length === 1 ? m["tool_use_result"] : undefined;
  const created = blocks
    .filter((block) => block["is_error"] !== true)
    .flatMap((block) => {
      const tool = state.pendingTaskCreates.get(text(block["tool_use_id"]) ?? "");
      const id = tool ? createdTaskId(structured, resultText(block["content"])) : null;
      return tool && id ? [{ id, tool }] : [];
    });
  const tasks = created.reduce((acc, { id, tool }) => addTask(acc, id, tool), state.tasks);
  const next: AdapterState = {
    ...state,
    touched: new Set([...state.touched, ...succeeded]),
    pendingChanges: new Map([...state.pendingChanges].filter(([id]) => !finished.has(id))),
    pendingTaskCreates:
      state.pendingTaskCreates.size > 0
        ? new Map([...state.pendingTaskCreates].filter(([id]) => !finished.has(id)))
        : state.pendingTaskCreates,
    tasks,
  };
  const results = blocks.map((block): AgentEvent => {
    const images = resultImages(block["content"]);
    return {
      type: "tool.result",
      toolUseId: (text(block["tool_use_id"]) ?? "") as ToolUseId,
      result: {
        isError: block["is_error"] === true,
        text: resultText(block["content"]),
        ...(images.length > 0 ? { images } : {}),
      } satisfies ToolResult,
    };
  });
  return done(next, [...results, ...(created.length > 0 ? [todoUpdate(tasks)] : [])]);
};

const windowOf = (value: unknown): RateLimitWindow | null => {
  const window = obj(value);
  return Object.keys(window).length === 0
    ? null
    : { utilization: num(window["utilization"]), resetsAt: num(window["resetsAt"]) };
};

// M0-S2 형태
export const toRateLimitInfo = (m: Json): RateLimitInfo => {
  const info = obj(m["rate_limit_info"]);
  const windows = obj(info["unifiedWindows"]);
  return {
    status: text(info["status"]) ?? "unknown",
    limitType: text(info["rateLimitType"]),
    fiveHour: windowOf(windows["five_hour"]),
    sevenDay: windowOf(windows["seven_day"]),
    overageStatus: text(info["overageStatus"]),
    usingOverage: info["isUsingOverage"] === true,
  };
};

// 오류 result의 원인 문장 (SDKResultError는 result 대신 errors 배열)
const errorsOf = (m: Json): readonly string[] =>
  Array.isArray(m["errors"])
    ? m["errors"].filter((item): item is string => typeof item === "string" && item !== "")
    : [];

// result → 턴 끝 방식 (M0-S5·S13): 중단은 terminal_reason "aborted…" 기준
// error_during_execution은 시작 실패·실행 오류에도 쓰임 (errors에 원인) — 원인이 있으면 "중단됨"이 아니라 오류
export const endingOf = (m: Json): TurnEnding => {
  const reason = text(m["terminal_reason"]) ?? "";
  const subtype = text(m["subtype"]) ?? "";
  return reason.startsWith("aborted") || (subtype === "error_during_execution" && errorsOf(m).length === 0)
    ? "interrupted"
    : subtype === "error_max_turns"
      ? "maxTurns"
      : m["is_error"] === true
        ? "error"
        : "completed";
};

const usageOf = (value: unknown): TurnUsage => {
  const usage = obj(value);
  return {
    inputTokens: num(usage["input_tokens"]) ?? 0,
    outputTokens: num(usage["output_tokens"]) ?? 0,
    cacheReadTokens: num(usage["cache_read_input_tokens"]) ?? 0,
    cacheCreationTokens: num(usage["cache_creation_input_tokens"]) ?? 0,
  };
};

/**
 * 컨텍스트 사용량 (US-03): 마지막 API 호출의 입력(+캐시) 토큰 / 모델 컨텍스트 창
 * @returns 값이 없으면 null
 */
export const contextOf = (m: Json): TurnContext | null => {
  const usage = obj(m["usage"]);
  const last = obj(arr(usage["iterations"]).at(-1) ?? usage);
  const used =
    (num(last["input_tokens"]) ?? 0) +
    (num(last["cache_read_input_tokens"]) ?? 0) +
    (num(last["cache_creation_input_tokens"]) ?? 0);
  const windows = Object.values(obj(m["modelUsage"])).flatMap((model) => {
    const size = num(obj(model)["contextWindow"]);
    return size ? [size] : [];
  });
  const window = windows.length > 0 ? Math.max(...windows) : null;
  return window && used > 0 ? { usedTokens: used, windowTokens: window } : null;
};

const onResult = (state: AdapterState, m: Json): AdaptResult => {
  const reported = num(m["total_cost_usd"]) ?? state.costSoFar;
  // 시작 실패·비정상 종료 결과는 누적이 0으로 채워짐: 그대로 두면 다음 턴에 지난 비용이 한꺼번에 붙음
  const total = reported === 0 && m["is_error"] === true ? state.costSoFar : reported;
  // 세션 누적 비용 → 이 턴 비용 (새 세션이면 누적이 다시 0부터)
  const turnCost = total >= state.costSoFar ? total - state.costSoFar : total;
  const context = contextOf(m);
  const durationMs = num(m["duration_ms"]);
  return done({ ...state, currentMessage: null, costSoFar: total, failure: null }, [
    {
      type: "turn.end",
      turnId: state.turnId ?? ("turn-0" as TurnId),
      ending: endingOf(m),
      ...(state.failure ? { failure: state.failure } : {}),
      // 오류 result는 result가 없고 errors에 원인: 대화에 이유 없이 끝나지 않게
      resultText: text(m["result"]) ?? (errorsOf(m).length > 0 ? errorsOf(m).join("\n") : null),
      usage: usageOf(m["usage"]),
      costUsd: turnCost,
      ...(durationMs !== null && durationMs !== undefined ? { durationMs } : {}),
      touchedPaths: [...state.touched] as ProjectPath[],
      ...(context ? { context } : {}),
    },
  ]);
};

// 작업 사용량 (task_progress·task_notification)
const taskUsageOf = (value: unknown): TaskUsage | null => {
  const usage = obj(value);
  const tokens = num(usage["total_tokens"]);
  return tokens === null
    ? null
    : { totalTokens: tokens, toolUses: num(usage["tool_uses"]) ?? 0, durationMs: num(usage["duration_ms"]) ?? 0 };
};

// ponytail 훅 출력이면 레벨 이벤트 (PT-09)
const ponytailEventOf = (stdout: string): AgentEvent[] => {
  const level = ponytailLevelOf(stdout);
  return level ? [{ type: "ponytail.level", level }] : [];
};

// 승인을 묻지 않고 거부한 쪽 (PermissionDecisionReason)
const DENIED_BY: Readonly<Record<string, string>> = {
  classifier: "자동 모드 분류기",
  rule: "거부 규칙",
  mode: "권한 모드",
  asyncAgent: "백그라운드 에이전트",
};

const deniedReasonOf = (m: Json): string => {
  const by = DENIED_BY[text(m["decision_reason_type"]) ?? ""];
  const reason = text(m["decision_reason"]) ?? text(m["message"]) ?? "";
  return by ? `${by}: ${reason}` : reason;
};

// 활동이 아닌 작업 (감시자·정리 작업): 작업 목록에 넣지 않음
const ambientTask = (m: Json): boolean => m["ambient"] === true || m["skip_transcript"] === true;

// system 하위 종류
const onSystem = (state: AdapterState, m: Json, now: number): AdaptResult => {
  const subtype = text(m["subtype"]) ?? "";
  const turnId = state.turnId;
  switch (subtype) {
    case "thinking_tokens":
      return done(
        state,
        turnId ? [{ type: "thinking.tokens", turnId, estimated: num(m["estimated_tokens"]) ?? 0 }] : [],
      );
    case "hook_started":
    case "hook_response": {
      const hookId = text(m["hook_id"]) ?? "";
      const starts = state.hookStarts ?? new Map<string, number>();
      const startedAt = starts.get(hookId);
      const nextStarts =
        subtype === "hook_started"
          ? new Map([...starts, [hookId, now]])
          : new Map([...starts].filter(([id]) => id !== hookId));
      return done({ ...state, hookStarts: nextStarts }, [
        {
          type: "hook.progress",
          hookId: text(m["hook_id"]) ?? "",
          name: text(m["hook_name"]) ?? "",
          phase: subtype === "hook_started" ? "started" : "done",
          outcome: text(m["outcome"]),
          ...(subtype === "hook_response"
            ? {
                event: text(m["hook_event"]),
                exitCode: num(m["exit_code"]) ?? null,
                detail: hookDetailOf(text(m["stderr"])),
                durationMs: startedAt === undefined ? null : now - startedAt,
              }
            : {}),
        },
        ...(subtype === "hook_response" ? ponytailEventOf(text(m["stdout"]) ?? "") : []),
      ]);
    }
    case "permission_denied":
      return done(state, [
        {
          type: "permission.denied",
          toolUseId: (text(m["tool_use_id"]) ?? "") as ToolUseId,
          reason: deniedReasonOf(m),
        },
      ]);
    case "task_summary":
      return done(state, [{ type: "status", text: text(m["detail"]) }]);
    case "status":
      return done(state, [
        {
          type: "status",
          text: m["status"] === "requesting" ? "요청 중" : m["status"] === "compacting" ? COMPACTING_STATUS : null,
        },
        ...modeEventOf(m),
      ]);
    case "background_tasks_changed":
      return done(state, [
        {
          type: "tasks.update",
          at: now,
          tasks: arr(m["tasks"])
            .map(obj)
            .filter((task) => !ambientTask(task))
            .map((task) => ({
              taskId: text(task["task_id"]) ?? "",
              description: text(task["description"]) ?? "",
              type: text(task["task_type"]) ?? "",
            })),
        },
      ]);
    case "task_started":
      return done(
        state,
        ambientTask(m)
          ? []
          : [
              {
                type: "task.start",
                taskId: text(m["task_id"]) ?? "",
                toolUseId: text(m["tool_use_id"]) as ToolUseId | null,
                description: text(m["description"]) ?? "",
                taskType: text(m["task_type"]) ?? "",
                subagentType: text(m["subagent_type"]),
                backgrounded: m["is_backgrounded"] === true,
                at: now,
              },
            ],
      );
    case "task_updated": {
      const patch = obj(m["patch"]);
      return done(state, [
        {
          type: "task.patch",
          taskId: text(m["task_id"]) ?? "",
          status: text(patch["status"]),
          backgrounded: typeof patch["is_backgrounded"] === "boolean" ? patch["is_backgrounded"] : null,
          at: now,
        },
      ]);
    }
    case "task_progress":
      return done(state, [
        {
          type: "task.progress",
          taskId: text(m["task_id"]) ?? "",
          summary: text(m["summary"]),
          lastTool: text(m["last_tool_name"]),
          usage: taskUsageOf(m["usage"]),
        },
      ]);
    case "task_notification": {
      const usage = taskUsageOf(m["usage"]);
      return done(
        state,
        ambientTask(m)
          ? []
          : [
              {
                type: "task.done",
                taskId: text(m["task_id"]) ?? "",
                status: text(m["status"]) ?? "",
                outputFile: text(m["output_file"]),
                summary: text(m["summary"]),
                ...(usage ? { usage } : {}),
                at: now,
              },
            ],
      );
    }
    case "compact_boundary": {
      const meta = obj(m["compact_metadata"]);
      return done(state, [
        {
          type: "context.compacted",
          trigger: meta["trigger"] === "manual" ? "manual" : "auto",
          preTokens: num(meta["pre_tokens"]) ?? 0,
          postTokens: num(meta["post_tokens"]) ?? null,
        },
      ]);
    }
    case "api_retry":
      return done(state, [
        {
          type: "api.retry",
          attempt: num(m["attempt"]) ?? 0,
          delayMs: num(m["retry_delay_ms"]) ?? 0,
          maxRetries: num(m["max_retries"]) ?? 0,
          status: num(m["error_status"]) ?? null,
          cause: typeof m["error"] === "string" ? m["error"] : null,
        },
      ]);
    default:
      return done(state, [], `system/${subtype}`);
  }
};

/**
 * SDK 메시지 하나 → 앱 도메인 이벤트 (ARCH 5.3, 순수 함수)
 * @param now - 수신 시각 (rateLimit.receivedAt)
 * @returns 알 수 없는 종류는 이벤트 없이 ignored에 이름
 */
export const adapt = (state: AdapterState, message: unknown, now: number): AdaptResult => {
  const m = obj(message);
  const { sent, ids } = claimMessages(state.sent, m);
  const claimed: AdapterState = { ...state, sent };
  const opening = m["type"] === "system" && m["subtype"] === "init";
  // 턴을 여는 첫 메시지는 turn.start에, 나머지는 그 턴에 끼어든 메시지로
  const [opener, ...rest] = ids;
  const result = opening ? onInit(claimed, m, opener) : adaptMessage(claimed, m, now);
  const messageIds = opening ? rest : ids;
  const turnId = result.state.turnId;
  const absorbed: readonly AgentEvent[] =
    messageIds.length > 0 && turnId ? [{ type: "messages.absorbed", turnId, messageIds }] : [];
  return { ...result, events: opening ? [...result.events, ...absorbed] : [...absorbed, ...result.events] };
};

const adaptMessage = (state: AdapterState, m: Json, now: number): AdaptResult => {
  switch (m["type"]) {
    case "system":
      return onSystem(state, m, now);
    case "stream_event":
      return onStream(state, m);
    case "assistant":
      return onAssistant(state, m);
    case "user":
      return onUser(state, m);
    case "rate_limit_event":
      return done(state, [{ type: "rateLimit", info: toRateLimitInfo(m), receivedAt: now }]);
    case "result":
      return onResult(state, m);
    // claimMessages가 읽음
    case "command_lifecycle":
      return done(state, []);
    default:
      return done(state, [], String(m["type"] ?? "unknown"));
  }
};

const CATEGORY_KINDS = new Set(["used", "free", "buffer", "deferred"]);

/**
 * getContextUsage 응답 → 컨텍스트 구성 (/context와 같은 분류, kind로 판별하고 이름은 표시용)
 * @returns 형식이 다르면 null
 */
export const toContextBreakdown = (value: unknown): ContextBreakdown | null => {
  const m = obj(value);
  const maxTokens = num(m["maxTokens"]);
  const categories = arr(m["categories"]).flatMap((item): readonly ContextCategory[] => {
    const category = obj(item);
    const kind = text(category["kind"]) ?? (category["isDeferred"] === true ? "deferred" : "used");
    const name = text(category["name"]);
    return name && CATEGORY_KINDS.has(kind)
      ? [{ name, tokens: num(category["tokens"]) ?? 0, kind: kind as ContextCategory["kind"] }]
      : [];
  });
  return maxTokens
    ? {
        model: text(m["model"]) ?? "",
        totalTokens: num(m["totalTokens"]) ?? 0,
        maxTokens,
        percentage: num(m["percentage"]) ?? 0,
        categories,
      }
    : null;
};

// toSdkOptions가 받는 실행 환경
export type SdkOptionDeps = {
  readonly cliPath: string | null;
  readonly env: Readonly<Record<string, string | undefined>>;
  // 새 대화: 앱이 만든 세션 id, 이어가기: resume
  readonly sessionId?: string;
  readonly resumeSessionId?: string;
  // 대화 되감기: 이 항목까지만 이어감 (resume과 함께)
  readonly resumeSessionAt?: string;
  readonly additionalDirectories?: readonly string[];
  // 모델이 adaptive thinking을 지원하는지 (M0-S4)
  readonly adaptiveThinking: boolean;
  // 출력 스타일: 플래그 계층이라 사용자·프로젝트 설정 파일은 건드리지 않고 이 세션만 덮어씀
  readonly outputStyle?: string;
  // ponytail 시작 레벨 (PT-07·10): SessionStart 훅이 PONYTAIL_DEFAULT_MODE로 이 레벨 규칙을 주입
  readonly ponytailLevel?: PonytailLevel;
  // Claude Code 기본 시스템 프롬프트 뒤에 덧붙임 (리버스 SSH 대화의 대상 서버)
  readonly systemPromptAppend?: string;
};

// 구독 로그인만 사용 (ADR 0001 A): API 키는 자식 프로세스 환경에서 제거
export const withoutApiKey = (env: SdkOptionDeps["env"]): Record<string, string> =>
  Object.fromEntries(
    Object.entries(env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined && entry[0] !== "ANTHROPIC_API_KEY",
    ),
  );

/**
 * 대화 설정 → SDK query() 옵션 (PRD 7.3, 선택 속성은 조건부 스프레드)
 */
export const toSdkOptions = (config: ChatConfig, deps: SdkOptionDeps) => ({
  cwd: config.cwd,
  model: config.model,
  permissionMode: config.permissionMode,
  thinking: config.thinking
    ? deps.adaptiveThinking
      ? ({ type: "adaptive" } as const)
      : ({ type: "enabled" } as const)
    : ({ type: "disabled" } as const),
  ...(config.effort ? { effort: config.effort } : {}),
  includePartialMessages: true,
  includeHookEvents: true,
  enableFileCheckpointing: true,
  // 작업별 중지 버튼을 제공하므로 Esc 중단은 턴만 멈추고 백그라운드 작업은 살림 (M3-06)
  perTaskStopAffordance: true,
  // 서브에이전트 진행 한 줄 요약 (작업 목록·개요 패널, M0-S15)
  agentProgressSummaries: true,
  // 사용자·프로젝트 설정(CLAUDE.md, 훅, 플러그인)을 CLI와 똑같이 따름
  settingSources: ["user", "project", "local"] as ("user" | "project" | "local")[],
  env: {
    ...withoutApiKey(deps.env),
    ...(deps.ponytailLevel ? { PONYTAIL_DEFAULT_MODE: deps.ponytailLevel } : {}),
  },
  ...(deps.cliPath ? { pathToClaudeCodeExecutable: deps.cliPath } : {}),
  ...(deps.resumeSessionId ? { resume: deps.resumeSessionId } : deps.sessionId ? { sessionId: deps.sessionId } : {}),
  ...(deps.resumeSessionId && deps.resumeSessionAt ? { resumeSessionAt: deps.resumeSessionAt } : {}),
  ...(deps.additionalDirectories && deps.additionalDirectories.length > 0
    ? { additionalDirectories: [...deps.additionalDirectories] }
    : {}),
  // 계획 파일은 프로젝트 안에 (탐색기에 보이고 편집기로 열 수 있게). 플래그 계층이라 설정 파일은 건드리지 않음
  settings: { plansDirectory: PLANS_DIR, ...(deps.outputStyle ? { outputStyle: deps.outputStyle } : {}) },
  ...(deps.systemPromptAppend
    ? { systemPrompt: { type: "preset" as const, preset: "claude_code" as const, append: deps.systemPromptAppend } }
    : {}),
});
