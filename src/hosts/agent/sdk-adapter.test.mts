import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AgentEvent, ChatConfig } from "#shared/domain/agent.mts";
import {
  type AdapterState,
  adapt,
  contextOf,
  failureOf,
  createAdapterState,
  noteUserMessage,
  toSdkOptions,
} from "./sdk-adapter.mts";

const DIR = join(import.meta.dirname, "__fixtures__");

// fixture 재생: 첫 턴은 사용자 메시지로 시작했다고 표시 (M0-S12)
const replay = async (name: string): Promise<{ events: readonly AgentEvent[]; ignored: readonly string[] }> => {
  const rows = (await readFile(join(DIR, `${name}.jsonl`), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { t: number; message: unknown });
  const kindOf = (row: { message: unknown }) => row.message as { type?: string; subtype?: string; state?: string };
  // 녹화에 대기 알림이 있으면 그 id로 보낸 것, 없으면 턴마다 하나씩 보낸 것으로
  const queuedOf = (message: unknown): string | null => {
    const { type, state, command_uuid } = message as { type?: string; state?: string; command_uuid?: string };
    return type === "command_lifecycle" && state === "queued" && command_uuid ? command_uuid : null;
  };
  const users = rows.some((row) => queuedOf(row.message))
    ? 0
    : name === "background-task"
      ? 1
      : rows.filter((row) => kindOf(row).type === "system" && kindOf(row).subtype === "init").length;
  const start = Array.from({ length: users }).reduce<AdapterState>(
    (state, _, index) => noteUserMessage(state, `m${index}`, { text: "" }),
    createAdapterState("/tmp"),
  );
  const final = rows.reduce(
    (acc, row) => {
      const queued = queuedOf(row.message);
      const result = adapt(queued ? noteUserMessage(acc.state, queued, { text: "" }) : acc.state, row.message, row.t);
      return {
        state: result.state,
        events: [...acc.events, ...result.events],
        ignored: result.ignored ? [...acc.ignored, result.ignored] : acc.ignored,
      };
    },
    { state: start, events: [] as AgentEvent[], ignored: [] as string[] },
  );
  return final;
};

const lastEnd = (events: readonly AgentEvent[]) => [...events].reverse().find((event) => event.type === "turn.end");

// 스냅샷용 한 줄 요약
const brief = (event: AgentEvent): string => {
  switch (event.type) {
    case "text.delta":
    case "thinking.delta":
      return `${event.type} ${event.text.slice(0, 40)}`;
    case "tool.start":
      return `tool.start ${event.tool.kind}${event.parentToolUseId ? " (sub)" : ""}`;
    case "tool.result":
      return `tool.result${event.result.isError ? " error" : ""}`;
    case "turn.start":
      return `turn.start ${event.origin}`;
    case "turn.end":
      return `turn.end ${event.ending} touched=${event.touchedPaths.join(",")}`;
    case "hook.progress":
      return `hook ${event.phase} ${event.outcome ?? ""}`.trim();
    case "status":
      return `status ${event.text ?? "-"}`;
    default:
      return event.type;
  }
};

describe("adapt: fixture 재생 (M0-S12)", async () => {
  const names = (await readdir(DIR))
    .filter((name) => name.endsWith(".jsonl"))
    .map((name) => name.replace(/\.jsonl$/, ""));

  it.each(names)("%s 이벤트 시퀀스", async (name) => {
    const { events } = await replay(name);
    expect(events.map(brief)).toMatchSnapshot();
  });

  it("스트림으로 받은 본문은 assistant 메시지에서 다시 내보내지 않음", async () => {
    const { events } = await replay("text-with-hooks");
    const texts = events
      .filter((event) => event.type === "text.delta")
      .map((event) => (event.type === "text.delta" ? event.text : ""));
    expect(texts).toEqual(["hi"]);
    expect(events.filter((event) => event.type === "hook.progress")).toHaveLength(10);
    // 끝난 훅은 이벤트 이름·종료 코드·이유(stderr, 없으면 null)까지 (CH-15 카드 아래 한 줄)
    expect(events.find((event) => event.type === "hook.progress" && event.phase === "done")).toMatchObject({
      name: "SessionStart:startup",
      event: "SessionStart",
      exitCode: 0,
      detail: null,
      outcome: "success",
    });
  });

  it("승인 허용: Edit 도구와 바뀐 파일", async () => {
    const { events } = await replay("tool-approval-allow");
    expect(
      events
        .filter((event) => event.type === "tool.start")
        .map((event) => (event.type === "tool.start" ? event.tool.kind : "")),
    ).toEqual(["read", "edit"]);
    expect(lastEnd(events)).toMatchObject({ ending: "completed", touchedPaths: ["a.txt"] });
  });

  it("승인 거부 결과는 오류 tool.result, 중단은 interrupted", async () => {
    const deny = await replay("tool-approval-deny");
    expect(deny.events.find((event) => event.type === "tool.result" && event.result.isError)).toMatchObject({
      result: { text: "The user rejected this edit because the file is frozen until Friday." },
    });
    const interrupt = await replay("interrupt-during-approval");
    // 거부된 Edit의 파일은 턴 변경 목록에 없음
    expect(lastEnd(interrupt.events)).toMatchObject({ ending: "interrupted", touchedPaths: [] });
    expect(lastEnd(deny.events)).toMatchObject({ touchedPaths: [] });
  });

  it("미로그인은 error 턴 + 안내 문구", async () => {
    const { events } = await replay("logged-out");
    expect(events.at(-1)).toMatchObject({
      type: "turn.end",
      ending: "error",
      resultText: "Not logged in · Please run /login",
    });
  });

  it("백그라운드 작업: 목록·완료, 완료 후 자동 턴", async () => {
    const { events } = await replay("background-task");
    expect(
      events
        .filter((event) => event.type === "turn.start")
        .map((event) => (event.type === "turn.start" ? event.origin : "")),
    ).toEqual(["user", "auto"]);
    expect(events.find((event) => event.type === "task.done")).toMatchObject({ status: "completed" });
    expect(events.find((event) => event.type === "tool.start")).toMatchObject({
      tool: { kind: "bash", background: true },
    });
  });

  it("서브에이전트 도구는 parentToolUseId 보존", async () => {
    const { events } = await replay("subagent-thinking");
    const sub = events.find((event) => event.type === "tool.start" && event.parentToolUseId);
    const parent = events.find((event) => event.type === "tool.start" && event.tool.kind === "task");
    expect(
      sub &&
        sub.type === "tool.start" &&
        parent &&
        parent.type === "tool.start" &&
        sub.parentToolUseId === parent.toolUseId,
    ).toBe(true);
  });

  it("사용량 이벤트 형태 (M0-S2)", async () => {
    const { events } = await replay("multi-turn-text");
    const rate = events.find((event) => event.type === "rateLimit");
    expect(rate).toMatchObject({
      info: { status: "allowed", limitType: "five_hour", fiveHour: { utilization: 0.04 } },
    });
  });

  it("TaskCreate/TaskUpdate → 작업 목록, 질문 도구, 백그라운드 Bash·Agent 작업 (M0-S15)", async () => {
    const { events } = await replay("hitl-tasks");
    const todos = events.flatMap((event) => (event.type === "todo.update" ? [event.items] : []));
    expect(todos[0]).toEqual([{ content: "Pick a color", status: "pending" }]);
    expect(todos.at(-1)).toEqual([
      { content: "Pick a color", status: "completed" },
      { content: "Write color file", status: "completed" },
    ]);
    expect(events.find((event) => event.type === "tool.start" && event.tool.kind === "askUserQuestion")).toBeTruthy();
    const starts = events.flatMap((event) => (event.type === "task.start" ? [event] : []));
    expect(starts.map((event) => [event.taskType, event.backgrounded, event.toolUseId !== null])).toEqual([
      ["local_bash", true, true],
      ["local_agent", true, true],
    ]);
    expect(starts[1]?.subagentType).toBe("general-purpose");
    const agentDone = events.find((event) => event.type === "task.done" && event.taskId === starts[1]?.taskId);
    expect(agentDone).toMatchObject({ status: "completed", usage: { toolUses: 0 } });
    expect(events.some((event) => event.type === "task.patch" && event.status === "completed")).toBe(true);
  });

  it('TaskUpdate 도구 줄에는 id 대신 그 작업 이름을 실어 보냄 ("작업 #2 완료"로는 무슨 작업인지 모름)', async () => {
    const { events } = await replay("hitl-tasks");
    const updates = events.flatMap((event) =>
      event.type === "tool.start" && event.tool.kind === "taskUpdate" ? [event.tool] : [],
    );
    expect(updates.length).toBeGreaterThan(0);
    expect(updates.map((tool) => tool.subject)).toEqual(expect.arrayContaining(["Pick a color", "Write color file"]));
    expect(updates.every((tool) => tool.subject !== null)).toBe(true);
  });

  it("로그인 안 됨(실제 녹화): CLI 영어 안내를 답으로 그리지 않고 턴 끝에 auth 실패로 (목업 05 인증 오류)", async () => {
    const { events } = await replay("logged-out");
    expect(events.some((event) => event.type === "text.delta")).toBe(false);
    expect(events.find((event) => event.type === "turn.end")).toMatchObject({ ending: "error", failure: "auth" });
  });

  it("SDK assistant error → 할 일이 정해진 실패 종류, 그 밖은 null", () => {
    expect([failureOf("authentication_failed"), failureOf("billing_error"), failureOf("overloaded")]).toEqual([
      "auth",
      "billing",
      "overloaded",
    ]);
    expect([failureOf("rate_limit"), failureOf(undefined)]).toEqual([null, null]);
  });

  it("활동이 아닌 작업(ambient)은 작업 목록에 넣지 않음", () => {
    const state = createAdapterState("/p");
    const started = adapt(state, { type: "system", subtype: "task_started", task_id: "w", ambient: true }, 1);
    const changed = adapt(
      state,
      {
        type: "system",
        subtype: "background_tasks_changed",
        tasks: [
          { task_id: "w", task_type: "monitor", description: "watch", ambient: true },
          { task_id: "b", task_type: "local_bash", description: "dev" },
        ],
      },
      1,
    );
    expect(started.events).toEqual([]);
    expect(changed.events).toMatchObject([{ type: "tasks.update", tasks: [{ taskId: "b" }] }]);
  });

  it("tool_result의 base64 이미지는 결과에 싣고, 이미지가 없으면 images를 넣지 않음", () => {
    const message = {
      type: "user",
      message: {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "tu-shot",
            content: [
              { type: "text", text: "캡처함" },
              { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBOR" } },
              { type: "image", source: { type: "url", url: "https://x/a.png" } },
            ],
          },
          { type: "tool_result", tool_use_id: "tu-text", content: "끝" },
        ],
      },
    };
    const { events } = adapt(createAdapterState("/p"), message, 0);
    expect(events).toEqual([
      {
        type: "tool.result",
        toolUseId: "tu-shot",
        result: { isError: false, text: "캡처함", images: [{ mediaType: "image/png", data: "iVBOR" }] },
      },
      { type: "tool.result", toolUseId: "tu-text", result: { isError: false, text: "끝" } },
    ]);
  });

  it("알 수 없는 종류는 이벤트 없이 ignored로", () => {
    const result = adapt(createAdapterState("/p"), { type: "future_message" }, 0);
    expect(result).toMatchObject({ events: [], ignored: "future_message" });
  });
});

describe("toSdkOptions", () => {
  const config: ChatConfig = { cwd: "/p", model: "opus", effort: "high", thinking: true, permissionMode: "default" };
  const deps = { cliPath: "/bin/claude", env: { PATH: "/bin", ANTHROPIC_API_KEY: "sk-test" }, adaptiveThinking: true };

  it("구독 로그인만: API 키 제거, 사용자 설정 따름, 스트림·훅·체크포인트 켬", () => {
    const options = toSdkOptions(config, deps);
    expect(options.env).toEqual({ PATH: "/bin" });
    expect(options).toMatchObject({
      pathToClaudeCodeExecutable: "/bin/claude",
      settingSources: ["user", "project", "local"],
      includePartialMessages: true,
      includeHookEvents: true,
      enableFileCheckpointing: true,
      thinking: { type: "adaptive" },
      effort: "high",
    });
  });

  it("effort 없는 모델·thinking 끔·resume·세션 id", () => {
    const options = toSdkOptions(
      { ...config, effort: null, thinking: false },
      { ...deps, resumeSessionId: "s1", sessionId: "new" },
    );
    expect("effort" in options).toBe(false);
    expect(options.thinking).toEqual({ type: "disabled" });
    expect(options).toMatchObject({ resume: "s1" });
    expect("sessionId" in options).toBe(false);
    expect(toSdkOptions(config, { ...deps, sessionId: "new" })).toMatchObject({ sessionId: "new" });
  });

  it("시스템 프롬프트 덧붙임: Claude Code 기본 프롬프트 뒤에 (리버스 SSH 대상 서버), 없으면 기본 그대로", () => {
    expect(toSdkOptions(config, { ...deps, systemPromptAppend: "대상 서버" })).toMatchObject({
      systemPrompt: { type: "preset", preset: "claude_code", append: "대상 서버" },
    });
    expect(toSdkOptions(config, deps)).not.toHaveProperty("systemPrompt");
  });

  it("계획 폴더는 항상 프로젝트 안, 출력 스타일은 있을 때만 플래그 설정으로", () => {
    expect(toSdkOptions(config, { ...deps, outputStyle: "Learning" }).settings).toEqual({
      plansDirectory: ".claude/plans",
      outputStyle: "Learning",
    });
    expect(toSdkOptions(config, deps).settings).toEqual({ plansDirectory: ".claude/plans" });
  });

  it("ponytail 시작 레벨은 있을 때만 env로", () => {
    expect(toSdkOptions(config, { ...deps, ponytailLevel: "ultra" }).env).toEqual({
      PATH: "/bin",
      PONYTAIL_DEFAULT_MODE: "ultra",
    });
  });

  it("adaptive 미지원 모델은 enabled", () => {
    expect(toSdkOptions(config, { ...deps, adaptiveThinking: false }).thinking).toEqual({ type: "enabled" });
  });
});

describe("턴 비용·컨텍스트 (M5-02)", () => {
  const result = (total: number, cacheRead: number) => ({
    type: "result",
    subtype: "success",
    is_error: false,
    result: "ok",
    total_cost_usd: total,
    usage: {
      input_tokens: 10,
      output_tokens: 5,
      iterations: [{ input_tokens: 10, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: 90 }],
    },
    modelUsage: { "claude-haiku-4-5": { contextWindow: 200_000 } },
  });

  it("세션 누적 비용을 턴 비용으로, 컨텍스트는 마지막 호출 입력 / 컨텍스트 창", () => {
    const first = adapt(createAdapterState("/p"), result(0.01, 900), 0);
    const second = adapt(first.state, result(0.025, 1900), 0);
    const end = (r: typeof first) => r.events.find((event) => event.type === "turn.end");
    expect(end(first)).toMatchObject({ costUsd: 0.01, context: { usedTokens: 1000, windowTokens: 200_000 } });
    expect((end(second) as { costUsd: number }).costUsd).toBeCloseTo(0.015);
    expect(contextOf({ usage: {}, modelUsage: {} })).toBeNull();
  });

  const costOf = (r: ReturnType<typeof adapt>) =>
    (r.events.find((event) => event.type === "turn.end") as { costUsd: number }).costUsd;

  it("이어 연 세션의 누적은 저장된 값에서 시작: 앞선 턴 비용을 이번 턴에 싣지 않음", () => {
    const first = adapt(createAdapterState("/p", 0, 0.5), result(0.52, 900), 0);
    expect(costOf(first)).toBeCloseTo(0.02);
  });

  it("비용이 0으로 채워진 오류 결과 뒤의 턴에 지난 누적을 다시 싣지 않음", () => {
    const first = adapt(createAdapterState("/p"), result(0.5, 900), 0);
    const failed = adapt(first.state, { ...result(0, 0), subtype: "error_during_execution", is_error: true }, 0);
    expect(costOf(failed)).toBe(0);
    expect(costOf(adapt(failed.state, result(0.52, 900), 0))).toBeCloseTo(0.02);
  });
});

describe("턴 끝 방식: 중단과 오류 구분", () => {
  const end = (fields: Record<string, unknown>) =>
    adapt(createAdapterState("/p"), { type: "result", total_cost_usd: 0, usage: {}, ...fields }, 0).events.find(
      (event) => event.type === "turn.end",
    );

  it("사용자 중단은 terminal_reason aborted… (M0-S5)", () => {
    expect(
      end({ subtype: "error_during_execution", is_error: true, terminal_reason: "aborted_tools", errors: [] }),
    ).toMatchObject({ ending: "interrupted" });
  });

  it("원인(errors)이 있는 실행 오류는 '중단됨'이 아니라 오류, 이유는 errors에서", () => {
    expect(end({ subtype: "error_during_execution", is_error: true, errors: ["spawn claude ENOENT"] })).toMatchObject({
      ending: "error",
      resultText: "spawn claude ENOENT",
    });
  });

  it("result가 없는 오류 result(예산 초과 등)도 이유를 남김", () => {
    expect(end({ subtype: "error_max_budget_usd", is_error: true, errors: ["예산 한도를 넘었습니다"] })).toMatchObject({
      ending: "error",
      resultText: "예산 한도를 넘었습니다",
    });
  });

  it("원인도 abort 표시도 없는 error_during_execution은 예전처럼 중단 (보수적으로)", () => {
    expect(end({ subtype: "error_during_execution", is_error: true })).toMatchObject({ ending: "interrupted" });
  });
});

describe("스트림으로 받은 메시지 id", () => {
  const start = (id: string): unknown => ({
    type: "stream_event",
    parent_tool_use_id: null,
    event: { type: "message_start", message: { id } },
  });

  // 대화 내내 쌓이면 메시지마다 전체를 복사하게 됨 (감사 P3)
  it("턴이 시작되면 이전 턴의 id는 비움", () => {
    const opened = adapt(createAdapterState("/p"), { type: "system", subtype: "init" }, 0).state;
    const streamed = adapt(adapt(opened, start("m1"), 0).state, start("m2"), 0).state;
    expect([...streamed.streamed]).toEqual(["m1", "m2"]);
    const next = adapt(streamed, { type: "system", subtype: "init" }, 0).state;
    expect(next.streamed.size).toBe(0);
  });
});

describe("대화 압축", () => {
  it("compact_boundary → context.compacted (자동·수동, 전후 토큰)", () => {
    const state = createAdapterState("/p");
    const auto = adapt(
      state,
      {
        type: "system",
        subtype: "compact_boundary",
        compact_metadata: { trigger: "auto", pre_tokens: 185_000, post_tokens: 12_000 },
      },
      1,
    );
    expect(auto.events).toEqual([
      { type: "context.compacted", trigger: "auto", preTokens: 185_000, postTokens: 12_000 },
    ]);
    const manual = adapt(
      state,
      { type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "manual", pre_tokens: 90_000 } },
      1,
    );
    expect(manual.events).toEqual([
      { type: "context.compacted", trigger: "manual", preTokens: 90_000, postTokens: null },
    ]);
  });

  it("요약하는 동안 status compacting → 진행 글, 끝나면 지움 (목업 05-13)", () => {
    const state = createAdapterState("/p");
    const compacting = adapt(state, { type: "system", subtype: "status", status: "compacting" }, 1);
    expect(compacting.events).toContainEqual({ type: "status", text: "대화를 요약하는 중" });
    const cleared = adapt(state, { type: "system", subtype: "status", status: null }, 1);
    expect(cleared.events).toContainEqual({ type: "status", text: null });
  });
});

describe("훅 걸린 시간 (목업 14-10 느린 훅)", () => {
  it("시작부터 끝까지 걸린 시간을 끝난 훅에 싣고, 시작을 못 봤으면 null", () => {
    const hook = (subtype: string, id: string) => ({
      type: "system",
      subtype,
      hook_id: id,
      hook_name: "PostToolUse:Bash",
      hook_event: "PostToolUse",
      outcome: "success",
      exit_code: 0,
    });
    const started = adapt(createAdapterState("/p"), hook("hook_started", "h1"), 1_000);
    const finished = adapt(started.state, hook("hook_response", "h1"), 2_400);
    expect(finished.events[0]).toMatchObject({ type: "hook.progress", phase: "done", durationMs: 1_400 });
    expect(adapt(finished.state, hook("hook_response", "h9"), 3_000).events[0]).toMatchObject({ durationMs: null });
  });

  it("ponytail 훅 출력이면 레벨 이벤트, 다른 훅은 없음 (PT-09)", () => {
    const response = (stdout: string) =>
      adapt(createAdapterState("/p"), { type: "system", subtype: "hook_response", hook_id: "h1", stdout }, 1).events;
    expect(response("PONYTAIL MODE ACTIVE — level: lite\n\n# Ponytail")).toContainEqual({
      type: "ponytail.level",
      level: "lite",
    });
    expect(response('{"continue":true}').some((event) => event.type === "ponytail.level")).toBe(false);
  });
});

describe("한 턴으로 합쳐진 메시지 (user_message_uuids)", () => {
  const init = { type: "system", subtype: "init" };
  const note = (state: AdapterState, id: string) => noteUserMessage(state, id, { text: id });
  const sent = (...ids: readonly string[]): AdapterState =>
    ids.reduce((state, id) => note(state, id), createAdapterState("/p"));
  const stream = (...ids: readonly string[]) => ({
    type: "stream_event",
    parent_tool_use_id: null,
    event: { type: "message_start", message: { id: "m" } },
    user_message_uuids: ids,
  });

  it("함께 시작한 메시지를 알리고, 다음 자동 턴을 사용자 턴으로 보지 않음", () => {
    const started = adapt(sent("a", "b"), init, 0);
    const merged = adapt(started.state, stream("a", "b"), 0);
    expect(merged.events).toContainEqual({ type: "messages.absorbed", turnId: "turn-1", messageIds: ["b"] });
    const next = adapt(merged.state, init, 0);
    expect(next.events).toContainEqual({ type: "turn.start", turnId: "turn-2", origin: "auto" });
  });

  it("응답 중에 흡수된 메시지는 결과에서 알게 되고, 턴 끝보다 먼저 알림", () => {
    const started = adapt(sent("a"), init, 0);
    const pending = note(started.state, "b");
    const ended = adapt(
      pending,
      { type: "result", subtype: "success", total_cost_usd: 0, usage: {}, user_message_uuids: ["a", "b"] },
      0,
    );
    expect(ended.events.map((event) => event.type)).toEqual(["messages.absorbed", "turn.end"]);
  });

  // SDK 0.3.x는 다음 턴의 init에도 그 턴의 uuid를 붙임: 앞 턴에 흡수하면 말풍선이 한 칸 밀림
  it("다음 턴 init에 붙은 uuid는 앞 턴이 아니라 새 사용자 턴의 메시지", () => {
    const first = adapt(sent("a"), { ...init, user_message_uuids: ["a"] }, 0);
    const second = adapt(note(first.state, "b"), { ...init, user_message_uuids: ["b"] }, 0);
    expect(second.events.filter((event) => event.type === "messages.absorbed")).toEqual([]);
    expect(second.events).toContainEqual({ type: "turn.start", turnId: "turn-2", origin: "user", userMessageId: "b" });
  });

  it("init에 함께 붙은 나머지 메시지는 새 턴에 흡수 (턴 시작 다음)", () => {
    const first = adapt(sent("a"), init, 0);
    const pending = note(note(first.state, "b"), "c");
    const second = adapt(pending, { ...init, user_message_uuids: ["b", "c"] }, 0);
    const types = second.events.map((event) => event.type);
    expect(second.events).toContainEqual({ type: "messages.absorbed", turnId: "turn-2", messageIds: ["c"] });
    expect(types.indexOf("turn.start")).toBeLessThan(types.indexOf("messages.absorbed"));
  });

  it("자기 메시지뿐이거나 값이 없으면 알리지 않음", () => {
    const started = adapt(sent("a", "b"), init, 0);
    const own = adapt(started.state, stream("a"), 0);
    expect(own.events.filter((event) => event.type === "messages.absorbed")).toEqual([]);
    expect(adapt(own.state, init, 0).events).toContainEqual({
      type: "turn.start",
      turnId: "turn-2",
      origin: "user",
      userMessageId: "b",
    });
  });
});

// 실제 CLI 녹화 (2026-12-22): 어느 글이 어느 턴·어느 자리에 붙는지
describe("보낸 메시지와 턴 짝짓기: 실제 녹화", () => {
  const story = async (name: string): Promise<readonly string[]> => {
    const { events } = await replay(name);
    const turns = events.flatMap((event) => (event.type === "turn.start" ? [event] : []));
    const names = new Map<string, string>();
    const label = (id: string | undefined): string => {
      const known = id === undefined ? "없음" : (names.get(id) ?? `글${names.size + 1}`);
      id !== undefined && names.set(id, known);
      return known;
    };
    return events.flatMap((event) =>
      event.type === "turn.start"
        ? [`턴${turns.indexOf(event) + 1} ${label(event.userMessageId)}`]
        : event.type === "messages.absorbed"
          ? [`끼어듦 ${event.messageIds.map(label).join(",")}`]
          : event.type === "text.delta"
            ? [event.text]
            : [],
    );
  };

  it("응답이 끝난 뒤 차례로 보냄", async () => {
    expect(await story("send-after-turn")).toEqual(["턴1 글1", "ONE", "턴2 글2", "TWO", "턴3 글3", "THREE"]);
  });

  it("응답 중에 보냄: CLI가 이어받은 자리, 그 글의 답보다 앞", async () => {
    expect(await story("send-during-turn")).toEqual(["턴1 글1", "끼어듦 글2", "AFTER"]);
  });

  it("보낸 직후 자동 턴이 먼저 열림: 자동 턴에는 글이 없고 답 위에 내 글", async () => {
    expect(await story("send-after-auto-turn")).toEqual([
      "턴1 글1",
      "STARTED",
      "턴2 없음",
      "The background command finished successfully (exit code 0).",
      "턴3 글2",
      "LAST",
    ]);
  });
});

describe("자동 거부 (permission_denied)", () => {
  const denied = (patch: Record<string, unknown>) =>
    adapt(
      createAdapterState("/p"),
      {
        type: "system",
        subtype: "permission_denied",
        tool_name: "Bash",
        tool_use_id: "tu",
        message: "denied",
        ...patch,
      },
      0,
    ).events;

  it("누가 왜 막았는지 도구 id와 함께 알림, 사유가 없으면 거부 문구", () => {
    expect(denied({ decision_reason_type: "classifier", decision_reason: "외부로 전송" })).toEqual([
      { type: "permission.denied", toolUseId: "tu", reason: "자동 모드 분류기: 외부로 전송" },
    ]);
    expect(denied({ decision_reason_type: "rule" })).toEqual([
      { type: "permission.denied", toolUseId: "tu", reason: "거부 규칙: denied" },
    ]);
    expect(denied({ decision_reason_type: "새종류" })).toEqual([
      { type: "permission.denied", toolUseId: "tu", reason: "denied" },
    ]);
  });
});
