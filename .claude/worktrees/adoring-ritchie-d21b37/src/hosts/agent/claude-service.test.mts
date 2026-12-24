import { describe, expect, it, vi } from "vitest";
import type { AgentEvent, ChatConfig } from "#shared/domain/agent.mts";
import type { RequestId } from "#shared/domain/brand.mts";
import {
  type CanUseTool,
  type QueryFn,
  type QueryLike,
  createClaudeService,
  backgroundOutputOf,
} from "./claude-service.mts";

// 가짜 SDK query: 테스트가 메시지를 밀어 넣고, 사용자 입력·옵션을 기록
const fakeQuery = () => {
  const messages: unknown[] = [];
  const waiters: ((result: IteratorResult<unknown>) => void)[] = [];
  const state: {
    ended: boolean;
    error: unknown;
    canUseTool: CanUseTool | null;
    options: Record<string, unknown> | null;
  } = {
    ended: false,
    error: null,
    canUseTool: null,
    options: null,
  };
  const prompts: unknown[] = [];
  // 기다리는 소비자가 있을 때만 메시지를 꺼냄
  const deliver = (): void => {
    const hasWaiter = waiters.length > 0;
    const next = hasWaiter && messages.length > 0 ? messages.shift() : undefined;
    const waiter = hasWaiter && (next !== undefined || state.ended) ? waiters.shift() : undefined;
    waiter && (next !== undefined ? waiter({ value: next, done: false }) : waiter({ value: undefined, done: true }));
  };
  const rejecters: ((error: unknown) => void)[] = [];
  const interrupt = vi.fn(async () => {
    state.ended = true;
    deliver();
  });
  const query: QueryLike = {
    [Symbol.asyncIterator]: () => ({
      next: () =>
        new Promise<IteratorResult<unknown>>((resolve, reject) => {
          waiters.push(resolve);
          rejecters.push(reject);
          state.error ? reject(state.error) : deliver();
        }),
    }),
    interrupt,
    supportedModels: async () => [{ value: "haiku", displayName: "Haiku", description: "" }],
    initializationResult: async () => ({ available_output_styles: ["default", "Explanatory", "my-style"] }),
    stopTask: vi.fn(async () => undefined),
    backgroundTasks: vi.fn(async (toolUseId?: string) => toolUseId === "toolu_bash"),
    getContextUsage: async () => ({
      model: "opus",
      totalTokens: 50_000,
      maxTokens: 200_000,
      percentage: 25,
      categories: [
        { name: "Messages", tokens: 30_000, kind: "used", color: "x" },
        { name: "MCP tools", tokens: 9_000, kind: "deferred", color: "x" },
        { name: "Free space", tokens: 150_000, kind: "free", color: "x" },
      ],
    }),
    // MCP: "broken"은 다시 연결이 실패, 나머지는 연결됨
    reconnectMcpServer: vi.fn(async (name: string) =>
      name === "broken" ? Promise.reject(new Error("OAuth 토큰이 만료되었습니다")) : undefined,
    ),
    mcpServerStatus: async () => [
      { name: "linear", status: "connected" },
      { name: "broken", status: "failed", error: "OAuth 토큰이 만료되었습니다" },
    ],
    rewindFiles: vi.fn(async (_id: string, options?: { dryRun?: boolean }) =>
      options?.dryRun
        ? { canRewind: true, filesChanged: ["/proj/a.ts"], insertions: 1, deletions: 2 }
        : { canRewind: true },
    ),
  };
  const fn: QueryFn = ({ prompt, options }) => {
    state.canUseTool = options.canUseTool;
    state.options = options as unknown as Record<string, unknown>;
    void (async () => {
      const iterator = prompt[Symbol.asyncIterator]();
      const pull = async (): Promise<void> => {
        const { value, done } = await iterator.next();
        return done ? undefined : (prompts.push(value), pull());
      };
      await pull();
    })();
    return query;
  };
  return {
    fn,
    interrupt,
    prompts,
    state,
    push: (message: unknown) => {
      messages.push(message);
      deliver();
    },
    end: () => {
      state.ended = true;
      deliver();
    },
    fail: (error: unknown) => {
      state.error = error;
      rejecters.splice(0).forEach((reject) => reject(error));
    },
  };
};

const config: ChatConfig = { cwd: "/proj", model: "opus", effort: "high", thinking: true, permissionMode: "default" };
const flush = () => new Promise((r) => setTimeout(r, 0));

const setup = (trusted = true) => {
  const events: AgentEvent[] = [];
  const queries: ReturnType<typeof fakeQuery>[] = [];
  const ids = { n: 0 };
  const service = createClaudeService({
    query: (params) => {
      const fake = fakeQuery();
      queries.push(fake);
      return fake.fn(params);
    },
    emit: (event) => void events.push(event),
    isTrusted: () => trusted,
    cliPath: async () => "/bin/claude",
    env: { PATH: "/bin", ANTHROPIC_API_KEY: "sk-x" },
    now: () => 1000,
    newId: () => `id-${++ids.n}`,
    stopTimeoutMs: 50,
    additionalDirectories: ["/data/uploads"],
    readTail: async (path: string) => `tail of ${path}`,
  });
  return { service, events, queries };
};

describe("createClaudeService", () => {
  it("신뢰하지 않은 폴더는 PROJECT_NOT_TRUSTED, query를 만들지 않음", async () => {
    const { service, queries } = setup(false);
    expect(await service.start(config)).toMatchObject({ ok: false, error: { code: "PROJECT_NOT_TRUSTED" } });
    expect(queries).toHaveLength(0);
  });

  it("시작 옵션: 앱이 만든 세션 id, API 키 제거, 사용자 CLI 경로, 첨부 업로드 폴더", async () => {
    const { service, queries } = setup();
    const started = await service.start(config);
    expect(started).toMatchObject({ ok: true, value: { sessionId: "id-1" } });
    expect(queries[0]?.state.options).toMatchObject({
      sessionId: "id-1",
      pathToClaudeCodeExecutable: "/bin/claude",
      env: { PATH: "/bin" },
      additionalDirectories: ["/data/uploads"],
    });
  });

  it("보낸 메시지는 uuid와 함께 SDK로, SDK 메시지는 도메인 이벤트로", async () => {
    const { service, events, queries } = setup();
    await service.start(config);
    expect(await service.send({ text: "hi" })).toMatchObject({ ok: true, value: { messageId: "id-2" } });
    await flush();
    expect(queries[0]?.prompts).toMatchObject([{ uuid: "id-2", message: { content: [{ type: "text", text: "hi" }] } }]);
    queries[0]?.push({ type: "system", subtype: "init", session_id: "id-1", model: "opus", cwd: "/proj" });
    queries[0]?.push({
      type: "result",
      subtype: "success",
      is_error: false,
      result: "hello",
      terminal_reason: "completed",
    });
    await flush();
    expect(events.map((event) => event.type)).toEqual(["session.init", "turn.start", "turn.end"]);
    expect(events[1]).toMatchObject({ origin: "user" });
  });

  it("승인: request 이벤트(위험도 포함) → 허용 응답이 SDK로", async () => {
    const { service, events, queries } = setup();
    await service.start(config);
    const decision = queries[0]?.state.canUseTool?.(
      "Bash",
      { command: "rm -rf dist" },
      { signal: new AbortController().signal, title: "Run rm", toolUseID: "tu1" },
    );
    await flush();
    const request = events.find((event) => event.type === "approval.request");
    expect(request).toMatchObject({ risk: "R3", title: "Run rm", toolUseId: "tu1", tool: { kind: "bash" } });
    service.respondApproval((request as { requestId: RequestId }).requestId, { behavior: "allow" });
    expect(await decision).toEqual({ behavior: "allow" });
  });

  it("승인 거부 사유 전달, 끝난 요청에 다시 응답하면 오류", async () => {
    const { service, events, queries } = setup();
    await service.start(config);
    const decision = queries[0]?.state.canUseTool?.(
      "Edit",
      { file_path: "/proj/a" },
      { signal: new AbortController().signal },
    );
    await flush();
    const { requestId } = events.find((event) => event.type === "approval.request") as { requestId: RequestId };
    service.respondApproval(requestId, { behavior: "deny", message: "금요일까지 동결" });
    expect(await decision).toEqual({ behavior: "deny", message: "금요일까지 동결" });
    expect(service.respondApproval(requestId, { behavior: "allow" })).toMatchObject({ ok: false });
  });

  it("중단(abort)되면 승인 카드 취소 + 거부로 응답 (M0-S5)", async () => {
    const { service, events, queries } = setup();
    await service.start(config);
    const controller = new AbortController();
    const decision = queries[0]?.state.canUseTool?.("Edit", {}, { signal: controller.signal });
    await flush();
    controller.abort();
    expect(await decision).toMatchObject({ behavior: "deny", interrupt: true });
    expect(events.some((event) => event.type === "approval.cancelled")).toBe(true);
  });

  it("새 대화로 전환: 이전 세션 interrupt, 대기 승인 취소, 미전송 입력 회수 (RF5)", async () => {
    const { service, events, queries } = setup();
    await service.start(config);
    const pending = queries[0]?.state.canUseTool?.("Edit", {}, { signal: new AbortController().signal });
    await flush();
    // 프롬프트를 가져가기 전에 쌓인 입력
    const second = await service.start({ ...config, model: "sonnet" });
    expect(queries[0]?.interrupt).toHaveBeenCalled();
    expect(await pending).toMatchObject({ behavior: "deny" });
    expect(events.filter((event) => event.type === "approval.cancelled")).toHaveLength(1);
    expect(second).toMatchObject({ ok: true, value: { sessionId: "id-3" } });
    expect(queries).toHaveLength(2);
  });

  it("중단 뒤 반복자가 던지는 예외는 오류로 알리지 않음 (결과로 이미 알림)", async () => {
    const { service, events, queries } = setup();
    await service.start(config);
    queries[0]?.push({ type: "system", subtype: "init", session_id: "id-1" });
    queries[0]?.push({
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
      terminal_reason: "aborted_tools",
    });
    await flush();
    queries[0]?.fail(new Error("Claude Code returned an error result"));
    await flush();
    expect(events.map((event) => event.type)).toEqual(["session.init", "turn.start", "turn.end"]);
  });

  it("결과 없이 죽으면 error 이벤트", async () => {
    const { service, events, queries } = setup();
    await service.start(config);
    queries[0]?.fail(new Error("spawn failed"));
    await flush();
    expect(events.at(-1)).toMatchObject({ type: "error", error: { code: "HANDLER_FAILED" } });
  });

  it("승인 대기 중 중단으로 query가 끝난 뒤 보내면 같은 대화를 이어서 다시 시작하고 보냄 (대기 중으로 영영 남지 않게)", async () => {
    const { service, queries } = setup();
    await service.start(config);
    await service.setConfig({ model: "haiku" });
    queries[0]?.push({ type: "system", subtype: "init", session_id: "id-1" });
    queries[0]?.push({
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
      terminal_reason: "aborted_tools",
    });
    await flush();
    queries[0]?.fail(new Error("Claude Code returned an error result"));
    await flush();
    expect(await service.send({ text: "이어서" })).toMatchObject({ ok: true });
    await flush();
    expect(queries).toHaveLength(2);
    // 같은 세션을 이어감, 바꾼 모델 유지
    expect(queries[1]?.state.options).toMatchObject({ resume: "id-1", model: "haiku" });
    expect(queries[1]?.prompts).toHaveLength(1);
  });

  it("끝난 query가 가져갔지만 턴을 시작하지 못한 메시지는 되살릴 때 보낸 순서·id 그대로 먼저 다시 보냄", async () => {
    const { service, queries } = setup();
    await service.start(config);
    // 첫 턴 진행 중(승인 대기)에 보낸 메시지: SDK(가짜)가 바로 가져가지만 턴은 시작되지 않음
    await service.send({ text: "첫째" });
    queries[0]?.push({ type: "system", subtype: "init", session_id: "id-1" });
    await flush();
    const queued = await service.send({ text: "둘째" });
    await flush();
    expect(queries[0]?.prompts).toHaveLength(2);
    queries[0]?.push({
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
      terminal_reason: "aborted_tools",
    });
    await flush();
    queries[0]?.fail(new Error("Claude Code returned an error result"));
    await flush();
    await service.send({ text: "셋째" });
    await flush();
    const texts = (queries[1]?.prompts ?? []).map(
      (prompt) => (prompt as { message: { content: { text?: string }[] } }).message.content.at(-1)?.text,
    );
    expect(texts).toEqual(["둘째", "셋째"]);
    expect((queries[1]?.prompts[0] as { uuid: string }).uuid).toBe(queued.ok ? queued.value.messageId : "");
  });

  it("이 대화에서 항상 허용한 규칙을 알리고, 모두 해제하면 같은 대화로 다시 시작해 규칙을 비움 (CH-17)", async () => {
    const { service, events, queries } = setup();
    await service.start(config);
    queries[0]?.push({ type: "system", subtype: "init", session_id: "id-1" });
    await flush();
    const suggestion = {
      type: "addRules",
      rules: [{ toolName: "Bash", ruleContent: "npm test:*" }],
      behavior: "allow",
      destination: "session",
    };
    void queries[0]?.state.canUseTool?.(
      "Bash",
      { command: "npm test" },
      { signal: new AbortController().signal, suggestions: [suggestion] },
    );
    await flush();
    const request = events.find((event) => event.type === "approval.request") as { requestId: RequestId };
    service.respondApproval(request.requestId, { behavior: "allow", scope: "session" });
    const rulesEvents = () => events.filter((event) => event.type === "permissions.sessionRules");
    expect(rulesEvents().at(-1)).toEqual({
      type: "permissions.sessionRules",
      rules: [{ toolName: "Bash", ruleContent: "npm test:*" }],
    });
    expect(await service.clearSessionRules()).toMatchObject({ ok: true });
    expect(queries).toHaveLength(2);
    expect(queries[1]?.state.options).toMatchObject({ resume: "id-1" });
    expect(rulesEvents().at(-1)).toEqual({ type: "permissions.sessionRules", rules: [] });
  });

  it("MCP 다시 연결 (목업 14-13): 성공·실패 모두 바뀐 상태(원인 포함)를 알리고, 실패면 무엇이 왜 안 됐는지", async () => {
    const { service, events } = setup();
    expect(await service.reconnectMcp("linear")).toMatchObject({ ok: false, error: { code: "NO_WORKSPACE" } });
    await service.start(config);
    expect(await service.reconnectMcp("linear")).toEqual({ ok: true, value: {} });
    const mcpEvents = () => events.filter((event) => event.type === "session.mcp");
    expect(mcpEvents().at(-1)).toEqual({
      type: "session.mcp",
      mcp: [
        { name: "linear", status: "connected" },
        { name: "broken", status: "failed", error: "OAuth 토큰이 만료되었습니다" },
      ],
    });
    expect(await service.reconnectMcp("broken")).toEqual({
      ok: false,
      error: { code: "HANDLER_FAILED", message: "broken 서버에 다시 연결하지 못했습니다. OAuth 토큰이 만료되었습니다" },
    });
    expect(mcpEvents()).toHaveLength(2);
  });

  it("'항상 허용'에 모드 전환 제안이 있으면 바뀐 모드를 알림 (설정 바를 실제 모드와 같게)", async () => {
    const { service, events, queries } = setup();
    await service.start(config);
    void queries[0]?.state.canUseTool?.(
      "Edit",
      { file_path: "/proj/a.ts", old_string: "a", new_string: "b" },
      {
        signal: new AbortController().signal,
        suggestions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }],
      },
    );
    await flush();
    const request = events.find((event) => event.type === "approval.request") as {
      requestId: RequestId;
      always: unknown;
    };
    expect(request.always).toEqual([{ kind: "mode", mode: "acceptEdits" }]);
    service.respondApproval(request.requestId, { behavior: "allow", scope: "session" });
    expect(events.at(-1)).toEqual({ type: "permissions.mode", mode: "acceptEdits" });
  });

  it("세션 전 모델 목록: 사용자 설정 없이 확인 쿼리를 만들고 메시지는 보내지 않은 채 닫음 (UX 3)", async () => {
    const { service, queries } = setup();
    const result = await service.loadModels("/proj");
    expect(result).toMatchObject({ ok: true, value: [{ value: "haiku" }] });
    expect(queries).toHaveLength(1);
    expect(queries[0]?.state.options).toMatchObject({ cwd: "/proj", settingSources: [], persistSession: false });
    expect(queries[0]?.prompts).toEqual([]);
    expect(queries[0]?.interrupt).toHaveBeenCalled();
    // 이미 받았으면 다시 만들지 않음
    await service.loadModels("/proj");
    expect(queries).toHaveLength(1);
  });

  it("출력 스타일: 확인 쿼리·세션에서 목록을 받고, 지정하면 플래그 설정으로 전달 (되감기에도 유지)", async () => {
    const { service, queries } = setup();
    expect(service.outputStyles()).toEqual([]);
    await service.loadModels("/proj");
    expect(service.outputStyles()).toEqual(["default", "Explanatory", "my-style"]);
    await service.start(config, undefined, [], undefined, "Explanatory");
    expect(queries[1]?.state.options).toMatchObject({ settings: { outputStyle: "Explanatory" } });
    await service.start(config);
    expect(queries[2]?.state.options && "settings" in queries[2].state.options).toBe(false);
  });

  it("CLI가 바뀌면(resetModels) 목록을 비우고 models.changed, 다음 요청에서 다시 받음", async () => {
    const { service, queries, events } = setup();
    await service.loadModels("/proj");
    service.resetModels();
    expect(service.models()).toEqual([]);
    expect(events.at(-1)).toEqual({ type: "models.changed" });
    await service.loadModels("/proj");
    expect(queries).toHaveLength(2);
  });

  it("받은 목록이 없을 때 resetModels는 알리지 않음 (시작 시 cli-config로 확인 쿼리가 두 번 뜨지 않게)", () => {
    const { service, events } = setup();
    service.resetModels();
    expect(events).toEqual([]);
  });

  it("신뢰하지 않은 폴더는 확인 쿼리를 만들지 않음", async () => {
    const { service, queries } = setup(false);
    expect(await service.loadModels("/proj")).toEqual({ ok: true, value: [] });
    expect(queries).toHaveLength(0);
  });

  it("세션 없이 보내면 NO_WORKSPACE, 모델 목록은 세션 시작 후 받음", async () => {
    const { service } = setup();
    expect(await service.send({ text: "x" })).toMatchObject({ ok: false, error: { code: "NO_WORKSPACE" } });
    await service.start(config);
    await flush();
    expect(service.models().map((model) => model.value)).toEqual(["haiku"]);
  });
});

describe("백그라운드 작업 (M3-06)", () => {
  it("중지는 SDK stopTask, 출력은 완료 알림이 알려준 파일만 작업 id로 읽음", async () => {
    const { service, queries } = setup();
    await service.start(config);
    expect(await service.stopTask("b1")).toEqual({ ok: true, value: {} });
    expect(queries[0]?.fn).toBeDefined();
    expect((await service.jobOutput("b1")).ok).toBe(false);
    queries[0]?.push({
      type: "system",
      subtype: "task_notification",
      task_id: "b1",
      status: "completed",
      output_file: "/tmp/b1.out",
      summary: "done",
    });
    await flush();
    expect(await service.jobOutput("b1")).toEqual({ ok: true, value: { text: "tail of /tmp/b1.out" } });
  });

  it("세션이 없으면 중지 실패", async () => {
    const { service } = setup();
    expect((await service.stopTask("b1")).ok).toBe(false);
    expect((await service.backgroundTask("toolu_bash")).ok).toBe(false);
    expect(await service.contextUsage()).toBeNull();
  });

  it("도구 호출을 백그라운드로: 옮길 작업이 없으면 moved false (M0-S15)", async () => {
    const { service } = setup();
    await service.start(config);
    expect(await service.backgroundTask("toolu_bash")).toEqual({ ok: true, value: { moved: true } });
    expect(await service.backgroundTask("toolu_other")).toEqual({ ok: true, value: { moved: false } });
  });
});

describe("질문·컨텍스트 (M0-S15)", () => {
  it("질문 답은 canUseTool의 updatedInput.answers로, 끝난 질문은 오류", async () => {
    const { service, events, queries } = setup();
    await service.start(config);
    const input = { questions: [{ question: "Q?", header: "H", options: [{ label: "a" }, { label: "b" }] }] };
    const decision = queries[0]?.state.canUseTool?.("AskUserQuestion", input, {
      signal: new AbortController().signal,
    });
    await flush();
    const asked = events.find((event) => event.type === "question.request");
    const requestId = (asked as Extract<AgentEvent, { type: "question.request" }>).requestId;
    expect(service.answerQuestion(requestId, { answers: { "Q?": "b" } })).toEqual({ ok: true, value: {} });
    expect(await decision).toEqual({ behavior: "allow", updatedInput: { ...input, answers: { "Q?": "b" } } });
    expect(service.answerQuestion(requestId, { skip: true }).ok).toBe(false);
  });

  it("컨텍스트 구성: kind로 분류", async () => {
    const { service } = setup();
    await service.start(config);
    expect(await service.contextUsage()).toEqual({
      model: "opus",
      totalTokens: 50_000,
      maxTokens: 200_000,
      percentage: 25,
      categories: [
        { name: "Messages", tokens: 30_000, kind: "used" },
        { name: "MCP tools", tokens: 9_000, kind: "deferred" },
        { name: "Free space", tokens: 150_000, kind: "free" },
      ],
    });
  });
});

describe("되감기 (M4-08, M0-S6)", () => {
  const init = { type: "system", subtype: "init", session_id: "id-1", model: "opus", cwd: "/proj" };
  const result = { type: "result", subtype: "success", is_error: false, result: "ok", terminal_reason: "completed" };
  const assistant = (uuid: string) => ({
    type: "assistant",
    uuid,
    parent_tool_use_id: null,
    message: { id: `m-${uuid}`, content: [{ type: "text", text: "ok" }] },
  });

  // 두 턴: 메시지 id-2(→ as1), id-3(→ as2)
  const twoTurns = async () => {
    const ctx = setup();
    await ctx.service.start(config);
    ctx.service.send({ text: "a" });
    ctx.queries[0]?.push(init);
    ctx.queries[0]?.push(assistant("as1"));
    ctx.queries[0]?.push(result);
    await flush();
    ctx.service.send({ text: "b" });
    ctx.queries[0]?.push(init);
    ctx.queries[0]?.push(assistant("as2"));
    ctx.queries[0]?.push(result);
    await flush();
    return ctx;
  };

  it("사용자 턴 시작에 보낸 메시지 id, 미리보기는 dryRun", async () => {
    const { service, events } = await twoTurns();
    expect(events.filter((event) => event.type === "turn.start")).toMatchObject([
      { userMessageId: "id-2" },
      { userMessageId: "id-3" },
    ]);
    expect(await service.rewindPreview("id-3")).toEqual({
      ok: true,
      value: { files: ["a.ts"], insertions: 1, deletions: 2 },
    });
  });

  it("둘 다: 파일 체크포인트 + 직전 턴 마지막 항목까지 resume", async () => {
    const { service, queries } = await twoTurns();
    expect(await service.rewind("id-3", "both")).toEqual({ ok: true, value: { sessionId: "id-1" } });
    expect(queries[0]?.fn).toBeDefined();
    expect(queries[1]?.state.options).toMatchObject({ resume: "id-1", resumeSessionAt: "as1" });
  });

  it("대화만 첫 메시지로: 새 대화(이어갈 항목 없음), 파일은 건드리지 않음", async () => {
    const { service, queries } = await twoTurns();
    const rewound = await service.rewind("id-2", "conversation");
    expect(rewound.ok).toBe(true);
    expect(queries[1]?.state.options).not.toHaveProperty("resume");
    expect(queries[1]?.state.options).toHaveProperty("sessionId");
  });

  it("모르는 메시지로 대화 되감기는 오류", async () => {
    const { service } = await twoTurns();
    expect((await service.rewind("nope", "conversation")).ok).toBe(false);
  });
});

describe("backgroundOutputOf", () => {
  it("Bash 백그라운드 결과 문장에서 작업 id·출력 파일 (실행 중 출력 읽기)", () => {
    expect(
      backgroundOutputOf(
        "Command running in background with ID: b0pmvjpf1. Output is being written to: /private/tmp/tasks/b0pmvjpf1.output",
      ),
    ).toEqual({ taskId: "b0pmvjpf1", path: "/private/tmp/tasks/b0pmvjpf1.output" });
    expect(backgroundOutputOf("일반 출력")).toBeNull();
  });
});
