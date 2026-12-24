import { alwaysScopeOf, sessionRulesOf } from "#shared/domain/permission-rules.mts";
import { isProtectedBranch } from "#shared/domain/branch.mts";
import type { SessionRule } from "#shared/domain/agent.mts";
import type {
  AgentEvent,
  ApprovalDecision,
  ChatConfig,
  PermissionMode,
  UserMessageInput,
} from "#shared/domain/agent.mts";
import type { RequestId, SessionId } from "#shared/domain/brand.mts";
import type { QuestionAnswer } from "#shared/domain/question.mts";
import type { ContextBreakdown } from "#shared/domain/usage.mts";
import { type SdkModelInfo, findModelOption, toModelOptions, type ModelOption } from "#shared/domain/models.mts";
import type { SdkSlashCommand } from "#shared/domain/skill.mts";
import { JOB_OUTPUT_MAX_BYTES } from "#shared/domain/jobs.mts";
import { type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { backgroundOutputOf } from "#shared/domain/jobs.mts";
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
  readonly setModel?: (model?: string) => Promise<void>;
  readonly setPermissionMode?: (mode: PermissionMode) => Promise<void>;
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
  options: ReturnType<typeof toSdkOptions> & { canUseTool: CanUseTool; persistSession?: boolean };
}) => QueryLike;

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
  // 현재 브랜치 (보호 브랜치 경고, GT-14). 없으면 경고하지 않음
  readonly currentBranch?: (cwd: string) => Promise<string | null>;
  // 첨부 업로드 폴더 등 읽기를 허용할 추가 폴더 (UP-03)
  readonly additionalDirectories?: readonly string[];
  // 백그라운드 작업 출력 파일 읽기 (끝 maxBytes만, M3-06)
  readonly readTail?: (path: string, maxBytes: number) => Promise<string>;
  // Write 승인에서 덮어쓰기인지 판단
  readonly fileExists?: (path: string) => Promise<boolean>;
};

export type { CanUseTool };

// 대화 화면도 같은 판정을 써서 공용 도메인으로 옮김
export { backgroundOutputOf };

type Session = {
  readonly sessionId: string;
  readonly query: QueryLike;
  readonly queue: InputQueue;
  // 소비 루프 종료 (세션 객체는 하나만 두고 어댑터 상태를 그 안에서 갱신)
  finished: Promise<void>;
  // 소비 루프가 끝남 (승인 대기 중 중단·오류 뒤 SDK 반복자가 던지면 이 query는 더 메시지를 받지 않음, M0-S5)
  ended: boolean;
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
    turnBase: 0,
  };
  const stopTimeoutMs = deps.stopTimeoutMs ?? 2_000;

  // 메시지 소비: 어댑터로 변환해 내보냄. 중단·미로그인 뒤 반복자가 던지는 예외는 턴 결과로 이미 알렸으므로 삼킴 (M0-S5·S13)
  const consume = async (session: Session): Promise<void> => {
    const sawResultAfterError = { value: false };
    try {
      await forEachAsync(session.query[Symbol.asyncIterator](), (message) => {
        const result = adapt(session.adapter, message, deps.now());
        const raw = message as { readonly type?: unknown; readonly uuid?: unknown };
        session.adapter = result.state;
        result.ignored && deps.log?.(`무시한 SDK 메시지: ${result.ignored}`);
        result.events.forEach((event) => {
          event.type === "turn.end" && event.ending !== "completed" && (sawResultAfterError.value = true);
          event.type === "task.done" && event.outputFile && outputs.set(event.taskId, event.outputFile);
          // CLI의 실제 권한 모드: 대화를 다시 시작해도 그 모드로
          event.type === "permissions.mode" &&
            rewind.config &&
            (rewind.config = { ...rewind.config, permissionMode: event.mode });
          // 실행 중인 백그라운드 명령의 출력 파일: SDK는 끝날 때만 알려 주므로 Bash 결과 문장에서 미리 알아냄
          // ("Command running in background with ID: X. Output is being written to: /path") — 개발 서버 주소·로그용
          const running = event.type === "tool.result" ? backgroundOutputOf(event.result.text) : null;
          running && !outputs.has(running.taskId) && outputs.set(running.taskId, running.path);
          // 사용자 턴은 보낸 메시지 id를 달아 되감기 지점으로 (직전 대화 항목 uuid 기록)
          const messageId = event.type === "turn.start" && event.origin === "user" ? rewind.sent.shift() : undefined;
          messageId && rewind.forkPoints.set(messageId, rewind.lastUuid);
          messageId && unstarted.delete(messageId);
          deps.emit(messageId && event.type === "turn.start" ? { ...event, userMessageId: messageId } : event);
        });
        // 대화 체인 항목 (assistant·tool_result 사용자 메시지)
        (raw.type === "assistant" || raw.type === "user") &&
          typeof raw.uuid === "string" &&
          (rewind.lastUuid = raw.uuid);
      });
    } catch (error) {
      !sawResultAfterError.value &&
        deps.emit({
          type: "error",
          // 다음 보내기에서 같은 대화로 다시 시작하므로(끝난 query 되살리기) 다음 행동은 "다시 보내기"
          error: ipcError(
            "HANDLER_FAILED",
            `Claude 대화가 멈췄습니다: ${error instanceof Error ? error.message : String(error)}. 메시지를 다시 보내면 이어서 시작합니다.`,
          ),
        });
    }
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

  /**
   * 대화 시작 (새 대화 또는 resume). 신뢰하지 않은 폴더는 거부 (M1-10, R5)
   * @returns 새 세션 id와 이전 세션에서 전달되지 못한 입력
   */
  const start = async (
    config: ChatConfig,
    resumeSessionId?: string,
    protectedBranches: readonly string[] = [],
    // 대화 되감기: 이 항목까지만 이어감 (M0-S6)
    resumeAt?: string,
    // 출력 스타일 (없으면 Claude Code 설정을 따름)
    outputStyle?: string,
  ): Promise<IpcResult<{ readonly sessionId: SessionId; readonly undelivered: readonly UserMessageInput[] }>> => {
    const trusted = deps.isTrusted(config.cwd);
    // 되감기로 다시 시작해도 턴 id가 이어지게
    const turnBase = state.session?.adapter.turn ?? rewind.turnBase;
    const undelivered = trusted ? await stopSession() : [];
    rewind.turnBase = turnBase;
    rewind.config = config;
    rewind.protectedBranches = protectedBranches;
    rewind.outputStyle = outputStyle;
    rewind.sent = [];
    unstarted.clear();
    // 새 query는 세션 규칙 없이 시작
    sessionRules.list.length > 0 && setSessionRules([]);
    rewind.lastUuid = resumeAt ?? null;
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
    const cliPath = trusted ? await deps.cliPath() : null;
    const options = toSdkOptions(config, {
      cliPath,
      env: deps.env,
      adaptiveThinking: adaptiveFor(config.model),
      ...(outputStyle ? { outputStyle } : {}),
      ...(deps.additionalDirectories ? { additionalDirectories: deps.additionalDirectories } : {}),
      ...(resumeSessionId ? { resumeSessionId } : { sessionId }),
      ...(resumeSessionId && resumeAt ? { resumeSessionAt: resumeAt } : {}),
    });
    const query = trusted
      ? deps.query({ prompt: queue.iterable, options: { ...options, canUseTool: approvals.canUseTool } })
      : null;
    const session: Session | null = query
      ? {
          sessionId,
          query,
          queue,
          adapter: createAdapterState(config.cwd, turnBase),
          approvals,
          finished: Promise.resolve(),
          ended: false,
        }
      : null;
    session && (session.finished = consume(session));
    const running = session;
    state.session = running;
    // 모델 목록은 세션이 뜬 뒤 받음 (M0-S4, 호출 없음)
    void query
      ?.supportedModels?.()
      .then((models) => (state.models = toModelOptions(models)))
      .catch(() => undefined);
    void (query && loadOutputStyles(query));
    return running
      ? ok({ sessionId: sessionId as SessionId, undelivered })
      : err(
          ipcError(
            "PROJECT_NOT_TRUSTED",
            "신뢰하지 않은 프로젝트에서는 대화를 시작할 수 없습니다. 먼저 프로젝트를 신뢰하세요.",
          ),
        );
  };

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
    start,
    rewindPreview,
    rewind: rewindTo,
    send: async (input: UserMessageInput): Promise<IpcResult<{ readonly messageId: string }>> => {
      // 끝난 query에 넣으면 아무도 가져가지 않아 "대기 중"으로 영영 남음: 같은 대화를 이어서 다시 시작한 뒤 보냄
      const dead = state.session?.ended === true ? state.session : null;
      // 끝난 query가 가져갔지만 처리하지 못한 메시지(승인 대기 중 보낸 "대기 중" 메시지 등): 보낸 순서·id 그대로 먼저 다시 보냄
      const carried = dead ? [...unstarted.entries()] : [];
      const revived =
        dead && rewind.config
          ? await start(
              rewind.config,
              dead.sessionId,
              rewind.protectedBranches,
              rewind.lastUuid ?? undefined,
              rewind.outputStyle,
            )
          : null;
      revived && !revived.ok && deps.log?.(`끝난 대화를 다시 시작하지 못함: ${revived.error.message}`);
      const session = state.session;
      const enqueue = (id: string, message: UserMessageInput): void => {
        session && (session.adapter = noteUserMessage(session.adapter));
        session?.queue.push(message, id);
        session && rewind.sent.push(id);
        session && unstarted.set(id, message);
      };
      revived?.ok && carried.forEach(([id, message]) => enqueue(id, message));
      const messageId = deps.newId();
      enqueue(messageId, input);
      return session
        ? ok({ messageId })
        : err(ipcError("NO_WORKSPACE", "진행 중인 대화가 없습니다. 새 대화를 시작하세요."));
    },
    // 세션 규칙 모두 해제: 같은 대화를 마지막 항목에서 이어 다시 시작 (규칙은 CLI 메모리에만 있어 따로 지울 수 없음)
    clearSessionRules: async (): Promise<IpcResult<Record<string, never>>> => {
      const session = state.session;
      const restarted =
        session && rewind.config && sessionRules.list.length > 0
          ? await start(
              rewind.config,
              session.sessionId,
              rewind.protectedBranches,
              rewind.lastUuid ?? undefined,
              rewind.outputStyle,
            )
          : null;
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
    }) => {
      const query = state.session?.query;
      patch.model && (await query?.setModel?.(patch.model));
      patch.permissionMode && (await query?.setPermissionMode?.(patch.permissionMode));
      // 대화를 다시 시작할 때(끝난 query 되살리기·되감기) 바꾼 모델·권한 모드가 유지되게
      rewind.config &&
        (rewind.config = {
          ...rewind.config,
          ...(patch.model ? { model: patch.model } : {}),
          ...(patch.permissionMode ? { permissionMode: patch.permissionMode } : {}),
        });
      return ok({});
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
    loadModels: async (cwd: string): Promise<IpcResult<readonly ModelOption[]>> => {
      const needed = state.models.length === 0 && deps.isTrusted(cwd);
      const cliPath = needed ? await deps.cliPath() : null;
      const queue = needed ? createInputQueue() : null;
      const probe = queue
        ? deps.query({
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
          })
        : null;
      const models = await probe?.supportedModels?.().catch(() => null);
      await (probe && state.outputStyles.length === 0 ? loadOutputStyles(probe) : undefined);
      queue?.close();
      await probe?.interrupt().catch(() => undefined);
      // 세션이 먼저 목록을 받았으면 그쪽을 유지
      models && state.models.length === 0 && (state.models = toModelOptions(models));
      return ok(state.models);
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
