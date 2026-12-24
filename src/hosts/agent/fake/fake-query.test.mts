import { describe, expect, it } from "vitest";
import type { AgentEvent } from "#shared/domain/agent.mts";
import type { RequestId } from "#shared/domain/brand.mts";
import { createClaudeService } from "../claude-service.mts";
import { fakeQuery } from "./fake-query.mts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (check: () => boolean, ms = 2000): Promise<void> => {
  const started = Date.now();
  const step = async (): Promise<void> => (check() || Date.now() - started > ms ? undefined : (await wait(5), step()));
  await step();
};

// 실제 ClaudeService·어댑터·승인 브리지 + 가짜 query (M2-06)
const setup = () => {
  const events: AgentEvent[] = [];
  const ids = { n: 0 };
  const service = createClaudeService({
    query: fakeQuery,
    emit: (event) => void events.push(event),
    isTrusted: () => true,
    cliPath: async () => null,
    env: {},
    now: () => 0,
    newId: () => `id-${++ids.n}`,
    currentBranch: async () => "feat/login",
  });
  return { service, events };
};

describe("fakeQuery 시나리오", () => {
  it("기본: 받은 메시지를 되돌려 주는 턴", async () => {
    const { service, events } = setup();
    await service.start({ cwd: "/proj", model: "opus", effort: "high", thinking: true, permissionMode: "default" });
    service.send({ text: "안녕" });
    await until(() => events.some((event) => event.type === "turn.end"));
    const text = events.flatMap((event) => (event.type === "text.delta" ? [event.text] : [])).join("");
    expect(text).toBe("받은 메시지: 안녕");
    expect(events.find((event) => event.type === "turn.end")).toMatchObject({ ending: "completed" });
  });

  it("자동 턴이 먼저 열려도 보낸 메시지는 자기 답의 턴에 붙음", async () => {
    const { service, events } = setup();
    await service.start({ cwd: "/proj", model: "opus", effort: "high", thinking: true, permissionMode: "default" });
    const id = "6f1c2f0e-3f5b-4c55-9f0e-0c2a7f1d9a10";
    await service.send({ text: "자동 턴 먼저" }, id);
    await until(() => events.filter((event) => event.type === "turn.end").length === 2);
    expect(events.filter((event) => event.type === "turn.start")).toEqual([
      { type: "turn.start", turnId: "turn-1", origin: "auto" },
      { type: "turn.start", turnId: "turn-2", origin: "user", userMessageId: id },
    ]);
  });

  it("로그인 폼: thinking·텍스트 → Read → Edit 허용 → Bash 거부(사유) → 중단", async () => {
    const { service, events } = setup();
    await service.start({ cwd: "/proj", model: "opus", effort: "high", thinking: true, permissionMode: "default" });
    service.send({ text: "로그인 폼 만들어줘" });
    const approvals = () =>
      events.filter((event) => event.type === "approval.request") as Extract<
        AgentEvent,
        { type: "approval.request" }
      >[];
    await until(() => approvals().length === 1);
    expect(approvals()[0]).toMatchObject({ tool: { kind: "edit" }, risk: "R1" });
    service.respondApproval(approvals()[0]?.requestId as RequestId, { behavior: "allow" });
    await until(() => approvals().length === 2);
    expect(approvals()[1]).toMatchObject({ tool: { kind: "bash", command: "npm test -- login" }, risk: "R2" });
    service.respondApproval(approvals()[1]?.requestId as RequestId, {
      behavior: "deny",
      message: "지금은 테스트하지 마세요",
    });
    await until(() =>
      events.some((event) => event.type === "text.delta" && event.text.includes("지금은 테스트하지 마세요")),
    );
    await service.interrupt();
    await until(() => events.some((event) => event.type === "turn.end"));
    expect(events.find((event) => event.type === "turn.end")).toMatchObject({
      ending: "interrupted",
      touchedPaths: ["src/login.ts"],
    });
    expect(events.some((event) => event.type === "thinking.delta")).toBe(true);
    expect(
      events
        .filter((event) => event.type === "tool.start")
        .map((event) => (event.type === "tool.start" ? event.tool.kind : "")),
    ).toEqual(["read", "edit", "bash"]);
  });
});
