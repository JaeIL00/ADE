import { alwaysScopeOf, sessionRulesOf } from "#shared/domain/permission-rules.mts";
import { isProtectedBranch } from "#shared/domain/branch.mts";
import type { SessionRule } from "#shared/domain/agent.mts";
import type {
  AgentEvent,
  ApprovalDecision,
  ChatConfig,
  Effort,
  PermissionMode,
  UserMessageInput,
} from "#shared/domain/agent.mts";
import type { RequestId, SessionId } from "#shared/domain/brand.mts";
import type { QuestionAnswer } from "#shared/domain/question.mts";
import type { ContextBreakdown } from "#shared/domain/usage.mts";
import { type SdkModelInfo, findModelOption, toModelOptions, type ModelOption } from "#shared/domain/models.mts";
import type { SdkSlashCommand } from "#shared/domain/skill.mts";
import type { PonytailLevel } from "#shared/domain/ponytail.mts";
import type { PonytailTracker } from "./ponytail-tracker.mts";
import { JOB_OUTPUT_MAX_BYTES } from "#shared/domain/jobs.mts";
import { type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { backgroundOutputOf } from "#shared/domain/jobs.mts";
import type { HookCallbackMatcher, HookEvent, HookInput, HookJSONOutput } from "@anthropic-ai/claude-agent-sdk";
import { forbiddenAgentCommandOf } from "#shared/domain/agent-guard.mts";
import { forEachAsync } from "./async-iter.mts";
import { type InputQueue, createInputQueue } from "./input-queue.mts";
import { type ApprovalBridge, type CanUseTool, createApprovalBridge } from "./approval-bridge.mts";
import {
  type AdapterState,
  adapt,
  createAdapterState,
  noteUserMessage,
  toContextBreakdown,
  toSdkOptions,
} from "./sdk-adapter.mts";

// SDK Query 중 쓰는 부분 (테스트에서 가짜로 대체)
export type QueryLike = AsyncIterable<unknown> & {
  readonly interrupt: () => Promise<unknown>;
  // CLI 프로세스·MCP 연결까지 강제로 정리 (이후 메시지 없음)
  readonly close?: () => void;
  readonly setModel?: (model?: string) => Promise<void>;
  readonly setPermissionMode?: (mode: PermissionMode) => Promise<void>;
  // 이 세션의 설정을 바로 바꿈 (effort)
  readonly applyFlagSettings?: (settings: { readonly effortLevel: Effort }) => Promise<void>;
  readonly supportedModels?: () => Promise<readonly SdkModelInfo[]>;
  readonly supportedCommands?: () => Promise<readonly SdkSlashCommand[]>;
  readonly initializationResult?: () => Promise<{ readonly available_output_styles?: readonly string[] }>;
  readonly stopTask?: (taskId: string) => Promise<void>;
  // 실행 중인 포그라운드 Bash·서브에이전트를 백그라운드로 (Ctrl+B와 같음, M0-S15)
  readonly backgroundTasks?: (toolUseId?: string) => Promise<boolean>;
  readonly getContextUsage?: () => Promise<unknown>;
  readonly rewindFiles?: (userMessageId: string, options?: { dryRun?: boolean }) => Promise<SdkRewindResult>;
  // MCP 서버 다시 연결·상태 (목업 14-13): 실패하면 throw
  readonly reconnectMcpServer?: (serverName: string) => Promise<void>;
  readonly mcpServerStatus?: () => Promise<
    readonly { readonly name: string; readonly status: string; readonly error?: string }[]
  >;
};

// SDK RewindFilesResult 중 쓰는 부분
export type SdkRewindResult = {
  readonly canRewind: boolean;
  readonly error?: string | undefined;
  readonly filesChanged?: readonly string[] | undefined;
  readonly insertions?: number | undefined;
  readonly deletions?: number | undefined;
};

export type QueryFn = (params: {
  prompt: AsyncIterable<unknown>;
  options: ReturnType<typeof toSdkOptions> & {
    canUseTool: CanUseTool;
    persistSession?: boolean;
    hooks?: Partial<Record<HookEvent, HookCallbackMatcher[]>>;
  };
}) => QueryLike;

// 에이전트 자가 병합·승인 차단 (병합 준비 §4-⑧). PreToolUse 훅은 권한 모드보다 먼저 돌아 bypassPermissions에서도 막힘.
// 설정 파일(settingSources)의 훅은 CLI가 이 훅과 함께 실행하므로 따로 합칠 필요 없음
export const guardAgentBash = async (input: HookInput): Promise<HookJSONOutput> => {
  const command =
    "tool_input" in input ? (input.tool_input as { readonly command?: unknown } | null)?.command : undefined;
  return typeof command === "string" && forbiddenAgentCommandOf(command) !== null
    ? {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: "병합과 승인은 ADE 병합 버튼으로만 합니다",
        },
      }
    : {};
};

const AGENT_GUARD_HOOKS: Partial<Record<HookEvent, HookCallbackMatcher[]>> = {
  PreToolUse: [{ matcher: "Bash", hooks: [guardAgentBash] }],
};

export type ClaudeServiceDeps = {
  readonly query: QueryFn;
  readonly emit: (event: AgentEvent) => void;
  readonly isTrusted: (cwd: string) => boolean;
  readonly cliPath: () => Promise<string | null>;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly now: () => number;
  readonly newId: () => string;
  // 변환하지 않은 SDK 메시지 종류 (진단 로그)
  readonly log?: (message: string) => void;
  // 이전 세션이 끝나기를 기다리는 최대 시간 (RF5)
  readonly stopTimeoutMs?: number;
  // 세션 전 모델 목록 확인 쿼리의 최대 시간 (응답 없는 CLI가 남지 않게)
  readonly modelsTimeoutMs?: number;
  // 현재 브랜치 (보호 브랜치 경고, GT-14). 없으면 경고하지 않음
  readonly currentBranch?: (cwd: string) => Promise<string | null>;
  // 첨부 업로드 폴더 등 읽기를 허용할 추가 폴더 (UP-03)
  readonly additionalDirectories?: readonly string[];
  // 백그라운드 작업 출력 파일 읽기 (끝 maxBytes만, M3-06)
  readonly readTail?: (path: string, maxBytes: number) => Promise<string>;
  // Write 승인에서 덮어쓰기인지 판단
  readonly fileExists?: (path: string) => Promise<boolean>;
  // 프로젝트 안 계획 폴더를 Git이 무시하게 (계획이 팀 저장소 변경으로 보이지 않게)
  readonly excludePlans?: (cwd: string) => Promise<void>;
  // ponytail 재사용·호출자 추적기 (PT-17·18). 없으면 세지 않음
  readonly ponytailTracker?: (cwd: string, emit: (event: AgentEvent) => void) => PonytailTracker;
  // 저장된 대화 기록의 마지막 항목 uuid (이어 연 대화의 되감기 분기점)
  readonly lastUuidOf?: (cwd: string, sessionId: string) => Promise<string | null>;
  // 저장된 대화 기록의 누적 비용 (이어 연 CLI의 누적이 여기서 시작함)
  readonly savedCostOf?: (cwd: string, sessionId: string) => Promise<number>;
};

export type { CanUseTool };

// 대화 화면도 같은 판정을 써서 공용 도메인으로 옮김
export { backgroundOutputOf };

// 제한 시간 안에 끝나지 않거나 실패하면 대체 값
const withTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    const settle = (value: T): void => {
      clearTimeout(timer);
      resolve(value);
    };
    void promise.then(settle, () => settle(fallback));
  });

type Session = {
  readonly sessionId: string;
  readonly query: QueryLike;
  readonly queue: InputQueue;
  // 소비 루프 종료 (세션 객체는 하나만 두고 어댑터 상태를 그 안에서 갱신)
  finished: Promise<void>;
  // 소비 루프가 끝남 (승인 대기 중 중단·오류 뒤 SDK 반복자가 던지면 이 query는 더 메시지를 받지 않음, M0-S5)
  ended: boolean;
  // 정리됨: close() 뒤 늦게 오는 이벤트·중단 예외를 새 대화에 내보내지 않음
  closed: boolean;
  adapter: AdapterState;
  readonly approvals: ApprovalBridge;
};

/**
 * 단일 세션 Claude 서비스 (M2-04, RF5): 한 번에 한 대화만 실행
 * 새 대화를 시작하면 이전 대화를 중단하고 끝나기를 기다린 뒤 전환
 */
export const createClaudeService = (deps: ClaudeServiceDeps) => {
  const state: { session: Session | null; models: readonly ModelOption[]; outputStyles: readonly string[] } = {
    session: null,
    models: [],
    outputStyles: [],
  };
  // 작업 id → SDK가 알려준 출력 파일 (Renderer가 임의 경로를 읽지 못하게 id로만 조회)
  const outputs = new Map<string, string>();
  // 보냈지만 아직 턴이 시작되지 않은 메시지 (id → 입력): query가 끝나면 CLI가 가져간 메시지도 사라지므로 되살릴 때 다시 보냄
  const unstarted = new Map<string, UserMessageInput>();
  // "이 대화에서 항상 허용" 규칙 (CH-17): CLI 프로세스 메모리에만 있어 세션을 다시 시작하면 사라짐
  const sessionRules: { list: readonly SessionRule[] } = { list: [] };
  const setSessionRules = (rules: readonly SessionRule[]): void => {
    sessionRules.list = rules;
    deps.emit({ type: "permissions.sessionRules", rules });
  };

  // 되감기 (M4-08, M0-S6): 보낸 메시지 id 순서, 사용자 턴마다 직전 대화 항목 uuid(없으면 null = 첫 턴)
  const rewind = {
    sent: [] as string[],
    forkPoints: new Map<string, string | null>(),
    lastUuid: null as string | null,
    config: null as ChatConfig | null,
    protectedBranches: [] as readonly string[],
    outputStyle: undefined as string | undefined,
    // 이 탭에서 마지막으로 확정된 ponytail 레벨: 다시 시작해도 그 레벨로 (PT-10)
    ponytailLevel: undefined as PonytailLevel | undefined,
    // 시스템 프롬프트 덧붙임 (리버스 SSH 대화의 대상 서버): 다시 시작해도 유지
    systemPromptAppend: undefined as string | undefined,
    turnBase: 0,
  };
  // 남은 예약된 프롬프트 수: 같은 대화를 다시 시작하면 CLI가 예약을 되살리므로 유지
  const crons = { count: 0 };
  const setCrons = (count: number): void => {
    const changed = crons.count !== count;
    crons.count = count;
    changed && deps.emit({ type: "session.crons", count });
  };

  // ponytail 추적기: 새 대화(chat.start)마다 새로, 되감기·복구로 다시 띄울 때는 이어 셈
  const ponytail: { tracker: PonytailTracker | null } = { tracker: null };
  const stopTimeoutMs = deps.stopTimeoutMs ?? 2_000;
  const modelsTimeoutMs = deps.modelsTimeoutMs ?? 30_000;
  // 진행 중인 모델 목록 확인 (동시 요청이 확인 쿼리를 여러 개 띄우지 않게)
  const probing: { current: Promise<IpcResult<readonly ModelOption[]>> | null } = { current: null };

  // 메시지 소비: 어댑터로 변환해 내보냄. 중단·미로그인 뒤 반복자가 던지는 예외는 턴 결과로 이미 알렸으므로 삼킴 (M0-S5·S13)
  const consume = async (session: Session): Promise<void> => {
    const sawResultAfterError = { value: false };
    // 처리하지 않는 SDK 메시지 종류: 세션마다 한 번만 로그 (진행 메시지가 긴 도구 실행 내내 와도 로그가 불지 않게)
    const ignoredKinds = new Set<string>();
    try {
      await forEachAsync(session.query[Symbol.asyncIterator](), (message) => {
        const result = adapt(session.adapter, message, deps.now());
        const raw = message as { readonly type?: unknown; readonly uuid?: unknown };
        session.adapter = result.state;
        const firstIgnored = result.ignored !== null && !ignoredKinds.has(result.ignored);
        firstIgnored && deps.log?.(`무시한 SDK 메시지: ${result.ignored} (이 대화에서 같은 종류는 다시 남기지 않음)`);
        result.ignored && ignoredKinds.add(result.ignored);
        result.events.forEach((event) => {
          event.type === "turn.end" && event.ending !== "completed" && (sawResultAfterError.value = true);
          event.type === "task.done" && event.outputFile && outputs.set(event.taskId, event.outputFile);
          // CLI의 실제 권한 모드: 대화를 다시 시작해도 그 모드로
          event.type === "permissions.mode" &&
            rewind.config &&
            (rewind.config = { ...rewind.config, permissionMode: event.mode });
          event.type === "ponytail.level" && (rewind.ponytailLevel = event.level);
          const tracker = session.closed ? null : ponytail.tracker;
          event.type === "tool.start" && tracker?.toolStart(event.toolUseId, event.tool);
          event.type === "tool.result" && void tracker?.toolResult(event.toolUseId, event.result.isError);
          event.type === "turn.end" && void tracker?.turnEnd();
          // 실행 중인 백그라운드 명령의 출력 파일: SDK는 끝날 때만 알려 주므로 Bash 결과 문장에서 미리 알아냄
          // ("Command running in background with ID: X. Output is being written to: /path") — 개발 서버 주소·로그용
          const running = event.type === "tool.result" ? backgroundOutputOf(event.result.text) : null;
          running && !outputs.has(running.taskId) && outputs.set(running.taskId, running.path);
          // 사용자 턴은 보낸 메시지 id를 달아 되감기 지점으로 (직전 대화 항목 uuid 기록)
          const messageId = event.type === "turn.start" && event.origin === "user" ? rewind.sent.shift() : undefined;
          messageId && rewind.forkPoints.set(messageId, rewind.lastUuid);
          messageId && unstarted.delete(messageId);
          // 함께 가져간 메시지: 다시 시작할 때 또 보내거나 다음 턴의 되감기 지점이 되지 않게
          const absorbed = event.type === "messages.absorbed" ? event.messageIds : [];
          absorbed.length > 0 && (rewind.sent = rewind.sent.filter((id) => !absorbed.includes(id)));
          absorbed.forEach((id) => unstarted.delete(id));
          !session.closed &&
            deps.emit(messageId && event.type === "turn.start" ? { ...event, userMessageId: messageId } : event);
        });
        // 대화 체인 항목 (assistant·tool_result 사용자 메시지)
        (raw.type === "assistant" || raw.type === "user") &&
          typeof raw.uuid === "string" &&
          (rewind.lastUuid = raw.uuid);
      });
    } catch (error) {
      !sawResultAfterError.value &&
        !session.closed &&
        deps.emit({
          type: "error",
          // 다음 보내기에서 같은 대화로 다시 시작하므로(끝난 query 되살리기) 다음 행동은 "다시 보내기"
          error: ipcError(
            "HANDLER_FAILED",
            `Claude 대화가 멈췄습니다: ${error instanceof Error ? error.message : String(error)}. 메시지를 다시 보내면 이어서 시작합니다.`,
          ),
        });
    }
    // 끝난 query의 승인·질문은 답해도 갈 곳이 없으므로 카드를 거둠
    session.approvals.cancelAll();
    session.ended = true;
  };

  // 현재 세션 정리: 승인 취소, 입력 회수, 중단 후 종료 대기 (최대 stopTimeoutMs)
  const stopSession = async (): Promise<readonly UserMessageInput[]> => {
    const session = state.session;
    state.session = null;
    session?.approvals.cancelAll();
    const undelivered = session?.queue.drain() ?? [];
    session?.queue.close();
    await session?.query.interrupt().catch(() => undefined);
    await (session ? Promise.race([session.finished, new Promise((r) => setTimeout(r, stopTimeoutMs))]) : undefined);
    // 끝났든 제한 시간이 지났든 CLI·MCP 연결을 정리 (interrupt만으로는 멈춘 CLI가 남음)
    session && (session.closed = true);
    session?.query.close?.();
    return undelivered;
  };

  const adaptiveFor = (model: string): boolean =>
    findModelOption(state.models, model)?.adaptiveThinking ?? model !== "haiku";

  // 사용할 수 있는 출력 스타일 (초기화 응답, 호출 없음). 빈 목록이면 기존 값 유지
  const loadOutputStyles = async (query: QueryLike): Promise<void> => {
    const styles = await query
      .initializationResult?.()
      .then((result) => result.available_output_styles ?? [])
      .catch(() => []);
    styles && styles.length > 0 && (state.outputStyles = [...styles]);
  };

  // 메시지를 보내지 않는 확인 쿼리로 모델 목록·출력 스타일만 받고, 응답이 없어도 제한 시간 뒤 CLI를 끝냄
  const probeModels = async (cwd: string): Promise<IpcResult<readonly ModelOption[]>> => {
    const cliPath = await deps.cliPath();
    const queue = createInputQueue();
    const probe = deps.query({
      prompt: queue.iterable,
      options: {
        ...toSdkOptions(
          { cwd, model: "default", effort: null, thinking: false, permissionMode: "default" },
          { cliPath, env: deps.env, adaptiveThinking: false },
        ),
        settingSources: [],
        persistSession: false,
        canUseTool: async () => ({ behavior: "deny", message: "모델 목록 확인용 쿼리" }),
      },
    });
    const models = await withTimeout(
      (async () => {
        const received = await probe.supportedModels?.().catch(() => null);
        await (state.outputStyles.length === 0 ? loadOutputStyles(probe) : undefined);
        return received ?? null;
      })(),
      modelsTimeoutMs,
      null,
    );
    queue.close();
    probe.close ? probe.close() : await probe.interrupt().catch(() => undefined);
    // 세션이 먼저 목록을 받았으면 그쪽을 유지
    models && state.models.length === 0 && (state.models = toModelOptions(models));
    return ok(state.models);
  };

  // 확인 쿼리 하나를 띄우고 끝날 때까지 공유
  const startProbe = (cwd: string): Promise<IpcResult<readonly ModelOption[]>> => {
    const running = probeModels(cwd).finally(() => void (probing.current = null));
    probing.current = running;
    return running;
  };

  // 앞선 시작이 끝날 때까지 다음 시작을 기다리게 하는 사슬
  const starting: { current: Promise<unknown> } = { current: Promise.resolve() };

  // 대화 시작 본체 (신뢰 확인·순서 보장은 start가 함)
  const launch = async (
    config: ChatConfig,
    resumeSessionId?: string,
    protectedBranches: readonly string[] = [],
    // 대화 되감기: 이 항목까지만 이어감 (M0-S6)
    resumeAt?: string,
    // 출력 스타일 (없으면 Claude Code 설정을 따름)
    outputStyle?: string,
    // ponytail 시작 레벨 (없으면 ponytail 기본 레벨)
    ponytailLevel?: PonytailLevel,
    // 시스템 프롬프트 덧붙임 (리버스 SSH 대화의 대상 서버, 목업 19)
    systemPromptAppend?: string,
  ): Promise<IpcResult<{ readonly sessionId: SessionId; readonly undelivered: readonly UserMessageInput[] }>> => {
    // 되감기로 다시 시작해도 턴 id가 이어지게
    const turnBase = state.session?.adapter.turn ?? rewind.turnBase;
    const undelivered = await stopSession();
    rewind.turnBase = turnBase;
    rewind.config = config;
    rewind.protectedBranches = protectedBranches;
    rewind.outputStyle = outputStyle;
    rewind.ponytailLevel = ponytailLevel;
    rewind.systemPromptAppend = systemPromptAppend;
    rewind.sent = [];
    unstarted.clear();
    // 새 query는 세션 규칙 없이 시작
    sessionRules.list.length > 0 && setSessionRules([]);
    // 이어 여는 대화는 기록의 마지막 항목부터: 첫 메시지를 되감아도 이전 대화가 남게 (null이면 새 대화로 되감김)
    rewind.lastUuid =
      resumeAt ??
      (resumeSessionId ? ((await deps.lastUuidOf?.(config.cwd, resumeSessionId).catch(() => null)) ?? null) : null);
    const savedCost = resumeSessionId
      ? ((await deps.savedCostOf?.(config.cwd, resumeSessionId).catch(() => 0)) ?? 0)
      : 0;
    const sessionId = resumeSessionId ?? deps.newId();
    const queue = createInputQueue();
    const approvals = createApprovalBridge({
      emit: deps.emit,
      newId: deps.newId,
      protectedBranch: async () => {
        const branch = (await deps.currentBranch?.(config.cwd)) ?? null;
        // 기본 보호(main·master) + 설정의 이름·패턴 (release/* 등, 목업 12-13)
        return branch && isProtectedBranch(branch, protectedBranches) ? branch : null;
      },
      ...(deps.fileExists ? { fileExists: deps.fileExists } : {}),
      onSessionGrant: (updates) => {
        const added = sessionRulesOf(updates).filter(
          (rule) =>
            !sessionRules.list.some(
              (known) => known.toolName === rule.toolName && known.ruleContent === rule.ruleContent,
            ),
        );
        added.length > 0 && setSessionRules([...sessionRules.list, ...added]);
        // 모드 전환 제안(예: 편집 자동 승인)을 받아들이면 CLI 모드가 바뀌므로 알리고, 다시 시작할 때도 유지
        const mode = alwaysScopeOf(updates)
          .flatMap((scope) => (scope.kind === "mode" ? [scope.mode] : []))
          .at(-1);
        mode && rewind.config && (rewind.config = { ...rewind.config, permissionMode: mode });
        mode && deps.emit({ type: "permissions.mode", mode });
      },
    });
    const cliPath = await deps.cliPath();
    // 무시 설정은 덤: 실패해도 대화는 시작
    void deps.excludePlans?.(config.cwd).catch(() => undefined);
    const options = toSdkOptions(config, {
      cliPath,
      env: deps.env,
      adaptiveThinking: adaptiveFor(config.model),
      ...(outputStyle ? { outputStyle } : {}),
      ...(ponytailLevel ? { ponytailLevel } : {}),
      ...(systemPromptAppend ? { systemPromptAppend } : {}),
      ...(deps.additionalDirectories ? { additionalDirectories: deps.additionalDirectories } : {}),
      ...(resumeSessionId ? { resumeSessionId } : { sessionId }),
      ...(resumeSessionId && resumeAt ? { resumeSessionAt: resumeAt } : {}),
    });
    // 턴이 끝날 때 남은 예약 (shortcut: 이어 연 직후·중단된 턴에는 오지 않음, 그때 예약을 놓치면 주기 조회로)
    const noteCrons = async (input: HookInput): Promise<HookJSONOutput> => {
      input.hook_event_name === "Stop" &&
        input.session_crons &&
        !session.closed &&
        setCrons(input.session_crons.length);
      return {};
    };
    const query = deps.query({
      prompt: queue.iterable,
      options: {
        ...options,
        canUseTool: approvals.canUseTool,
        hooks: { ...AGENT_GUARD_HOOKS, Stop: [{ hooks: [noteCrons] }] },
      },
    });
    const session: Session = {
      sessionId,
      query,
      queue,
      adapter: createAdapterState(config.cwd, turnBase, savedCost),
      approvals,
      finished: Promise.resolve(),
      ended: false,
      closed: false,
    };
    session.finished = consume(session);
    state.session = session;
    // 모델 목록은 세션이 뜬 뒤 받음 (M0-S4, 호출 없음)
    void query
      .supportedModels?.()
      .then((models) => (state.models = toModelOptions(models)))
      .catch(() => undefined);
    void loadOutputStyles(query);
    return ok({ sessionId: sessionId as SessionId, undelivered });
  };

  /**
   * 대화 시작 (새 대화 또는 resume). 신뢰하지 않은 폴더는 지금 세션을 건드리지 않고 거부 (M1-10, R5)
   * 겹친 시작(되감기 중 새 대화 등)은 차례로: 앞 세션을 닫지 못한 채 덮어써 CLI가 남지 않게
   * @returns 새 세션 id와 이전 세션에서 전달되지 못한 입력
   */
  const start = (...args: Parameters<typeof launch>): ReturnType<typeof launch> => {
    const run = starting.current.then(() =>
      deps.isTrusted(args[0].cwd)
        ? launch(...args)
        : err(
            ipcError(
              "PROJECT_NOT_TRUSTED",
              "신뢰하지 않은 프로젝트에서는 대화를 시작할 수 없습니다. 먼저 프로젝트를 신뢰하세요.",
            ),
          ),
    );
    starting.current = run.catch(() => undefined);
    return run;
  };

  // 보낸 메시지를 세션 대기열에 (턴이 시작될 때까지 unstarted에 남김)
  const enqueue = (session: Session, id: string, message: UserMessageInput): void => {
    session.adapter = noteUserMessage(session.adapter, id);
    session.queue.push(message, id);
    rewind.sent.push(id);
    unstarted.set(id, message);
  };

  // 진행 중인 같은 대화 다시 시작: 겹친 보내기·규칙 해제가 하나를 함께 기다림 (두 번 시작하면 앞 메시지가 지워짐)
  const relaunching: { current: Promise<IpcResult<unknown>> | null } = { current: null };

  // 같은 대화를 마지막 항목에서 이어 다시 시작: 아직 턴이 시작되지 않은 메시지는 보낸 순서·id 그대로 다시 넣음
  const relaunch = async (from: Session, config: ChatConfig): Promise<IpcResult<unknown>> => {
    const carried = [...unstarted.entries()];
    const restarted = await start(
      config,
      from.sessionId,
      rewind.protectedBranches,
      rewind.lastUuid ?? undefined,
      rewind.outputStyle,
      rewind.ponytailLevel,
      rewind.systemPromptAppend,
    );
    const next = state.session;
    restarted.ok && next && carried.forEach(([id, message]) => enqueue(next, id, message));
    return restarted;
  };

  const relaunchShared = (from: Session, config: ChatConfig): Promise<IpcResult<unknown>> =>
    (relaunching.current ??= relaunch(from, config).finally(() => (relaunching.current = null)));

  // 되감기 미리보기 (dryRun: 바뀔 파일·줄 수, M0-S6)
  const rewindPreview = async (
    messageId: string,
  ): Promise<
    IpcResult<{ readonly files: readonly string[]; readonly insertions: number; readonly deletions: number }>
  > => {
    const result = await state.session?.query
      .rewindFiles?.(messageId, { dryRun: true })
      .catch((error: unknown): SdkRewindResult => ({ canRewind: false, error: String(error) }));
    return result?.canRewind
      ? ok({
          // 프로젝트 기준 경로로 보여줌
          files: (result.filesChanged ?? []).map((file) =>
            rewind.config && file.startsWith(`${rewind.config.cwd}/`) ? file.slice(rewind.config.cwd.length + 1) : file,
          ),
          insertions: result.insertions ?? 0,
          deletions: result.deletions ?? 0,
        })
      : err(ipcError("HANDLER_FAILED", `되감을 수 없습니다. ${result?.error ?? "진행 중인 대화가 없습니다."}`));
  };

  /**
   * 되감기 (M4-08, CH-13): code = 파일만 체크포인트로, conversation = 그 메시지 직전까지만 이어가는 새 query, both = 둘 다
   * @param messageId - 되감을 사용자 메시지 (그 메시지 이전 상태로)
   */
  const rewindTo = async (
    messageId: string,
    mode: "code" | "conversation" | "both",
  ): Promise<IpcResult<{ readonly sessionId: string | null }>> => {
    const withCode = mode !== "conversation";
    const withConversation = mode !== "code";
    const files = withCode
      ? await state.session?.query
          .rewindFiles?.(messageId)
          .catch((error: unknown): SdkRewindResult => ({ canRewind: false, error: String(error) }))
      : null;
    const codeFailed = withCode && !files?.canRewind;
    const known = rewind.forkPoints.has(messageId);
    const fork = rewind.forkPoints.get(messageId) ?? null;
    const sessionId = state.session?.sessionId ?? null;
    const config = rewind.config;
    // 첫 턴으로 되감으면 새 대화 (이어갈 항목이 없음)
    const restarted =
      !codeFailed && withConversation && known && config
        ? await start(
            config,
            fork && sessionId ? sessionId : undefined,
            rewind.protectedBranches,
            fork ?? undefined,
            rewind.outputStyle,
            rewind.ponytailLevel,
            rewind.systemPromptAppend,
          )
        : null;
    return codeFailed
      ? err(ipcError("HANDLER_FAILED", `파일을 되감지 못했습니다. ${files?.error ?? "진행 중인 대화가 없습니다."}`))
      : withConversation && !known
        ? err(ipcError("INVALID_INPUT", "되감을 수 없는 메시지입니다."))
        : restarted && !restarted.ok
          ? restarted
          : ok({ sessionId: restarted?.ok ? restarted.value.sessionId : sessionId });
  };

  return {
    // 새 대화: ponytail 지표를 0부터 (내부 재시작은 start를 직접 불러 이어 셈)
    start: (...args: Parameters<typeof start>): ReturnType<typeof start> => {
      setCrons(0);
      ponytail.tracker =
        deps.ponytailTracker?.(args[0].cwd, (event) => state.session?.closed || deps.emit(event)) ?? null;
      return start(...args);
    },
    rewindPreview,
    rewind: rewindTo,
    send: async (input: UserMessageInput): Promise<IpcResult<{ readonly messageId: string }>> => {
      // 다시 시작하는 중이면 (세션이 잠시 비어 있음) 끝난 뒤 새 세션에 넣음
      await relaunching.current;
      // 끝난 query에 넣으면 아무도 가져가지 않아 "대기 중"으로 영영 남음: 같은 대화를 이어서 다시 시작한 뒤 보냄
      const dead = state.session?.ended === true ? state.session : null;
      const revived = dead && rewind.config ? await relaunchShared(dead, rewind.config) : null;
      revived && !revived.ok && deps.log?.(`끝난 대화를 다시 시작하지 못함: ${revived.error.message}`);
      const session = state.session;
      const messageId = deps.newId();
      // 다시 시작하지 못했으면 죽은 대기열에 넣지 않고 실패로 알림
      revived?.ok !== false && session && enqueue(session, messageId, input);
      return revived && !revived.ok
        ? revived
        : session
          ? ok({ messageId })
          : err(ipcError("NO_WORKSPACE", "진행 중인 대화가 없습니다. 새 대화를 시작하세요."));
    },
    // 세션 규칙 모두 해제: 같은 대화를 마지막 항목에서 이어 다시 시작 (규칙은 CLI 메모리에만 있어 따로 지울 수 없음)
    clearSessionRules: async (): Promise<IpcResult<Record<string, never>>> => {
      const session = state.session;
      const restarted =
        session && rewind.config && sessionRules.list.length > 0 ? await relaunchShared(session, rewind.config) : null;
      return restarted && !restarted.ok ? restarted : ok({});
    },
    interrupt: async (): Promise<IpcResult<Record<string, never>>> => {
      await state.session?.query.interrupt().catch(() => undefined);
      return ok({});
    },
    // MCP 서버 다시 연결 (목업 14-13): 성공·실패와 상관없이 바뀐 상태(실패 원인 포함)를 다시 읽어 알림
    reconnectMcp: async (name: string): Promise<IpcResult<Record<string, never>>> => {
      const query = state.session?.query;
      const failure = query?.reconnectMcpServer
        ? await query.reconnectMcpServer(name).then(
            () => null,
            (error: unknown) => (error instanceof Error ? error.message : String(error)),
          )
        : "이 Claude Code 버전은 다시 연결을 지원하지 않습니다.";
      const statuses = await query?.mcpServerStatus?.().catch(() => null);
      statuses &&
        deps.emit({
          type: "session.mcp",
          mcp: statuses.map((server) => ({
            name: server.name,
            status: server.status,
            ...(server.error ? { error: server.error } : {}),
          })),
        });
      return query === undefined
        ? err(ipcError("NO_WORKSPACE", "진행 중인 대화가 없습니다."))
        : failure === null
          ? ok({})
          : err(ipcError("HANDLER_FAILED", `${name} 서버에 다시 연결하지 못했습니다. ${failure}`));
    },
    setConfig: async (patch: {
      readonly model?: string | undefined;
      readonly permissionMode?: PermissionMode | undefined;
      readonly effort?: Effort | undefined;
    }): Promise<IpcResult<Record<string, never>>> => {
      const effortBefore = rewind.config?.effort ?? null;
      // 먼저 저장: 대화를 다시 시작할 때(끝난 query 되살리기·되감기) 바꾼 모델·권한 모드가 유지되게
      // (멈춘·끝난 query는 아래 호출이 거부되므로 저장이 뒤에 있으면 바꾼 값을 잃음)
      rewind.config &&
        (rewind.config = {
          ...rewind.config,
          ...(patch.model ? { model: patch.model } : {}),
          ...(patch.permissionMode ? { permissionMode: patch.permissionMode } : {}),
          ...(patch.effort ? { effort: patch.effort } : {}),
        });
      const query = state.session?.ended ? undefined : state.session?.query;
      patch.model && (await query?.setModel?.(patch.model));
      patch.permissionMode && (await query?.setPermissionMode?.(patch.permissionMode));
      const failure = patch.effort
        ? await query?.applyFlagSettings?.({ effortLevel: patch.effort }).then(
            () => null,
            (error: unknown) => (error instanceof Error ? error.message : String(error)),
          )
        : null;
      // 적용하지 못한 effort로 다시 시작하지 않게
      failure && rewind.config && (rewind.config = { ...rewind.config, effort: effortBefore });
      return failure ? err(ipcError("HANDLER_FAILED", `effort를 바꾸지 못했습니다. ${failure}`)) : ok({});
    },
    respondApproval: (requestId: RequestId, decision: ApprovalDecision): IpcResult<Record<string, never>> =>
      state.session?.approvals.respond(requestId, decision)
        ? ok({})
        : err(ipcError("INVALID_INPUT", "이미 끝난 승인 요청입니다.")),
    answerQuestion: (
      requestId: RequestId,
      answer: QuestionAnswer | { readonly skip: true },
    ): IpcResult<Record<string, never>> =>
      state.session?.approvals.answer(requestId, answer)
        ? ok({})
        : err(ipcError("INVALID_INPUT", "이미 끝난 질문입니다.")),
    stop: async (): Promise<IpcResult<{ readonly undelivered: readonly UserMessageInput[] }>> =>
      ok({ undelivered: await stopSession() }),
    /**
     * 유휴 정지 (설계 8.2, 뒤에 있는 작업 공간): CLI만 닫고 대화 설정·되감기 기준은 남김
     * 다음 보내기가 "끝난 query" 경로로 같은 대화를 마지막 항목에서 이어 다시 시작
     * 이 대화에서 항상 허용한 규칙이 있으면 하지 않음 (다시 시작하면 CLI 메모리의 규칙이 사라짐)
     * @returns 멈췄는지
     */
    park: (): boolean => {
      const session = state.session;
      const parkable = session !== null && !session.ended && sessionRules.list.length === 0 && unstarted.size === 0;
      parkable && session.queue.close();
      parkable && (session.closed = true);
      parkable && (session.ended = true);
      parkable && session.query.close?.();
      parkable &&
        deps.log?.("뒤에 있는 작업 공간이 한동안 쓰이지 않아 claude CLI를 멈춤 (다음 메시지에서 이어서 시작)");
      return parkable;
    },
    models: (): readonly ModelOption[] => state.models,
    outputStyles: (): readonly string[] => state.outputStyles,
    // CLI가 바뀜 (수동 경로 변경·업데이트): 다음 확인 쿼리·세션에서 새 목록을 받음. 진행 중인 세션은 그대로
    resetModels: (): void => {
      const hadModels = state.models.length > 0;
      state.models = [];
      hadModels && deps.emit({ type: "models.changed" });
    },
    /**
     * 세션 전 모델 목록 (UX 3): 메시지를 보내지 않는 쿼리로 supportedModels만 받고 닫음
     * 사용자 설정(훅 등)은 불러오지 않음, 신뢰하지 않은 폴더는 기존 목록 그대로
     */
    loadModels: (cwd: string): Promise<IpcResult<readonly ModelOption[]>> => {
      const needed = state.models.length === 0 && deps.isTrusted(cwd);
      const running = needed ? (probing.current ?? startProbe(cwd)) : null;
      return running ?? Promise.resolve(ok(state.models));
    },
    // 백그라운드 작업 중지 (SDK stop_task, 완료 알림은 status stopped로 옴)
    stopTask: async (taskId: string): Promise<IpcResult<Record<string, never>>> => {
      const stop = state.session?.query.stopTask;
      const failed = stop
        ? await stop(taskId).then(
            () => null,
            (error: unknown) => String(error),
          )
        : "진행 중인 대화가 없습니다.";
      return failed === null ? ok({}) : err(ipcError("HANDLER_FAILED", `작업을 중지하지 못했습니다. ${failed}`));
    },
    // 실행 중인 도구 호출(Bash·Agent)을 백그라운드로: moved false면 옮길 작업이 없었음
    backgroundTask: async (toolUseId: string): Promise<IpcResult<{ readonly moved: boolean }>> => {
      const move = state.session?.query.backgroundTasks;
      const result = move
        ? await move(toolUseId).then(
            (moved) => ({ moved }),
            (error: unknown) => ({ error: String(error) }),
          )
        : { error: "진행 중인 대화가 없습니다." };
      return "moved" in result
        ? ok(result)
        : err(ipcError("HANDLER_FAILED", `백그라운드로 옮기지 못했습니다. ${result.error}`));
    },
    // 컨텍스트 구성 (/context, 호출 없이 CLI가 계산). 세션이 없거나 실패하면 null
    contextUsage: async (): Promise<ContextBreakdown | null> => {
      const raw = await state.session?.query.getContextUsage?.().catch(() => null);
      return raw ? toContextBreakdown(raw) : null;
    },
    // 끝난 작업의 출력 (파일 끝 1MB)
    jobOutput: async (taskId: string): Promise<IpcResult<{ readonly text: string }>> => {
      const path = outputs.get(taskId);
      const text = path && deps.readTail ? await deps.readTail(path, JOB_OUTPUT_MAX_BYTES).catch(() => null) : null;
      return text !== null
        ? ok({ text })
        : err(ipcError("FILE_NOT_FOUND", "작업 출력이 아직 없거나 파일을 읽을 수 없습니다."));
    },
    // 세션의 슬래시 명령·스킬 (M3-05, 세션 전에는 빈 목록)
    commands: async (): Promise<readonly SdkSlashCommand[]> =>
      (await state.session?.query.supportedCommands?.().catch(() => [])) ?? [],
    activeSessionId: (): string | null => state.session?.sessionId ?? null,
  };
};

export type ClaudeService = ReturnType<typeof createClaudeService>;
