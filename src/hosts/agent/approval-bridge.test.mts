import { describe, expect, it } from "vitest";
import type { AgentEvent } from "#shared/domain/agent.mts";
import type { RequestId } from "#shared/domain/brand.mts";
import { createApprovalBridge } from "./approval-bridge.mts";

const flush = () => new Promise((r) => setTimeout(r, 0));

const setup = (branch: string | null = null) => {
  const events: AgentEvent[] = [];
  const ids = { n: 0 };
  const bridge = createApprovalBridge({
    emit: (event) => void events.push(event),
    newId: () => `r${++ids.n}`,
    protectedBranch: async () => branch,
  });
  const requests = () =>
    events.filter((event) => event.type === "approval.request") as Extract<AgentEvent, { type: "approval.request" }>[];
  return { bridge, events, requests };
};

describe("createApprovalBridge (M2-05)", () => {
  it("이번만 허용 / 이 대화에서 항상 허용(SDK suggestions → updatedPermissions)", async () => {
    const { bridge, requests } = setup();
    const suggestion = { type: "addRules", rules: [{ toolName: "Bash" }], behavior: "allow", destination: "session" };
    const once = bridge.canUseTool("Bash", { command: "ls" }, { signal: new AbortController().signal });
    const always = bridge.canUseTool(
      "Bash",
      { command: "ls" },
      { signal: new AbortController().signal, suggestions: [suggestion] },
    );
    await flush();
    const [first, second] = requests();
    bridge.respond(first?.requestId as RequestId, { behavior: "allow" });
    bridge.respond(second?.requestId as RequestId, { behavior: "allow", scope: "session" });
    expect(await once).toEqual({ behavior: "allow" });
    expect(await always).toEqual({ behavior: "allow", updatedPermissions: [suggestion] });
  });

  it("R3 명령은 '이 대화에서 항상 허용'을 받아도 이번만 허용 (규칙을 남기지 않음)", async () => {
    const { bridge, requests } = setup();
    const suggestion = { type: "addRules", rules: [{ toolName: "Bash" }], behavior: "allow", destination: "session" };
    const decision = bridge.canUseTool(
      "Bash",
      { command: "rm -rf dist" },
      { signal: new AbortController().signal, suggestions: [suggestion] },
    );
    await flush();
    bridge.respond(requests()[0]?.requestId as RequestId, { behavior: "allow", scope: "session" });
    expect(await decision).toEqual({ behavior: "allow" });
  });

  it("CLI의 안전 힌트: 한 키로 승인되면 안 되는 요청을 화면에 알리고, 규칙을 남기면 안 되는 요청은 이번만 허용", async () => {
    const { bridge, requests } = setup();
    const suggestion = { type: "addRules", rules: [{ toolName: "Bash" }], behavior: "allow", destination: "session" };
    const decision = bridge.canUseTool(
      "Bash",
      { command: "ls" },
      {
        signal: new AbortController().signal,
        suggestions: [suggestion],
        defaultToNo: true,
        suppressAlwaysAllowRule: true,
      },
    );
    await flush();
    expect(requests()[0]).toMatchObject({ defaultToNo: true, always: [] });
    bridge.respond(requests()[0]?.requestId as RequestId, { behavior: "allow", scope: "session" });
    expect(await decision).toEqual({ behavior: "allow" });
  });

  it("거부 사유 전달, 끝난 요청에 다시 응답하면 false", async () => {
    const { bridge, requests } = setup();
    const decision = bridge.canUseTool(
      "Write",
      { file_path: "/p/a", content: "x" },
      { signal: new AbortController().signal },
    );
    await flush();
    const requestId = requests()[0]?.requestId as RequestId;
    expect(bridge.respond(requestId, { behavior: "deny", message: "동결 중" })).toBe(true);
    expect(await decision).toEqual({ behavior: "deny", message: "동결 중" });
    expect(bridge.respond(requestId, { behavior: "allow" })).toBe(false);
  });

  it("동시에 2건 대기, 중단(abort)은 해당 건만 취소", async () => {
    const { bridge, events } = setup();
    const controller = new AbortController();
    const aborted = bridge.canUseTool("Bash", { command: "a" }, { signal: controller.signal });
    void bridge.canUseTool("Bash", { command: "b" }, { signal: new AbortController().signal });
    await flush();
    expect(bridge.pendingCount()).toBe(2);
    controller.abort();
    expect(await aborted).toMatchObject({ behavior: "deny", interrupt: true });
    expect(bridge.pendingCount()).toBe(1);
    expect(events.filter((event) => event.type === "approval.cancelled")).toHaveLength(1);
  });

  it("승인 준비(보호 브랜치 확인) 중 중단되면 카드를 띄우지 않고 바로 거부", async () => {
    const { bridge, events } = setup("main");
    const controller = new AbortController();
    const decision = bridge.canUseTool(
      "Edit",
      { file_path: "/p/a", old_string: "a", new_string: "b" },
      { signal: controller.signal },
    );
    controller.abort();
    expect(await decision).toMatchObject({ behavior: "deny", interrupt: true });
    expect(bridge.pendingCount()).toBe(0);
    expect(events.filter((event) => event.type === "approval.request")).toHaveLength(0);
  });

  it("세션 종료(cancelAll): 대기 중인 승인 모두 취소", async () => {
    const { bridge, events } = setup();
    const pending = [1, 2].map(() =>
      bridge.canUseTool("Bash", { command: "x" }, { signal: new AbortController().signal }),
    );
    await flush();
    bridge.cancelAll();
    expect(await Promise.all(pending)).toMatchObject([{ behavior: "deny" }, { behavior: "deny" }]);
    expect(events.filter((event) => event.type === "approval.cancelled")).toHaveLength(2);
    expect(bridge.pendingCount()).toBe(0);
  });

  it("보호 브랜치는 세션의 첫 Edit/Write 승인에만 표시 (GT-14)", async () => {
    const { bridge, requests } = setup("main");
    void bridge.canUseTool("Bash", { command: "ls" }, { signal: new AbortController().signal });
    void bridge.canUseTool("Edit", { file_path: "/p/a" }, { signal: new AbortController().signal });
    void bridge.canUseTool("Write", { file_path: "/p/b" }, { signal: new AbortController().signal });
    await flush();
    expect(requests().map((request) => [request.tool.kind, request.protectedBranch ?? null, request.risk])).toEqual([
      ["bash", null, "R2"],
      ["edit", "main", "R1"],
      ["write", null, "R1"],
    ]);
  });

  it("브랜치 조회 실패는 경고 없이 진행", async () => {
    const events: AgentEvent[] = [];
    const bridge = createApprovalBridge({
      emit: (event) => void events.push(event),
      newId: () => "r",
      protectedBranch: () => Promise.reject(new Error("git 없음")),
    });
    void bridge.canUseTool("Edit", { file_path: "/p/a" }, { signal: new AbortController().signal });
    await flush();
    expect(events[0]).toMatchObject({ type: "approval.request" });
    expect("protectedBranch" in (events[0] ?? {})).toBe(false);
  });

  it("AskUserQuestion: 질문 이벤트 → 답을 원래 입력에 answers로 (M0-S15)", async () => {
    const { bridge, events } = setup();
    const input = {
      questions: [
        {
          question: "Which color?",
          header: "Color",
          multiSelect: false,
          options: [{ label: "Red" }, { label: "Blue" }],
        },
      ],
    };
    const result = bridge.canUseTool("AskUserQuestion", input, {
      signal: new AbortController().signal,
      toolUseID: "toolu_q",
    });
    await flush();
    const asked = events.find((event) => event.type === "question.request");
    expect(asked).toMatchObject({ toolUseId: "toolu_q", questions: [{ question: "Which color?", header: "Color" }] });
    expect(events.some((event) => event.type === "approval.request")).toBe(false);
    const requestId = (asked as Extract<AgentEvent, { type: "question.request" }>).requestId;
    // 승인 응답으로는 질문을 끝낼 수 없음
    expect(bridge.respond(requestId, { behavior: "allow" })).toBe(false);
    expect(
      bridge.answer(requestId, {
        answers: { "Which color?": "Blue" },
        annotations: { "Which color?": { notes: "n" } },
      }),
    ).toBe(true);
    expect(await result).toEqual({
      behavior: "allow",
      updatedInput: {
        ...input,
        answers: { "Which color?": "Blue" },
        annotations: { "Which color?": { notes: "n" } },
      },
    });
  });

  it("질문 건너뛰기는 거부, 중단·세션 전환은 question.cancelled", async () => {
    const { bridge, events } = setup();
    const input = { questions: [{ question: "Q?", header: "", options: [{ label: "a" }, { label: "b" }] }] };
    const skipped = bridge.canUseTool("AskUserQuestion", input, { signal: new AbortController().signal });
    await flush();
    const first = events.find((event) => event.type === "question.request") as Extract<
      AgentEvent,
      { type: "question.request" }
    >;
    bridge.answer(first.requestId, { skip: true });
    expect(await skipped).toMatchObject({ behavior: "deny" });
    const controller = new AbortController();
    const aborted = bridge.canUseTool("AskUserQuestion", input, { signal: controller.signal });
    await flush();
    controller.abort();
    expect(await aborted).toMatchObject({ behavior: "deny", interrupt: true });
    const pendingOne = bridge.canUseTool("AskUserQuestion", input, { signal: new AbortController().signal });
    await flush();
    bridge.cancelAll();
    await pendingOne;
    expect(events.filter((event) => event.type === "question.cancelled")).toHaveLength(2);
    expect(events.some((event) => event.type === "approval.cancelled")).toBe(false);
  });

  it("그릴 수 없는 질문 입력은 일반 승인으로", async () => {
    const { bridge, requests } = setup();
    void bridge.canUseTool("AskUserQuestion", { questions: [] }, { signal: new AbortController().signal });
    await flush();
    expect(requests()).toHaveLength(1);
  });
});

describe("Write 덮어쓰기", () => {
  it("이미 있는 파일을 Write하면 overwrite, 새 파일·Edit은 표시 없음", async () => {
    const events: AgentEvent[] = [];
    const ids = { n: 0 };
    const bridge = createApprovalBridge({
      emit: (event) => void events.push(event),
      newId: () => `r${++ids.n}`,
      protectedBranch: async () => null,
      fileExists: async (path) => path === "/p/old.ts",
    });
    const signal = new AbortController().signal;
    void bridge.canUseTool("Write", { file_path: "/p/old.ts", content: "x" }, { signal });
    void bridge.canUseTool("Write", { file_path: "/p/new.ts", content: "x" }, { signal });
    void bridge.canUseTool("Edit", { file_path: "/p/old.ts", old_string: "a", new_string: "b" }, { signal });
    await flush();
    // 비동기 확인이라 알림 순서는 보장되지 않음: 도구·경로로 비교
    const flags = Object.fromEntries(
      events.flatMap((event) =>
        event.type === "approval.request" && (event.tool.kind === "write" || event.tool.kind === "edit")
          ? [[`${event.tool.kind}:${event.tool.path}`, event.overwrite === true]]
          : [],
      ),
    );
    expect(flags).toEqual({ "write:/p/old.ts": true, "write:/p/new.ts": false, "edit:/p/old.ts": false });
  });
});
