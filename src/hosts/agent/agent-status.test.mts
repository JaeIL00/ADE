import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEvent } from "#shared/domain/agent.mts";
import type { RequestId, TurnId } from "#shared/domain/brand.mts";
import {
  INITIAL_AGENT_STATUS,
  approvalTitleOf,
  createAgentStatusTracker,
  reduceAgentStatus,
  withFirstPrompt,
} from "./agent-status.mts";

const turn = "t1" as TurnId;
const approval = (id: string): AgentEvent => ({
  type: "approval.request",
  requestId: id as RequestId,
  toolUseId: null,
  tool: { kind: "bash", command: "npm test", description: null, background: false },
  risk: "R1",
  title: null,
  displayName: null,
  reason: null,
});
const end = (ending: "completed" | "error" = "completed"): AgentEvent =>
  ({
    type: "turn.end",
    turnId: turn,
    ending,
    resultText: "첫 줄\n테스트 12개 통과",
    usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 },
    costUsd: 0,
    touchedPaths: [],
  }) as unknown as AgentEvent;

const run = (events: readonly [AgentEvent, number][]) =>
  events.reduce((state, [event, at]) => reduceAgentStatus(state, event, at), INITIAL_AGENT_STATUS).summary;

describe("reduceAgentStatus", () => {
  it("턴 시작 → 승인 요청 → 턴 끝", () => {
    expect(run([[{ type: "turn.start", turnId: turn, origin: "user" }, 10]])).toMatchObject({
      running: true,
      turnStartedAt: 10,
    });
    expect(
      run([
        [{ type: "turn.start", turnId: turn, origin: "user" }, 10],
        [approval("r1"), 20],
        [approval("r2"), 30],
      ]),
    ).toMatchObject({ pendingApprovals: 2, waitingSince: 20, approvalTitle: "Bash: npm test" });
    expect(
      run([
        [{ type: "turn.start", turnId: turn, origin: "user" }, 10],
        [approval("r1"), 20],
        [end(), 40],
      ]),
    ).toMatchObject({ running: false, pendingApprovals: 0, lastTurnEndAt: 40, lastText: "테스트 12개 통과" });
  });

  it("턴 도중 대화가 멈추면(turn.end 없이 error) 실행·승인 대기를 끝냄", () => {
    expect(
      run([
        [{ type: "turn.start", turnId: turn, origin: "user" }, 10],
        [approval("r1"), 20],
        [{ type: "error", error: { code: "HANDLER_FAILED", message: "CLI killed" } }, 30],
      ]),
    ).toMatchObject({ running: false, turnStartedAt: null, pendingApprovals: 0, waitingSince: null, error: true });
  });

  it("오류로 끝나면 error, 다음 턴이 시작되면 지움", () => {
    expect(run([[end("error"), 1]]).error).toBe(true);
    expect(
      run([
        [end("error"), 1],
        [{ type: "turn.start", turnId: turn, origin: "user" }, 2],
      ]).error,
    ).toBe(false);
  });

  it("질문 요청·취소", () => {
    const asked: AgentEvent = { type: "question.request", requestId: "q" as RequestId } as unknown as AgentEvent;
    expect(run([[asked, 5]]).pendingQuestions).toBe(1);
    expect(
      run([
        [asked, 5],
        [{ type: "question.cancelled", requestId: "q" as RequestId }, 6],
      ]).pendingQuestions,
    ).toBe(0);
  });
});

describe("createAgentStatusTracker", () => {
  it("바뀔 때만 보내고, 답하면 대기에서 뺌", () => {
    const sent: unknown[] = [];
    const tracker = createAgentStatusTracker(
      (summary) => sent.push(summary),
      () => 1,
    );
    tracker.event({ type: "turn.start", turnId: turn, origin: "user" });
    tracker.event({ type: "text.delta", turnId: turn, blockId: "b" as never, text: "..." });
    expect(sent).toHaveLength(1);
    tracker.event(approval("r1"));
    tracker.resolved("r1");
    expect(tracker.current().pendingApprovals).toBe(0);
    expect(sent).toHaveLength(3);
  });
});

it("승인 요약: SDK 문구 우선", () => {
  expect(approvalTitleOf({ kind: "write", path: "a.ts", content: "" }, null)).toBe("Write: a.ts");
  expect(approvalTitleOf({ kind: "write", path: "a.ts", content: "" }, "파일 쓰기")).toBe("파일 쓰기");
});

describe("첫 요청 (설계 v0.4)", () => {
  it("처음 보낸 메시지만 첫 요청, 다음 메시지는 바꾸지 않음", () => {
    const first = withFirstPrompt(INITIAL_AGENT_STATUS, "  로그인 폼 검증 바꿔 줘 ", false);
    expect(first.summary.firstPrompt).toBe("로그인 폼 검증 바꿔 줘");
    expect(withFirstPrompt(first, "테스트도", false).summary.firstPrompt).toBe("로그인 폼 검증 바꿔 줘");
  });

  it("이어 연 대화는 기록의 첫 메시지가 우선, 빈 글은 무시", () => {
    const sent = withFirstPrompt(INITIAL_AGENT_STATUS, "이어서 해 줘", false);
    expect(withFirstPrompt(sent, "원래 요청", true).summary.firstPrompt).toBe("원래 요청");
    expect(withFirstPrompt(sent, "   ", true).summary.firstPrompt).toBe("이어서 해 줘");
  });

  it("추적기: 첫 요청이 생기면 보내고, 새 대화면 비움", () => {
    const sent: (string | null)[] = [];
    const tracker = createAgentStatusTracker(
      (summary) => sent.push(summary.firstPrompt),
      () => 1,
    );
    tracker.prompt("README 번역");
    tracker.prompt("또 하나");
    tracker.reset();
    expect(sent).toEqual(["README 번역", null]);
  });
});

describe("조용해진 대화 (새 출력 없음)", () => {
  const QUIET_MS = 300_000;
  beforeEach(() => vi.useFakeTimers({ now: 0 }));
  afterEach(() => vi.useRealTimers());
  const start: AgentEvent = { type: "turn.start", turnId: turn, origin: "user" };
  const text: AgentEvent = { type: "text.delta", turnId: turn, blockId: "b" as never, text: "..." };
  const tool: AgentEvent = {
    type: "tool.start",
    turnId: turn,
    toolUseId: "tu" as never,
    tool: { kind: "bash", command: "npm test", description: null, background: false },
    risk: "R1",
  };
  const track = () => {
    const sent: unknown[] = [];
    const tracker = createAgentStatusTracker((summary) => sent.push(summary), Date.now, QUIET_MS);
    return { sent, tracker };
  };

  it("응답 중 마지막 출력 뒤 5분이 지나면 그 시각과 실행 중인 도구, 새 출력이 오면 지움", () => {
    const { tracker } = track();
    tracker.event(start);
    vi.advanceTimersByTime(1_000);
    tracker.event(tool);
    vi.advanceTimersByTime(QUIET_MS - 1);
    expect(tracker.current().quietSince).toBeNull();
    vi.advanceTimersByTime(1);
    expect(tracker.current()).toMatchObject({ quietSince: 1_000, quietTool: "Bash" });
    tracker.event(text);
    expect(tracker.current()).toMatchObject({ quietSince: null, quietTool: null });
  });

  it("출력이 이어지면 다시 셈, 글 조각마다 보내지는 않음", () => {
    const { sent, tracker } = track();
    tracker.event(start);
    Array.from({ length: 10 }).forEach(() => {
      vi.advanceTimersByTime(QUIET_MS / 2);
      tracker.event(text);
    });
    expect(tracker.current().quietSince).toBeNull();
    expect(sent).toHaveLength(1);
  });

  it("승인·질문을 기다리는 동안은 조용한 것이 아니고, 답하면 그때부터 셈", () => {
    const { tracker } = track();
    tracker.event(start);
    tracker.event(approval("r1"));
    vi.advanceTimersByTime(QUIET_MS * 3);
    expect(tracker.current().quietSince).toBeNull();
    tracker.resolved("r1");
    vi.advanceTimersByTime(QUIET_MS - 1);
    expect(tracker.current().quietSince).toBeNull();
    vi.advanceTimersByTime(1);
    expect(tracker.current().quietSince).toBe(QUIET_MS * 3);
  });

  it("끝난 도구는 실행 중으로 말하지 않고, 턴이 끝나면 셈을 멈춤", () => {
    const { tracker } = track();
    tracker.event(start);
    tracker.event(tool);
    tracker.event({ type: "tool.result", toolUseId: "tu" as never, result: { isError: false, text: "" } });
    vi.advanceTimersByTime(QUIET_MS);
    expect(tracker.current().quietTool).toBeNull();
    tracker.event(end());
    expect(tracker.current().quietSince).toBeNull();
    vi.advanceTimersByTime(QUIET_MS * 2);
    expect(tracker.current().quietSince).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
