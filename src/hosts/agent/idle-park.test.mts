import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEvent } from "#shared/domain/agent.mts";
import { IDLE_AGENT_STATUS } from "#shared/domain/workspace-status.mts";
import { createIdlePark } from "./idle-park.mts";

const IDLE_MS = 600_000;

const setup = () => {
  const park = vi.fn(() => true);
  const idle = createIdlePark({ park, idleMs: IDLE_MS });
  return { park, idle };
};

const taskStart = (taskId: string): AgentEvent =>
  ({
    type: "task.start",
    taskId,
    toolUseId: null,
    description: "dev server",
    taskType: "local_bash",
    subagentType: null,
    backgrounded: true,
    at: 0,
  }) as AgentEvent;

describe("createIdlePark", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("뒤로 가고 할 일이 없으면 10분 뒤 CLI를 멈춤", async () => {
    const { park, idle } = setup();
    idle.visibility(false);
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1);
    expect(park).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(park).toHaveBeenCalledTimes(1);
  });

  it("보이는 작업 공간은 멈추지 않고, 다시 보이면 대기 중인 정지를 취소", async () => {
    const { park, idle } = setup();
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
    idle.visibility(false);
    await vi.advanceTimersByTimeAsync(IDLE_MS / 2);
    idle.visibility(true);
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
    expect(park).not.toHaveBeenCalled();
  });

  it("응답 중·승인·질문 대기가 있으면 멈추지 않고, 끝나면 그때부터 다시 셈", async () => {
    const { park, idle } = setup();
    idle.visibility(false);
    idle.status({ ...IDLE_AGENT_STATUS, running: true });
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
    idle.status({ ...IDLE_AGENT_STATUS, pendingApprovals: 1 });
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
    expect(park).not.toHaveBeenCalled();
    idle.status(IDLE_AGENT_STATUS);
    await vi.advanceTimersByTimeAsync(IDLE_MS);
    expect(park).toHaveBeenCalledTimes(1);
  });

  it("실행 중인 백그라운드 작업(개발 서버 등)이 있으면 멈추지 않음 (CLI를 닫으면 함께 종료됨)", async () => {
    const { park, idle } = setup();
    idle.visibility(false);
    idle.event(taskStart("t1"));
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
    expect(park).not.toHaveBeenCalled();
    idle.event({ type: "task.done", taskId: "t1", status: "completed", outputFile: null, summary: null, at: 0 });
    await vi.advanceTimersByTimeAsync(IDLE_MS);
    expect(park).toHaveBeenCalledTimes(1);
  });

  it("예약된 프롬프트가 있으면 멈추지 않고 (프로세스가 살아 있어야 실행됨), 없어지면 그때부터 셈", async () => {
    const { park, idle } = setup();
    idle.visibility(false);
    idle.event({ type: "session.crons", count: 1 });
    await vi.advanceTimersByTimeAsync(IDLE_MS * 3);
    expect(park).not.toHaveBeenCalled();
    idle.event({ type: "session.crons", count: 0 });
    await vi.advanceTimersByTimeAsync(IDLE_MS);
    expect(park).toHaveBeenCalledTimes(1);
  });

  it("멈춘 뒤 다시 대화가 시작되면(turn) 다음 유휴에서 또 멈출 수 있음", async () => {
    const { park, idle } = setup();
    idle.visibility(false);
    await vi.advanceTimersByTimeAsync(IDLE_MS);
    idle.status({ ...IDLE_AGENT_STATUS, running: true });
    idle.status(IDLE_AGENT_STATUS);
    await vi.advanceTimersByTimeAsync(IDLE_MS);
    expect(park).toHaveBeenCalledTimes(2);
  });

  it("dispose하면 타이머를 지움", async () => {
    const { park, idle } = setup();
    idle.visibility(false);
    idle.dispose();
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
    expect(park).not.toHaveBeenCalled();
  });
});
