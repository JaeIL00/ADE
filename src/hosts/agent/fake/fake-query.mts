import { readFile, rm, writeFile } from "node:fs/promises";
import type { CanUseTool, QueryFn, QueryLike } from "../claude-service.mts";
import { initMessage, lifecycleMessage, messageStart, resultMessage, streamBlock } from "./sdk-messages.mts";
import { playScenario } from "./scenarios.mts";

type Msg = Record<string, unknown>;

// 가짜 파일 체크포인트 (되감기, M4-08): 사용자 메시지 순서와 파일별 쓰기 전 내용. 세션을 바꿔도 유지
const checkpoints = {
  turns: [] as string[],
  writes: [] as { readonly turn: string; readonly path: string; readonly before: string | null }[],
};

const rewindFiles = async (userMessageId: string, options?: { dryRun?: boolean }) => {
  const index = checkpoints.turns.indexOf(userMessageId);
  const later = new Set(checkpoints.turns.slice(Math.max(index, 0)));
  const affected = index < 0 ? [] : checkpoints.writes.filter((write) => later.has(write.turn));
  const files = [...new Set(affected.map((write) => write.path))];
  // 되돌리기: 같은 파일은 가장 먼저 기록한 쓰기 전 내용으로
  const restore = async (): Promise<void> => {
    await Promise.all(
      files.map(async (path) => {
        const first = affected.find((write) => write.path === path);
        return first?.before === null ? rm(path, { force: true }) : writeFile(path, first?.before ?? "");
      }),
    );
    checkpoints.writes = checkpoints.writes.filter((write) => !later.has(write.turn));
  };
  return index < 0
    ? { canRewind: false, error: "이 메시지의 체크포인트가 없습니다." }
    : options?.dryRun
      ? { canRewind: true, filesChanged: files, insertions: 0, deletions: affected.length * 3 }
      : (await restore(), { canRewind: true });
};

// 사용자 메시지 본문 텍스트
const textOf = (message: unknown): string => {
  const content = (message as { message?: { content?: unknown } }).message?.content;
  return typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content
          .map((part) =>
            (part as { type?: string; text?: string }).type === "text" ? ((part as { text?: string }).text ?? "") : "",
          )
          .join("")
      : "";
};

/**
 * E2E용 가짜 SDK query (ADE_FAKE_AGENT=1, e2e 빌드에서만 포함): 실제 ClaudeService·어댑터·승인 브리지를 그대로 거침
 */
export const fakeQuery: QueryFn = ({ prompt, options }) => {
  const queue: Msg[] = [];
  const waiters: { resolve: (result: IteratorResult<unknown>) => void; reject: (error: unknown) => void }[] = [];
  // approving: 대기 중인 승인 수, failure: 실제 SDK처럼 승인 대기 중 중단되면 반복자가 던짐 (M0-S5)
  const state = {
    ended: false,
    abort: new AbortController(),
    aborted: false,
    approving: 0,
    dieAfterTurn: false,
    failure: null as Error | null,
    // 지금 권한 모드: setPermissionMode·계획 승인으로 바뀜 (실제 CLI처럼 init·status에 실음)
    mode: String(("permissionMode" in options ? options.permissionMode : undefined) ?? "default"),
  };
  // E2E MCP 서버 (ADE_FAKE_MCP): reconnectError가 있으면 다시 연결이 그 원인으로 실패
  const mcp = {
    servers: JSON.parse(process.env["ADE_FAKE_MCP"] ?? "[]") as readonly {
      readonly name: string;
      readonly status: string;
      readonly error?: string;
      readonly reconnectError?: string;
    }[],
  };
  // 백그라운드로 옮기기를 기다리는 도구 호출 (toolUseId → 깨우기)
  const foreground = new Map<string, () => void>();
  const push = (message: Msg): void => {
    const waiter = waiters.shift();
    waiter ? waiter.resolve({ value: message, done: false }) : queue.push(message);
  };
  const end = (): void => {
    state.ended = true;
    waiters.splice(0).forEach((waiter) => waiter.resolve({ value: undefined, done: true }));
  };
  const canUseTool: CanUseTool = options.canUseTool;
  const sessionId =
    ("sessionId" in options ? options.sessionId : undefined) ??
    ("resume" in options ? options.resume : undefined) ??
    "fake-session";

  const runTurn = async (message: unknown): Promise<void> => {
    state.abort = new AbortController();
    state.aborted = false;
    const turnId = String((message as { uuid?: unknown }).uuid ?? "");
    checkpoints.turns.push(turnId);
    // "느리게 시작": 실제 첫 시작(CLI 기동·MCP 연결)처럼 init을 늦춤 (세션 준비 중 화면 확인용)
    JSON.stringify(message).includes("느리게 시작") && (await new Promise((resolve) => setTimeout(resolve, 2500)));
    push(lifecycleMessage(turnId, "queued"));
    // "자동 턴 먼저": 보낸 직후 백그라운드 작업 완료 턴이 먼저 열림 (실제 CLI, 메시지 id 없음)
    const autoFirst = JSON.stringify(message).includes("자동 턴 먼저");
    autoFirst &&
      [
        initMessage(String(sessionId), options.cwd, options.model, state.mode),
        messageStart(`auto-${turnId}`),
        ...streamBlock(`auto-${turnId}`, 0, "text", ["백그라운드 작업이 끝났습니다."]),
        { ...resultMessage("백그라운드 작업이 끝났습니다."), origin: { kind: "task-notification" } },
      ].forEach(push);
    push(lifecycleMessage(turnId, "started"));
    push({
      ...initMessage(String(sessionId), options.cwd, options.model, state.mode),
      user_message_uuids: [turnId],
    });
    const finished = new Promise<void>((resolve) => state.abort.signal.addEventListener("abort", () => resolve()));
    await Promise.race([
      playScenario(
        {
          cwd: options.cwd,
          sessionId: String(sessionId),
          setMode: (mode) => {
            state.mode = mode;
            push({
              type: "system",
              subtype: "status",
              status: null,
              permissionMode: mode,
              session_id: String(sessionId),
            });
          },
          emit: (item) => push(item["type"] === "result" ? { ...item, user_message_uuids: [turnId] } : item),
          approve: (toolName, input, toolUseId, hints) => {
            state.approving += 1;
            // 실제 SDK처럼 "항상 허용" 제안 (Bash는 명령 앞부분 범위의 세션 규칙)
            const command = typeof input["command"] === "string" ? input["command"] : null;
            const suggestions =
              toolName === "Bash" && command
                ? [
                    {
                      type: "addRules",
                      rules: [{ toolName: "Bash", ruleContent: `${command.split(" ").slice(0, 2).join(" ")}:*` }],
                      behavior: "allow",
                      destination: "session",
                    },
                  ]
                : toolName === "Edit" || toolName === "Write" || toolName === "ExitPlanMode"
                  ? [{ type: "setMode", mode: "acceptEdits", destination: "session" }]
                  : [];
            return canUseTool(toolName, input, {
              signal: state.abort.signal,
              toolUseID: toolUseId,
              title: `Claude가 ${toolName} 도구를 쓰려고 합니다`,
              suggestions,
              ...hints,
            })
              .then((result) => {
                // 실제 CLI처럼 받아들인 모드 전환 제안을 적용 (다음 턴 init에 실림)
                const updates = "updatedPermissions" in result ? (result.updatedPermissions ?? []) : [];
                const mode = (updates as { type?: unknown; mode?: unknown }[]).find(
                  (update) => update.type === "setMode" && typeof update.mode === "string",
                )?.mode;
                typeof mode === "string" && (state.mode = mode);
                return result;
              })
              .finally(() => {
                state.approving -= 1;
              });
          },
          sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
          aborted: () => state.aborted,
          untilAborted: () => finished,
          untilBackgrounded: (toolUseId) =>
            new Promise<void>((resolve) => {
              foreground.set(toolUseId, resolve);
            }),
          checkpoint: async (path) => {
            const before = await readFile(path, "utf8").catch(() => null);
            checkpoints.writes.push({ turn: turnId, path, before });
          },
        },
        textOf(message),
      ),
      finished,
    ]);
    state.aborted && push(resultMessage(null, "interrupted"));
    push(lifecycleMessage(turnId, "completed"));
    // 승인 대기 중 중단: 결과 뒤 반복자가 던지고 이 query는 더 메시지를 받지 않음 (실제 SDK, M0-S5)
    state.dieAfterTurn && (state.failure = new Error("Claude Code returned an error result"));
    state.failure && waiters.splice(0).forEach((waiter) => waiter.reject(state.failure));
  };

  // 사용자 메시지를 하나씩 턴으로 처리
  void (async () => {
    const iterator = prompt[Symbol.asyncIterator]();
    const next = async (): Promise<void> => {
      const { value, done } = await iterator.next();
      return done ? end() : (await runTurn(value), state.failure ? undefined : next());
    };
    await next();
  })();

  const query: QueryLike = {
    [Symbol.asyncIterator]: () => ({
      next: () =>
        new Promise<IteratorResult<unknown>>((resolve, reject) => {
          const item = queue.shift();
          item
            ? resolve({ value: item, done: false })
            : state.failure
              ? reject(state.failure)
              : state.ended
                ? resolve({ value: undefined, done: true })
                : waiters.push({ resolve, reject });
        }),
    }),
    rewindFiles,
    // 백그라운드로: 기다리는 도구 호출이 있으면 깨움 (없으면 false, 실제 SDK와 같음)
    backgroundTasks: async (toolUseId?: string) => {
      const wake = toolUseId ? foreground.get(toolUseId) : undefined;
      toolUseId && foreground.delete(toolUseId);
      wake?.();
      return wake !== undefined;
    },
    // 컨텍스트 구성 (/context): 고정 값
    getContextUsage: async () => ({
      model: "claude-opus-5-5",
      totalTokens: 52_400,
      maxTokens: 200_000,
      percentage: 26.2,
      categories: [
        { name: "Messages", tokens: 30_000, kind: "used", color: "" },
        { name: "System tools", tokens: 12_400, kind: "used", color: "" },
        { name: "Memory files", tokens: 10_000, kind: "used", color: "" },
        { name: "MCP tools (deferred)", tokens: 40_000, kind: "deferred", color: "" },
        { name: "Autocompact buffer", tokens: 33_000, kind: "buffer", color: "" },
        { name: "Free space", tokens: 114_600, kind: "free", color: "" },
      ],
    }),
    // 작업 중지: 실제 SDK처럼 status stopped 알림
    stopTask: async (taskId: string) => {
      push({
        type: "system",
        subtype: "task_notification",
        session_id: "fake",
        task_id: taskId,
        status: "stopped",
        output_file: null,
        summary: null,
      });
    },
    setPermissionMode: async (mode: string) => {
      state.mode = mode;
    },
    // MCP 다시 연결: 실제 SDK처럼 실패하면 throw, 상태는 mcpServerStatus로
    reconnectMcpServer: async (name: string) => {
      const failure = mcp.servers.find((server) => server.name === name)?.reconnectError;
      mcp.servers = mcp.servers.map((server) =>
        server.name !== name
          ? server
          : failure
            ? { ...server, status: "failed", error: failure }
            : { name: server.name, status: "connected" },
      );
      return failure ? Promise.reject(new Error(failure)) : undefined;
    },
    mcpServerStatus: async () =>
      mcp.servers.map(({ name, status, error }) => ({ name, status, ...(error ? { error } : {}) })),
    interrupt: async () => {
      state.dieAfterTurn = state.approving > 0;
      state.aborted = true;
      state.abort.abort();
    },
    initializationResult: async () => ({ available_output_styles: ["default", "Explanatory", "Learning"] }),
    supportedModels: async () => [
      {
        value: "opus",
        resolvedModel: "claude-opus-5-5",
        displayName: "Opus",
        description: "가짜 Opus",
        supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
        supportsAdaptiveThinking: true,
      },
      {
        value: "sonnet",
        resolvedModel: "claude-sonnet-5",
        displayName: "Sonnet",
        description: "가짜 Sonnet",
        supportedEffortLevels: ["low", "medium", "high"],
        supportsAdaptiveThinking: true,
      },
      {
        value: "haiku",
        resolvedModel: "claude-haiku-4-5-20251001",
        displayName: "Haiku",
        description: "가짜 Haiku",
      },
    ],
  };
  return query;
};

/**
 * 커밋 메시지 생성용 가짜 일회성 query (E2E): staged 파일 수를 담은 고정 제목
 */
export const fakeOneShot = ({
  prompt,
}: {
  prompt: string;
  options: Record<string, unknown>;
}): AsyncIterable<unknown> => {
  const files = (prompt.match(/^diff --git /gm) ?? []).length;
  // 작업 공간 이름 생성 (설계 6.1): 고정 slug
  const output = prompt.startsWith("작업 공간 브랜치 이름")
    ? { slug: "fake-workspace" }
    : prompt.startsWith("리뷰 스킬 제안")
      ? { suggested: [] }
      : // 작업 계획 단계 초안 (목업 24-03)
        prompt.startsWith("작업 계획 초안")
        ? { steps: ["절차 조사", "구현", "테스트"], decisions: ["커밋 금지"] }
        : { title: `[feat] 가짜 커밋 메시지 (파일 ${files}개)`, body: "가짜 본문" };
  const json = JSON.stringify(output);
  // 실제 SDK처럼 구조화 출력을 JSON 조각으로 먼저 흘림
  const delta = (partial_json: string): unknown => ({
    type: "stream_event",
    event: { type: "content_block_delta", delta: { type: "input_json_delta", partial_json } },
  });
  const messages: unknown[] = [
    delta(json.slice(0, 20)),
    delta(json.slice(20)),
    { type: "result", is_error: false, structured_output: output },
  ];
  return {
    [Symbol.asyncIterator]: () => ({
      next: async () => {
        const value = messages.shift();
        return value === undefined ? { value: undefined, done: true } : { value, done: false };
      },
    }),
  };
};
