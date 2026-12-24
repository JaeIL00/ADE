import { describe, expect, it } from "vitest";
import {
  mergeAgentStatuses,
  type AgentStatusSummary,
  IDLE_AGENT_STATUS,
  statusAfterAgentLost,
  attentionParts,
  attentionSummaryOf,
  parallelUsageText,
  shouldWarnParallelUsage,
  workspaceStateOf,
  workspaceStateText,
} from "./workspace-status.mts";

const status = (patch: Partial<AgentStatusSummary> = {}): AgentStatusSummary => ({ ...IDLE_AGENT_STATUS, ...patch });
const state = (patch: Partial<AgentStatusSummary>, extra: Partial<Parameters<typeof workspaceStateOf>[0]> = {}) =>
  workspaceStateOf({ status: status(patch), queuedPosition: null, setup: null, unseen: false, ...extra });

describe("workspaceStateOf (5.1 우선순위)", () => {
  it("승인 > 질문 > 오류 > 한도 > 응답 중", () => {
    expect(state({ pendingApprovals: 2, pendingQuestions: 1, running: true }).kind).toBe("approval");
    expect(state({ pendingQuestions: 1, error: true }).kind).toBe("question");
    expect(state({ error: true, running: true }).kind).toBe("error");
    expect(state({ rateLimitResetAt: 100, running: true })).toEqual({ kind: "rateLimit", resetAt: 100 });
    expect(state({ running: true, turnStartedAt: 5 })).toEqual({ kind: "running", since: 5 });
  });

  it("응답 중 > 차례 대기 > 설정 중 > 새 결과 > 대기", () => {
    expect(state({}, { queuedPosition: 2, unseen: true }).kind).toBe("queued");
    expect(state({}, { setup: { phase: "running", label: "npm ci", exitCode: null }, unseen: true }).kind).toBe(
      "setup",
    );
    expect(state({}, { unseen: true }).kind).toBe("unseen");
    expect(state({ lastTurnEndAt: 9 })).toEqual({ kind: "idle", at: 9 });
  });

  it("설정 실패는 오류 순위", () => {
    expect(state({ running: true }, { setup: { phase: "failed", label: "npm ci", exitCode: 1 } })).toEqual({
      kind: "setup",
      label: "npm ci",
      failed: true,
    });
  });
});

describe("문구", () => {
  it("상태 문구", () => {
    expect(workspaceStateText({ kind: "approval", count: 1, since: null }, 0)).toBe("승인 대기");
    expect(workspaceStateText({ kind: "queued", position: 2 }, 0)).toBe("차례 대기 2번째");
    expect(workspaceStateText({ kind: "running", since: 0 }, 3 * 60_000)).toBe("응답 중 · 3분");
    expect(workspaceStateText({ kind: "rateLimit", resetAt: 1 }, 0, "14:05")).toBe("한도 대기 · 14:05");
  });

  it("상태 바 요약: 0인 항목은 빼고 승인 5분 넘으면 경과", () => {
    const summary = attentionSummaryOf([
      { kind: "running", since: 0 },
      { kind: "approval", count: 1, since: 0 },
      { kind: "idle", at: null },
      { kind: "unseen" },
    ]);
    expect(attentionParts(summary, 6 * 60_000)).toEqual([
      { text: "작업 공간 4", warn: false },
      { text: "응답 중 1", warn: false },
      { text: "승인 1 · 6분", warn: true },
    ]);
  });
});

describe("병렬 사용량 경고", () => {
  it("80% 이상 + 2개 이상 응답 중일 때만", () => {
    expect(shouldWarnParallelUsage(82, 3)).toBe(true);
    expect(shouldWarnParallelUsage(79, 3)).toBe(false);
    expect(shouldWarnParallelUsage(90, 1)).toBe(false);
    expect(shouldWarnParallelUsage(null, 3)).toBe(false);
    expect(parallelUsageText(82, 3)).toBe("응답 중인 작업 공간 3개 · 5시간 한도 82%. 급하지 않은 작업은 멈춰 두세요.");
  });
});

describe("statusAfterAgentLost", () => {
  it("Host가 죽으면 응답 중·대기 표시를 지우고 마지막 응답·대화·첫 요청은 남김 (동시 응답 한도·닫기 확인이 틀어지지 않게)", () => {
    const busy = {
      ...IDLE_AGENT_STATUS,
      running: true,
      turnStartedAt: 5,
      pendingApprovals: 2,
      pendingQuestions: 1,
      waitingSince: 6,
      approvalTitle: "Bash: npm test",
      lastText: "마지막",
      sessionId: "s1",
      firstPrompt: "로그인 고치기",
    };
    expect(statusAfterAgentLost(busy)).toEqual({
      ...busy,
      running: false,
      turnStartedAt: null,
      pendingApprovals: 0,
      pendingQuestions: 0,
      waitingSince: null,
      approvalTitle: null,
    });
  });
});

describe("mergeAgentStatuses (대화 탭 합산)", () => {
  it("응답 중은 하나라도, 승인·질문은 합, 세션·첫 요청은 첫 탭, 마지막 응답은 늦게 끝난 탭", () => {
    const first = { ...IDLE_AGENT_STATUS, sessionId: "s1", firstPrompt: "로그인", lastTurnEndAt: 10, lastText: "끝 1" };
    const second = {
      ...IDLE_AGENT_STATUS,
      running: true,
      pendingApprovals: 2,
      waitingSince: 5,
      sessionId: "s2",
      lastTurnEndAt: 20,
      lastText: "끝 2",
    };
    expect(mergeAgentStatuses([first, second])).toMatchObject({
      running: true,
      pendingApprovals: 2,
      waitingSince: 5,
      sessionId: "s1",
      firstPrompt: "로그인",
      lastTurnEndAt: 20,
      lastText: "끝 2",
    });
    expect(mergeAgentStatuses([])).toBe(IDLE_AGENT_STATUS);
    expect(mergeAgentStatuses([first])).toBe(first);
  });
});

describe("조용해진 대화", () => {
  const quiet = { running: true, turnStartedAt: 0, quietSince: 60_000, quietTool: "Bash" };
  it("응답 중 상태에 실어, 추측이 아니라 사실(새 출력 없음·실행 중인 도구)만 말함", () => {
    const running = state(quiet);
    expect(running).toEqual({ kind: "running", since: 0, quiet: { since: 60_000, tool: "Bash" } });
    expect(workspaceStateText(running, 13 * 60_000)).toBe("12분째 새 출력 없음 · Bash 실행 중");
    expect(workspaceStateText(state({ ...quiet, quietTool: null }), 13 * 60_000)).toBe("12분째 새 출력 없음");
    expect(workspaceStateText(state({ ...quiet, quietSince: 0 }), 2 * 3_600_000)).toBe(
      "2시간째 새 출력 없음 · Bash 실행 중",
    );
  });

  it("승인·오류가 먼저", () => {
    expect(state({ ...quiet, pendingApprovals: 1 }).kind).toBe("approval");
    expect(state({ ...quiet, error: true }).kind).toBe("error");
  });

  it("상태 바에 개수, Host가 죽으면 지움, 탭을 합칠 때는 가장 오래 조용한 탭", () => {
    const parts = attentionParts(attentionSummaryOf([state(quiet), state({ running: true })]), 0);
    expect(parts).toContainEqual({ text: "새 출력 없음 1", warn: true });
    expect(statusAfterAgentLost(status(quiet))).toMatchObject({ quietSince: null, quietTool: null });
    const merged = mergeAgentStatuses([
      status({ running: true }),
      status(quiet),
      status({ ...quiet, quietSince: 90_000, quietTool: "Read" }),
    ]);
    expect(merged).toMatchObject({ quietSince: 60_000, quietTool: "Bash" });
  });
});
