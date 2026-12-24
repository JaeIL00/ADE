import { describe, expect, it } from "vitest";
import type { AgentEvent } from "#shared/domain/agent.mts";
import type { ReplayItem } from "#shared/domain/replay.mts";
import type { BlockId, RequestId, SessionId, ToolUseId, TurnId } from "#shared/domain/brand.mts";
import { type ChatAction, type ChatState, applyChatAction, initialChat, toolFailed } from "./chat.mts";

const t = (id: string) => id as TurnId;
const b = (id: string) => id as BlockId;
const u = (id: string) => id as ToolUseId;
const usage = { inputTokens: 1, outputTokens: 2, cacheReadTokens: 0, cacheCreationTokens: 0 };
const apply = (state: ChatState, ...actions: ChatAction[]): ChatState => actions.reduce(applyChatAction, state);

// 가짜 Agent Host "로그인 폼" 시나리오와 같은 흐름
const turn1: readonly AgentEvent[] = [
  {
    type: "session.init",
    sessionId: "s1" as SessionId,
    model: "opus",
    cwd: "/p",
    tools: [],
    slashCommands: [],
    mcp: [],
    cliVersion: "2.1",
  },
  { type: "turn.start", turnId: t("turn-1"), origin: "user" },
  { type: "thinking.delta", turnId: t("turn-1"), blockId: b("m1:0"), text: "폼 구조를 " },
  { type: "thinking.delta", turnId: t("turn-1"), blockId: b("m1:0"), text: "확인합니다." },
  { type: "text.delta", turnId: t("turn-1"), blockId: b("m1:1"), text: "로그인 폼을 만들겠습니다." },
  {
    type: "tool.start",
    turnId: t("turn-1"),
    toolUseId: u("tu-read"),
    tool: { kind: "read", path: "/p/src/greet.ts" },
    risk: "R0",
  },
  { type: "tool.result", toolUseId: u("tu-read"), result: { isError: false, text: "1\texport" } },
  {
    type: "tool.start",
    turnId: t("turn-1"),
    toolUseId: u("tu-edit"),
    tool: { kind: "edit", path: "/p/src/login.ts", oldString: "", newString: "x", replaceAll: false },
    risk: "R1",
  },
];

describe("applyChatAction", () => {
  it("보내기에 실패한 메시지만 대기에서 빠짐 (글이 같은 다른 메시지는 남음)", () => {
    const state = apply(
      initialChat,
      { type: "local.sent", id: "m1", text: "A" },
      { type: "local.sent", id: "m2", text: "A" },
      { type: "local.unsent", id: "m1" },
      { type: "local.sent", id: "m3", text: "B" },
      { type: "turn.start", turnId: t("turn-1"), origin: "user", userMessageId: "m2" },
    );
    expect(state.turns[0]?.userText).toBe("A");
    expect(state.queued.map((message) => message.id)).toEqual(["m3"]);
  });

  it("Host가 죽으면 대기 메시지를 비움 (새 Host는 받지 못함)", () => {
    const state = apply(initialChat, { type: "local.sent", text: "A" }, { type: "local.hostCrashed" });
    expect(state.queued).toEqual([]);
  });
  it("thinking 블록은 첫·마지막 조각을 받은 시각을 기억, 시각이 없는 기록은 그대로 (목업 05-05)", () => {
    const state = apply(
      initialChat,
      { type: "local.sent", text: "생각" },
      ...turn1.slice(0, 2),
      { type: "thinking.delta", turnId: t("turn-1"), blockId: b("m9:0"), text: "가", at: 1_000 },
      { type: "thinking.delta", turnId: t("turn-1"), blockId: b("m9:0"), text: "나", at: 4_500 },
    );
    expect(state.turns[0]?.blocks[b("m9:0")]).toMatchObject({ text: "가나", startedAt: 1_000, updatedAt: 4_500 });
    const old = apply(initialChat, { type: "local.sent", text: "기록" }, ...turn1.slice(0, 3));
    expect(old.turns[0]?.blocks[b("m1:0")]).not.toHaveProperty("startedAt");
  });

  it("thinking 추정 토큰은 블록마다 따로: 다음 블록의 토큰이 앞 블록 값을 바꾸지 않음", () => {
    const turn = t("turn-1");
    const state = apply(
      initialChat,
      { type: "local.sent", text: "생각" },
      ...turn1.slice(0, 2),
      // 스트림: 블록 뒤에 토큰
      { type: "thinking.delta", turnId: turn, blockId: b("m1:0"), text: "가" },
      { type: "thinking.tokens", turnId: turn, estimated: 50 },
      { type: "thinking.tokens", turnId: turn, estimated: 200 },
      { type: "tool.start", turnId: turn, toolUseId: u("tu-1"), tool: { kind: "read", path: "/p/a" }, risk: "R0" },
      // 완성 메시지: 토큰이 블록보다 먼저
      { type: "thinking.tokens", turnId: turn, estimated: 40 },
      { type: "thinking.tokens", turnId: turn, estimated: 300 },
      { type: "thinking.delta", turnId: turn, blockId: b("m2:0"), text: "나" },
      // 블록이 오지 않은 토큰은 다른 항목이 끼면 버림
      { type: "tool.start", turnId: turn, toolUseId: u("tu-2"), tool: { kind: "read", path: "/p/b" }, risk: "R0" },
      { type: "thinking.tokens", turnId: turn, estimated: 70 },
      { type: "text.delta", turnId: turn, blockId: b("m3:0"), text: "답" },
      { type: "thinking.delta", turnId: turn, blockId: b("m4:0"), text: "다" },
    );
    const blocks = state.turns[0]?.blocks;
    expect(blocks?.[b("m1:0")]?.tokens).toBe(200);
    expect(blocks?.[b("m2:0")]?.tokens).toBe(300);
    expect(blocks?.[b("m4:0")]).not.toHaveProperty("tokens");
  });

  it("보낸 첨부 요약은 사용자 글과 따로 턴에 남음", () => {
    const attachments = [
      { kind: "project" as const, id: "a1", name: "App.tsx", path: "src/App.tsx" },
      { kind: "image" as const, id: "a2", name: "shot.png", mediaType: "image/png" as const, size: 3 },
    ];
    const state = apply(initialChat, { type: "local.sent", text: "봐줘", attachments }, ...turn1);
    expect(state.turns[0]).toMatchObject({ userText: "봐줘", userAttachments: attachments });
  });

  it("보낸 메시지 → 턴 시작 시 사용자 메시지, 블록·도구가 도착 순서대로", () => {
    const state = apply(initialChat, { type: "local.sent", text: "로그인 폼 만들어줘" }, ...turn1);
    const [turn] = state.turns;
    expect(state.queued).toEqual([]);
    expect(turn?.userText).toBe("로그인 폼 만들어줘");
    expect(turn?.items).toEqual([
      { kind: "block", id: "m1:0" },
      { kind: "block", id: "m1:1" },
      { kind: "tool", id: "tu-read" },
      { kind: "tool", id: "tu-edit" },
    ]);
    expect(turn?.blocks["m1:0"]).toEqual({ id: "m1:0", kind: "thinking", text: "폼 구조를 확인합니다." });
    expect(turn?.tools["tu-read"]?.result).toEqual({ isError: false, text: "1\texport" });
    expect(state.running).toBe(true);
    expect(state.session?.model).toBe("opus");
  });

  it("끝난 턴은 참조가 바뀌지 않음 (다시 그리지 않음)", () => {
    const first = apply(initialChat, { type: "local.sent", text: "a" }, ...turn1, {
      type: "turn.end",
      turnId: t("turn-1"),
      ending: "completed",
      resultText: "ok",
      usage,
      costUsd: 0.01,
      touchedPaths: [],
    });
    const done = first.turns[0];
    const next = apply(
      first,
      { type: "local.sent", text: "b" },
      { type: "turn.start", turnId: t("turn-2"), origin: "user" },
      {
        type: "text.delta",
        turnId: t("turn-2"),
        blockId: b("m9:0"),
        text: "hi",
      },
    );
    expect(next.turns[0]).toBe(done);
    expect(next.turns[1]?.userText).toBe("b");
  });

  it("자동 턴은 대기 메시지를 가져가지 않음 (M0-S9)", () => {
    const state = apply(
      initialChat,
      { type: "local.sent", text: "나중에" },
      { type: "turn.start", turnId: t("turn-1"), origin: "auto" },
    );
    expect(state.turns[0]?.userText).toBeNull();
    expect(state.queued).toEqual([{ text: "나중에", attachments: [] }]);
  });

  it("승인 요청 → 응답 후 카드 제거, 중단되면 cancelled", () => {
    const request: AgentEvent = {
      type: "approval.request",
      requestId: "r1" as RequestId,
      toolUseId: u("tu-edit"),
      tool: { kind: "bash", command: "rm -rf dist", description: null, background: false },
      risk: "R3",
      title: "Run rm",
      displayName: null,
      reason: null,
      protectedBranch: "main",
    };
    const pending = apply(initialChat, request);
    expect(pending.approvals[0]).toMatchObject({ status: "pending", risk: "R3", protectedBranch: "main" });
    expect(
      apply(pending, {
        type: "local.approvalResolved",
        requestId: "r1" as RequestId,
        status: "denied",
        reason: "안 돼",
      }).approvals[0],
    ).toMatchObject({ status: "denied", denyReason: "안 돼" });
    expect(apply(pending, { type: "approval.cancelled", requestId: "r1" as RequestId }).approvals[0]?.status).toBe(
      "cancelled",
    );
  });

  it("거부·중단된 도구는 실패가 아니라 사용자 결정으로 남음 (사유는 기본 문구가 아닐 때만)", () => {
    const request: AgentEvent = {
      type: "approval.request",
      requestId: "r1" as RequestId,
      toolUseId: u("tu-edit"),
      tool: { kind: "edit", path: "/p/src/login.ts", oldString: "", newString: "x", replaceAll: false },
      risk: "R1",
      title: null,
      displayName: null,
      reason: null,
    };
    const pending = apply(initialChat, ...turn1, request);
    const result: ChatAction = {
      type: "tool.result",
      toolUseId: u("tu-edit"),
      result: { isError: true, text: "안 돼" },
    };
    const denied = apply(
      pending,
      { type: "local.approvalResolved", requestId: "r1" as RequestId, status: "denied", reason: "안 돼" },
      result,
    );
    const tool = denied.turns[0]?.tools[u("tu-edit")];
    expect(tool?.declined).toEqual({ by: "denied", reason: "안 돼" });
    expect(tool && toolFailed(tool)).toBe(false);
    const plain = apply(pending, {
      type: "local.approvalResolved",
      requestId: "r1" as RequestId,
      status: "denied",
      reason: "사용자가 거부했습니다.",
    });
    expect(plain.turns[0]?.tools[u("tu-edit")]?.declined).toEqual({ by: "denied", reason: null });
    const cancelled = apply(pending, { type: "approval.cancelled", requestId: "r1" as RequestId });
    expect(cancelled.turns[0]?.tools[u("tu-edit")]?.declined).toEqual({ by: "cancelled", reason: null });
    // 허용하면 표시 없음, 실패 결과는 그대로 실패
    const allowed = apply(
      pending,
      { type: "local.approvalResolved", requestId: "r1" as RequestId, status: "allowed" },
      result,
    );
    const failed = allowed.turns[0]?.tools[u("tu-edit")];
    expect(failed?.declined).toBeUndefined();
    expect(failed && toolFailed(failed)).toBe(true);
  });

  it("질문 요청 → 답·건너뛰기·취소, 턴이 끝나면 끝난 질문 제거 (M0-S15)", () => {
    const ask = (id: string): AgentEvent => ({
      type: "question.request",
      requestId: id as RequestId,
      toolUseId: u("tu-q"),
      questions: [{ question: "Q?", header: "H", multiSelect: false, options: [] }],
    });
    const pending = apply(
      initialChat,
      { type: "turn.start", turnId: t("turn-1"), origin: "auto" },
      ask("q1"),
      ask("q2"),
    );
    const answered = apply(
      pending,
      { type: "local.questionResolved", requestId: "q1" as RequestId, answers: { "Q?": "a" } },
      { type: "question.cancelled", requestId: "q2" as RequestId },
    );
    expect(answered.questions.map((question) => [question.status, question.answers])).toEqual([
      ["answered", { "Q?": "a" }],
      ["cancelled", null],
    ]);
    expect(
      apply(pending, { type: "local.questionResolved", requestId: "q1" as RequestId, answers: null }).questions[0]
        ?.status,
    ).toBe("skipped");
    const ended = apply(answered, ask("q3"), {
      type: "turn.end",
      turnId: t("turn-1"),
      ending: "completed",
      resultText: null,
      usage,
      costUsd: 0,
      touchedPaths: [],
    });
    expect(ended.questions.map((question) => question.requestId)).toEqual(["q3"]);
    expect(apply(ended, { type: "local.hostCrashed" }).questions[0]?.status).toBe("cancelled");
  });

  it("포그라운드 명령은 턴이 끝나면 지우고, 백그라운드로 옮긴 작업은 남김", () => {
    const start = (taskId: string, backgrounded: boolean): AgentEvent => ({
      type: "task.start",
      taskId,
      toolUseId: u(`tu-${taskId}`),
      description: taskId,
      taskType: "local_bash",
      subagentType: null,
      backgrounded,
      at: 1,
    });
    const state = apply(
      initialChat,
      { type: "turn.start", turnId: t("turn-1"), origin: "auto" },
      start("fg", false),
      start("moved", false),
      { type: "task.patch", taskId: "moved", status: null, backgrounded: true, at: 2 },
      { type: "task.progress", taskId: "moved", summary: "읽는 중", lastTool: "Read", usage: null },
      {
        type: "turn.end",
        turnId: t("turn-1"),
        ending: "completed",
        resultText: null,
        usage,
        costUsd: 0,
        touchedPaths: [],
      },
    );
    expect(state.jobs.map((job) => [job.taskId, job.progress])).toEqual([["moved", "읽는 중"]]);
  });

  it("Host 종료: 대기 승인 중단됨, 진행 중 턴은 interrupted로 끝남", () => {
    const state = apply(
      initialChat,
      { type: "local.sent", text: "a" },
      ...turn1,
      {
        type: "approval.request",
        requestId: "r1" as RequestId,
        toolUseId: null,
        tool: { kind: "read", path: "x" },
        risk: "R0",
        title: null,
        displayName: null,
        reason: null,
      },
      { type: "hook.progress", hookId: "h1", name: "SessionStart", phase: "started", outcome: null },
      { type: "local.hostCrashed" },
    );
    expect(state.approvals[0]?.status).toBe("cancelled");
    expect(state.turns[0]?.end?.ending).toBe("interrupted");
    // 사용자가 중단한 것이 아니라 프로세스가 죽은 것 (대화에 "중단됨" 대신 이유를 보이게, MP)
    expect(state.turns[0]?.end?.crashed).toBe(true);
    expect(state.turns[0]?.end?.interruptedBy).toBeUndefined();
    expect([state.running, state.hooks]).toEqual([false, {}]);
  });

  it("훅 진행·상태 한 줄·작업 목록·백그라운드 작업·사용량", () => {
    const state = apply(
      initialChat,
      { type: "hook.progress", hookId: "h1", name: "SessionStart:startup", phase: "started", outcome: null },
      { type: "hook.progress", hookId: "h2", name: "SessionStart:startup", phase: "started", outcome: null },
      { type: "hook.progress", hookId: "h1", name: "SessionStart:startup", phase: "done", outcome: "success" },
      { type: "status", text: "Reading a.txt" },
      { type: "todo.update", items: [{ content: "계획", status: "in_progress" }] },
      { type: "tasks.update", tasks: [{ taskId: "k1", description: "sleep", type: "local_bash" }], at: 5 },
      {
        type: "rateLimit",
        info: {
          status: "allowed",
          limitType: "five_hour",
          fiveHour: { utilization: 0.4, resetsAt: 1 },
          sevenDay: null,
          overageStatus: null,
          usingOverage: false,
        },
        receivedAt: 100,
      },
    );
    expect(state.hooks).toEqual({ h2: "SessionStart:startup" });
    expect(state.status).toBe("Reading a.txt");
    expect(state.todos).toHaveLength(1);
    const done = apply(state, {
      type: "task.done",
      taskId: "k1",
      status: "completed",
      outputFile: null,
      summary: null,
      at: 9,
    });
    expect(done.jobs).toEqual([
      expect.objectContaining({ taskId: "k1", status: "completed", startedAt: 5, endedAt: 9 }),
    ]);
    expect(state.rateLimit?.receivedAt).toBe(100);
  });

  it("턴 끝: 사용량·변경 파일 기록, 진행 표시 정리", () => {
    const state = apply(
      initialChat,
      { type: "local.sent", text: "a" },
      ...turn1,
      { type: "status", text: "x" },
      {
        type: "turn.end",
        turnId: t("turn-1"),
        ending: "interrupted",
        resultText: null,
        usage,
        costUsd: 0,
        touchedPaths: ["src/login.ts" as never],
      },
    );
    expect(state.turns[0]?.end).toMatchObject({ ending: "interrupted", touchedPaths: ["src/login.ts"] });
    expect([state.running, state.status]).toEqual([false, null]);
  });
});

describe("local.hydrate", () => {
  it("지난 대화를 턴으로 재구성하고 구분선 위치 기록, 이후 실시간 턴은 뒤에 붙음", () => {
    const state = apply(initialChat, {
      type: "local.hydrate",
      sessionId: "s1",
      items: [
        { kind: "prompt", text: "지난 질문" },
        { kind: "event", event: { type: "turn.start", turnId: t("past-1"), origin: "user" } },
        { kind: "event", event: { type: "text.delta", turnId: t("past-1"), blockId: b("a1:0"), text: "답" } },
        {
          kind: "event",
          event: {
            type: "turn.end",
            turnId: t("past-1"),
            ending: "completed",
            resultText: null,
            usage,
            costUsd: 0,
            touchedPaths: [],
          },
        },
      ],
    });
    expect(state.turns[0]).toMatchObject({ id: "past-1", userText: "지난 질문" });
    expect([state.resumed, state.running, state.queued]).toEqual([
      { sessionId: "s1", turnCount: 1, endedAt: null },
      false,
      [],
    ]);
    const next = apply(
      state,
      { type: "local.sent", text: "이어서" },
      { type: "turn.start", turnId: t("turn-1"), origin: "user" },
    );
    expect(next.turns.map((turn) => turn.userText)).toEqual(["지난 질문", "이어서"]);
    expect(apply(next, { type: "local.reset" }).resumed).toBeNull();
    // 지난 대화가 끝난 시각 (이어가기 구분선 "어제 18:20까지의 대화")
    expect(
      apply(initialChat, { type: "local.hydrate", sessionId: "s1", items: [], endedAt: 1_000 }).resumed?.endedAt,
    ).toBe(1_000);
  });
});

describe("도구 훅 결과 (CH-15)", () => {
  it("끝난 PreToolUse·PostToolUse 훅은 이름이 맞는 가장 최근 도구에 붙고, 종료 코드 2는 막음, 대화 전체 훅은 붙이지 않음", () => {
    const done = (hookId: string, name: string, extra: Partial<Extract<ChatAction, { type: "hook.progress" }>> = {}) =>
      ({
        type: "hook.progress",
        hookId,
        name,
        phase: "done",
        outcome: "success",
        event: name.split(":")[0] ?? null,
        exitCode: 0,
        detail: null,
        ...extra,
      }) as const;
    const state = apply(
      initialChat,
      { type: "local.sent", text: "훅" },
      { type: "turn.start", turnId: t("turn-1"), origin: "user" },
      {
        type: "tool.start",
        turnId: t("turn-1"),
        toolUseId: u("b1"),
        tool: { kind: "bash", command: "ls", description: null, background: false },
        risk: "R2",
      },
      {
        type: "tool.start",
        turnId: t("turn-1"),
        toolUseId: u("r1"),
        tool: { kind: "read", path: "/p/a.ts" },
        risk: "R0",
      },
      {
        type: "tool.start",
        turnId: t("turn-1"),
        toolUseId: u("b2"),
        tool: { kind: "bash", command: "rm -rf x", description: null, background: false },
        risk: "R3",
      },
      done("h1", "PostToolUse:Read"),
      done("h2", "PreToolUse:Bash", { outcome: "error", exitCode: 2, detail: "막힘" }),
      done("h3", "SessionStart:startup"),
      done("h4", "PreToolUse:Glob"),
    );
    const tools = state.turns[0]?.tools ?? {};
    expect(tools["r1"]?.hooks).toEqual([{ name: "PostToolUse:Read", outcome: "success", detail: null }]);
    expect(tools["b2"]?.hooks).toEqual([{ name: "PreToolUse:Bash", outcome: "blocked", detail: "막힘" }]);
    expect(tools["b1"]?.hooks).toBeUndefined();
    // 걸린 시간이 오면 함께 (목업 14-10 느린 훅)
    const timed = apply(state, { ...done("h5", "PostToolUse:Read"), durationMs: 1_400 } as never).turns[0]?.tools["r1"];
    expect(timed?.hooks?.at(-1)).toEqual({
      name: "PostToolUse:Read",
      outcome: "success",
      detail: null,
      durationMs: 1_400,
    });
    // 훅이 막은 도구는 결과가 오류여도 "실패"가 아님 (규칙이 동작한 것)
    const blockedTool = apply(state, {
      type: "tool.result",
      toolUseId: u("b2"),
      result: { isError: true, text: "hook error" },
    }).turns[0]?.tools["b2"];
    expect(blockedTool && toolFailed(blockedTool)).toBe(false);
  });
});

describe("sessions.changed (목업 10-12)", () => {
  it("보고 있는 대화가 바깥에서 이어졌을 때만 배너 표시, 다시 불러오면 지움", () => {
    const resumed = apply(initialChat, { type: "local.hydrate", sessionId: "s1", items: [] });
    const changed = (external: boolean, sessionId = "s1") =>
      ({ type: "sessions.changed", sessionId, external }) as const;
    expect(apply(resumed, changed(false)).externalUpdate).toBe(false);
    expect(apply(resumed, changed(true, "other")).externalUpdate).toBe(false);
    expect(apply(initialChat, changed(true)).externalUpdate).toBe(false);
    const flagged = apply(resumed, changed(true));
    expect(flagged.externalUpdate).toBe(true);
    expect(apply(flagged, { type: "local.hydrate", sessionId: "s1", items: [] }).externalUpdate).toBe(false);
    // 앱이 응답 중이면(자기 기록) 표시하지 않음
    expect(apply({ ...resumed, running: true }, changed(true)).externalUpdate).toBe(false);
  });
});

describe("local.rewound", () => {
  it("대상 턴부터 뒤를 지우고 되감은 위치 기록, 사용자 턴의 메시지 id 보관", () => {
    const end = {
      type: "turn.end" as const,
      ending: "completed" as const,
      resultText: null,
      usage,
      costUsd: 0,
      touchedPaths: [],
    };
    const state = apply(
      initialChat,
      { type: "local.sent", id: "m1", text: "a" },
      { type: "turn.start", turnId: t("turn-1"), origin: "user", userMessageId: "m1" },
      { ...end, turnId: t("turn-1") },
      { type: "local.sent", id: "m2", text: "b" },
      { type: "turn.start", turnId: t("turn-2"), origin: "user", userMessageId: "m2" },
      { ...end, turnId: t("turn-2") },
    );
    expect(state.turns.map((turn) => turn.userMessageId)).toEqual(["m1", "m2"]);
    const rewound = apply(state, { type: "local.rewound", turnId: t("turn-2"), at: 1000 });
    expect(rewound.turns.map((turn) => turn.userText)).toEqual(["a"]);
    expect(rewound.rewound).toEqual({ turnCount: 1, at: 1000 });
  });
});

// 지난 턴 하나 (JSONL 재구성 항목): 프롬프트 uuid는 u{n}, 턴 id는 past-{n}
const pastTurn = (n: number): readonly ReplayItem[] => [
  { kind: "prompt", text: `질문 ${n}`, uuid: `u${n}` },
  { kind: "event", event: { type: "turn.start", turnId: t(`past-${n}`), origin: "user" } },
  {
    kind: "event",
    event: {
      type: "turn.end",
      turnId: t(`past-${n}`),
      ending: "completed",
      resultText: null,
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 },
      costUsd: 0,
      touchedPaths: [],
    },
  },
];
const pastTurns = (from: number, to: number): readonly ReplayItem[] =>
  Array.from({ length: to - from }, (_, index) => pastTurn(from + index)).flat();

// 라이브 턴 하나 (사용량 있음)
const liveTurn = (n: number, cost: number): readonly ChatAction[] => [
  { type: "local.sent", id: `m${n}`, text: `라이브 ${n}` },
  { type: "turn.start", turnId: t(`turn-${n}`), origin: "user", userMessageId: `m${n}` },
  {
    type: "turn.end",
    turnId: t(`turn-${n}`),
    ending: "completed",
    resultText: null,
    usage,
    costUsd: cost,
    touchedPaths: [],
  },
];

// 지난 턴 10..20을 마지막 창으로 이어감 (앞에 10턴 숨김)
const resumedWindow = (): ChatState =>
  apply(initialChat, {
    type: "local.hydrate",
    sessionId: "s1",
    items: pastTurns(10, 20),
    page: { before: 10, after: 0, firstPrompt: "질문 0" },
  });

describe("긴 대화 숨김", () => {
  it("이어가기: 창 밖 정보와 턴 연결 키(sourceId) 기록", () => {
    const state = resumedWindow();
    expect(state.turns.map((turn) => turn.sourceId).slice(0, 2)).toEqual(["u10", "u11"]);
    expect(state.history).toMatchObject({ sessionId: "s1", before: 10, after: 0, firstPrompt: "질문 0", parked: null });
  });

  it("라이브 턴의 sourceId는 보낸 메시지 id", () => {
    const state = apply(resumedWindow(), ...liveTurn(1, 0.1));
    expect(state.turns.at(-1)?.sourceId).toBe("m1");
  });

  it("trim: 앞 턴을 숨기고 숨긴 수·구분선 위치·숨긴 라이브 턴 사용량 누적", () => {
    const live = apply(resumedWindow(), ...liveTurn(1, 0.1), ...liveTurn(2, 0.2));
    const trimmed = apply(live, { type: "local.trim", keep: 1 });
    expect(trimmed.turns.map((turn) => turn.id)).toEqual(["turn-2"]);
    expect(trimmed.history?.before).toBe(10 + 11);
    // 구분선은 지난 턴 10개 뒤 → 앞에서 11턴 빠졌으므로 창 밖
    expect(trimmed.resumed?.turnCount).toBe(-1);
    expect(trimmed.history?.hiddenUsage?.costUsd).toBeCloseTo(0.1);
    expect(trimmed.history?.firstPrompt).toBe("질문 0");
  });

  it("trim: 창 크기 이하·응답 중·다시 불러올 세션이 없으면 그대로", () => {
    const state = resumedWindow();
    expect(apply(state, { type: "local.trim", keep: 10 })).toBe(state);
    const running = apply(
      state,
      { type: "local.sent", text: "x" },
      { type: "turn.start", turnId: t("turn-1"), origin: "user" },
    );
    expect(apply(running, { type: "local.trim", keep: 1 })).toBe(running);
    const fresh = apply(initialChat, ...liveTurn(1, 0.1), ...liveTurn(2, 0.1));
    expect(apply(fresh, { type: "local.trim", keep: 1 })).toBe(fresh);
  });

  it("trim: 세션 id만 있는 새 대화도 숨김 시작 (첫 프롬프트 기억)", () => {
    const fresh = apply(initialChat, turn1[0] as AgentEvent, ...liveTurn(1, 0.1), ...liveTurn(2, 0.1));
    const trimmed = apply(fresh, { type: "local.trim", keep: 1 });
    expect(trimmed.history).toMatchObject({ sessionId: "s1", before: 1, firstPrompt: "라이브 1" });
  });

  it("prepend: 앞에 붙이고 숨긴 수·구분선 위치 갱신", () => {
    const state = apply(resumedWindow(), { type: "local.prepend", items: pastTurns(5, 10), before: 5 });
    expect(state.turns.map((turn) => turn.sourceId).slice(0, 6)).toEqual(["u5", "u6", "u7", "u8", "u9", "u10"]);
    expect(state.history?.before).toBe(5);
    expect(state.resumed?.turnCount).toBe(15);
  });

  it("jump: 과거 창으로 바꾸고 최신 창은 보관, restore로 그대로 복원", () => {
    const live = apply(resumedWindow(), ...liveTurn(1, 0.1));
    const jumped = apply(live, { type: "local.jump", items: pastTurns(0, 4), before: 0, after: 17 });
    expect(jumped.turns.map((turn) => turn.id)).toEqual(["past-0", "past-1", "past-2", "past-3"]);
    expect(jumped.history).toMatchObject({ before: 0, after: 17 });
    expect(jumped.history?.parked?.turns).toBe(live.turns);
    expect(jumped.resumed?.turnCount).toBe(0);

    const restored = apply(jumped, { type: "local.restore" });
    expect(restored.turns).toBe(live.turns);
    expect(restored.history).toMatchObject({ before: 10, after: 0, parked: null });
    expect(restored.resumed).toEqual(live.resumed);
  });

  it("과거 보기 중 새 턴이 시작되면 최신 창으로 돌아가 뒤에 붙음", () => {
    const live = apply(resumedWindow(), ...liveTurn(1, 0.1));
    const jumped = apply(live, { type: "local.jump", items: pastTurns(0, 4), before: 0, after: 17 });
    const next = apply(jumped, ...liveTurn(2, 0.1));
    expect(next.turns.map((turn) => turn.id).slice(-2)).toEqual(["turn-1", "turn-2"]);
    expect(next.history?.parked).toBeNull();
  });

  it("두 번 점프해도 처음 보관한 최신 창 유지", () => {
    const live = resumedWindow();
    const twice = apply(
      live,
      { type: "local.jump", items: pastTurns(0, 4), before: 0, after: 16 },
      { type: "local.jump", items: pastTurns(4, 8), before: 4, after: 12 },
    );
    expect(twice.history?.parked?.turns).toBe(live.turns);
  });

  it("새 대화로 바꾸면 숨김 상태도 비움", () => {
    expect(apply(resumedWindow(), { type: "local.reset" }).history).toBeNull();
  });
});

describe("대화 압축", () => {
  it("진행 중인 턴의 그 자리에 구분선 항목, 턴이 없으면 무시", () => {
    const compacted: ChatAction = {
      type: "context.compacted",
      trigger: "auto",
      preTokens: 185_000,
      postTokens: 12_000,
    };
    expect(apply(initialChat, compacted)).toBe(initialChat);
    const state = apply(initialChat, ...turn1.slice(0, 2), compacted);
    expect(state.turns.at(-1)?.items.at(-1)).toMatchObject({ kind: "compact", trigger: "auto", preTokens: 185_000 });
  });
});

// 목업 06-10b: 묻지 않고 실행된 위험 명령은 카드에 흔적 — 지난 대화 기록(승인 이벤트 없음)에는 붙이지 않음
describe("승인 없이 실행된 위험 명령", () => {
  const rm = (id: string): AgentEvent => ({
    type: "tool.start",
    turnId: t("turn-1"),
    toolUseId: u(id),
    tool: { kind: "bash", command: "rm -rf dist", description: null, background: false },
    risk: "R3",
  });
  const ok = (id: string): AgentEvent => ({
    type: "tool.result",
    toolUseId: u(id),
    result: { isError: false, text: "" },
  });
  const start: ChatAction = { type: "turn.start", turnId: t("turn-1"), origin: "user" };

  it("승인 요청 없이 성공한 R3만 표시 (승인 받음·실패·R2는 없음)", () => {
    const asked: AgentEvent = {
      type: "approval.request",
      requestId: "r1" as RequestId,
      toolUseId: u("asked"),
      tool: { kind: "bash", command: "rm -rf dist", description: null, background: false },
      risk: "R3",
      title: null,
      displayName: null,
      reason: null,
    };
    const state = apply(initialChat, start, rm("silent"), ok("silent"), rm("asked"), asked, ok("asked"), rm("failed"), {
      type: "tool.result",
      toolUseId: u("failed"),
      result: { isError: true, text: "blocked" },
    });
    const tools = state.turns[0]?.tools ?? {};
    expect([tools["silent"]?.unapproved, tools["asked"]?.unapproved, tools["failed"]?.unapproved]).toEqual([
      true,
      undefined,
      undefined,
    ]);
  });

  it("지난 대화를 불러오면 표시 없음", () => {
    const items: ReplayItem[] = [
      { kind: "prompt", text: "지워줘" },
      { kind: "event", event: start as AgentEvent },
      { kind: "event", event: rm("old") },
      { kind: "event", event: ok("old") },
    ];
    const state = apply(initialChat, { type: "local.hydrate", sessionId: "s1", items });
    expect(state.turns.at(-1)?.tools["old"]).toBeDefined();
    expect(state.turns.at(-1)?.tools["old"]?.unapproved).toBeUndefined();
  });
});

// 목업 05-08: 재시도 대기는 누적, 응답이 다시 오면 "연결됨" 기록으로 (턴 끝까지 경고가 남지 않게)
describe("API 재시도", () => {
  const start: ChatAction = { type: "turn.start", turnId: t("turn-1"), origin: "user" };
  const retry = (attempt: number, delayMs: number): AgentEvent => ({
    type: "api.retry",
    attempt,
    delayMs,
    maxRetries: 10,
    status: 529,
    cause: "overloaded",
  });

  it("재시도마다 기다린 시간을 더하고, 글이 오면 연결됨으로 바뀜", () => {
    const retrying = apply(initialChat, start, retry(1, 5000), retry(2, 9000));
    expect(retrying.retry).toMatchObject({ attempt: 2, maxRetries: 10, cause: "overloaded", waitedMs: 14_000 });
    const recovered = apply(retrying, { type: "text.delta", turnId: t("turn-1"), blockId: b("m1:0"), text: "안" });
    expect(recovered.retry).toBeNull();
    expect(recovered.retryRecovered).toEqual({ attempts: 2, waitedMs: 14_000 });
  });

  it("턴이 끝나면 둘 다 지움", () => {
    const recovered = apply(initialChat, start, retry(1, 3000), {
      type: "text.delta",
      turnId: t("turn-1"),
      blockId: b("m1:0"),
      text: "x",
    });
    expect(recovered.retryRecovered).not.toBeNull();
    const ended = apply(recovered, {
      type: "turn.end",
      turnId: t("turn-1"),
      ending: "completed",
      resultText: null,
      usage,
      costUsd: 0,
      touchedPaths: [],
    } as unknown as ChatAction);
    expect([ended.retry, ended.retryRecovered]).toEqual([null, null]);
  });
});

// 목업 10-08: 지난 대화를 고르면 불러오는 중, 기록이 채워지면 끝
describe("지난 대화 불러오는 중", () => {
  it("시작하면 고른 id, 채우기(hydrate)나 실패(null)로 끝남", () => {
    const loading = apply(initialChat, { type: "local.loadingSession", sessionId: "s2" });
    expect(loading.loadingSession).toBe("s2");
    expect(apply(loading, { type: "local.hydrate", sessionId: "s2", items: [] }).loadingSession).toBeNull();
    expect(apply(loading, { type: "local.loadingSession", sessionId: null }).loadingSession).toBeNull();
  });
});

describe("중단 (목업 05-09)", () => {
  const running = () =>
    apply(
      initialChat,
      { type: "local.sent", text: "watch" },
      { type: "turn.start", turnId: t("turn-1"), origin: "user" },
      {
        type: "tool.start",
        turnId: t("turn-1"),
        toolUseId: u("w1"),
        tool: { kind: "bash", command: "npm run watch", description: null, background: false },
        risk: "R2",
      },
    );
  const end = (ending: "interrupted" | "completed") =>
    ({
      type: "turn.end",
      turnId: t("turn-1"),
      ending,
      resultText: null,
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 },
      costUsd: 0,
      touchedPaths: [],
    }) as const;

  it("중단으로 끝나면 결과 없는 도구는 '중단됨', 누른 곳을 턴에 남기고 지움", () => {
    const state = apply(running(), { type: "local.interruptRequested", trigger: "button" }, end("interrupted"));
    const turn = state.turns[0];
    expect(turn?.tools["w1"]?.declined).toEqual({ by: "cancelled", reason: null });
    expect(turn?.end?.interruptedBy).toBe("button");
    expect(state.interruptBy).toBeNull();
  });

  it("앱이 요청하지 않은 중단은 누른 곳 없음, 실행 중이 아니면 요청을 기억하지 않음", () => {
    expect(apply(running(), end("interrupted")).turns[0]?.end?.interruptedBy).toBeUndefined();
    expect(apply(initialChat, { type: "local.interruptRequested", trigger: "button" }).interruptBy).toBeUndefined();
  });
});

describe("보낸 메시지와 턴 짝짓기", () => {
  const file = { kind: "file", path: "a.ts" } as never;
  const start = (n: number, id?: string): ChatAction => ({
    type: "turn.start",
    turnId: t(`turn-${n}`),
    origin: id ? "user" : "auto",
    ...(id ? { userMessageId: id } : {}),
  });

  it("보낸 순서가 아니라 id로 가져감", () => {
    const state = apply(
      initialChat,
      { type: "local.sent", id: "m1", text: "A" },
      { type: "local.sent", id: "m2", text: "B" },
      start(1, "m2"),
    );
    expect(state.turns[0]).toMatchObject({ userText: "B", userMessageId: "m2", sourceId: "m2" });
    expect(state.queued.map((message) => message.text)).toEqual(["A"]);
  });

  it("모르는 id의 턴이 다른 대기 메시지를 가져가지 않음", () => {
    const state = apply(initialChat, { type: "local.sent", id: "m1", text: "A" }, start(1, "m9"));
    expect(state.turns[0]?.userText).toBeNull();
    expect(state.queued).toHaveLength(1);
  });

  it("함께 시작한 메시지는 이어 붙이지 않고 말풍선을 따로 둠, 가져가지 않은 것은 대기에 남음", () => {
    const state = apply(
      initialChat,
      { type: "local.sent", id: "m1", text: "A" },
      { type: "local.sent", id: "m2", text: "B", attachments: [file] },
      { type: "local.sent", id: "m3", text: "C" },
      start(1, "m1"),
      { type: "messages.absorbed", turnId: t("turn-1"), messageIds: ["m2"] },
    );
    expect(state.turns[0]).toMatchObject({ userText: "A", userAttachments: [], userMessageId: "m1" });
    expect(state.turns[0]?.items).toEqual([{ kind: "message", id: "m2", text: "B", attachments: [file] }]);
    expect(state.queued.map((message) => message.text)).toEqual(["C"]);
  });

  it("응답 중에 보낸 메시지는 위쪽 말풍선이 아니라 가져간 자리에 남음 (답만 추가된 것처럼 보이지 않게)", () => {
    const state = apply(
      initialChat,
      { type: "local.sent", id: "m1", text: "A" },
      start(1, "m1"),
      { type: "text.delta", turnId: t("turn-1"), blockId: b("b1"), text: "앞 응답" },
      { type: "local.sent", id: "m2", text: "B", attachments: [file] },
      { type: "messages.absorbed", turnId: t("turn-1"), messageIds: ["m2"] },
      { type: "text.delta", turnId: t("turn-1"), blockId: b("b2"), text: "B의 답" },
    );
    expect(state.turns[0]).toMatchObject({ userText: "A", userAttachments: [] });
    expect(state.turns[0]?.items).toEqual([
      { kind: "block", id: "b1" },
      { kind: "message", id: "m2", text: "B", attachments: [file] },
      { kind: "block", id: "b2" },
    ]);
    expect(state.queued).toEqual([]);
  });
});

describe("자동 거부", () => {
  it("도구 실패가 아니라 자동 거부로, 사유를 남김", () => {
    const state = apply(
      initialChat,
      ...turn1,
      { type: "permission.denied", toolUseId: u("tu-edit"), reason: "거부 규칙: 막음" },
      { type: "tool.result", toolUseId: u("tu-edit"), result: { isError: true, text: "denied" } },
    );
    const tool = state.turns[0]?.tools["tu-edit"];
    expect(tool?.declined).toEqual({ by: "auto", reason: "거부 규칙: 막음" });
    expect(tool && toolFailed(tool)).toBe(false);
  });

  it("한 키로 승인되면 안 되는 요청을 승인 카드에 전달", () => {
    const request = (patch: object): ChatAction =>
      ({
        type: "approval.request",
        requestId: "r" as RequestId,
        toolUseId: null,
        tool: { kind: "bash", command: "ls", description: null, background: false },
        risk: "R1",
        title: null,
        displayName: null,
        reason: null,
        ...patch,
      }) as ChatAction;
    expect(apply(initialChat, request({ defaultToNo: true })).approvals[0]?.defaultToNo).toBe(true);
    expect(apply(initialChat, request({})).approvals[0]?.defaultToNo).toBe(false);
  });
});
