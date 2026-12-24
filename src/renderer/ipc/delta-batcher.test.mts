import { describe, expect, it } from "vitest";
import type { AgentEvent } from "#shared/domain/agent.mts";
import type { BlockId, TurnId } from "#shared/domain/brand.mts";
import { createDeltaBatcher, createFrameScheduler } from "./delta-batcher.mts";

const delta = (blockId: string, text: string, type: "text.delta" | "thinking.delta" = "text.delta"): AgentEvent => ({
  type,
  turnId: "turn-1" as TurnId,
  blockId: blockId as BlockId,
  text,
});

const setup = () => {
  const delivered: (readonly AgentEvent[])[] = [];
  const frames: (() => void)[] = [];
  const batcher = createDeltaBatcher(
    (events) => void delivered.push(events),
    (callback) => void frames.push(callback),
  );
  return { batcher, delivered, runFrame: () => frames.shift()?.(), frames };
};

describe("createDeltaBatcher", () => {
  it("같은 블록 조각은 프레임당 한 번 합쳐 전달", () => {
    const { batcher, delivered, runFrame, frames } = setup();
    batcher.push(delta("a", "안"));
    batcher.push(delta("a", "녕"));
    batcher.push(delta("a", "하세요"));
    expect(delivered).toEqual([]);
    expect(frames).toHaveLength(1);
    runFrame();
    expect(delivered).toEqual([[delta("a", "안녕하세요")]]);
  });

  it("thinking 조각을 합치면 시각은 마지막 조각의 것 (끝 시각이 늦어지지 않게)", () => {
    const { batcher, delivered, runFrame } = setup();
    batcher.push({ ...delta("a", "생", "thinking.delta"), at: 10 } as AgentEvent);
    batcher.push({ ...delta("a", "각", "thinking.delta"), at: 25 } as AgentEvent);
    runFrame();
    expect(delivered).toEqual([[{ ...delta("a", "생각", "thinking.delta"), at: 25 }]]);
  });

  it("블록이 바뀌면 따로, 종류가 다르면 따로", () => {
    const { batcher, delivered, runFrame } = setup();
    batcher.push(delta("a", "1", "thinking.delta"));
    batcher.push(delta("b", "2"));
    batcher.push(delta("b", "3"));
    runFrame();
    expect(delivered[0]).toEqual([delta("a", "1", "thinking.delta"), delta("b", "23")]);
  });

  it("delta가 아닌 이벤트는 쌓인 조각을 먼저 내보내고 바로 전달 (순서 유지)", () => {
    const { batcher, delivered } = setup();
    batcher.push(delta("a", "텍스트"));
    const end: AgentEvent = { type: "status", text: null };
    batcher.push(end);
    expect(delivered).toEqual([[delta("a", "텍스트")], [end]]);
  });

  it("시각 없는 조각이 뒤에 와도 마지막으로 받은 시각을 유지", () => {
    const { batcher, delivered, runFrame } = setup();
    batcher.push({ ...delta("a", "생", "thinking.delta"), at: 10 } as AgentEvent);
    batcher.push({ ...delta("a", "각", "thinking.delta"), at: 25 } as AgentEvent);
    batcher.push(delta("a", "중", "thinking.delta"));
    runFrame();
    expect(delivered).toEqual([[{ ...delta("a", "생각중", "thinking.delta"), at: 25 }]]);
  });

  // 최악: 블록이 번갈아 묶음 수가 조각 수만큼 (예전 전개 복사는 묶음 수 × 조각 수로 수 초 걸림)
  it("블록이 번갈아 오는 조각 4만 개도 입력 크기에 선형으로 합침", () => {
    const { batcher, delivered, runFrame } = setup();
    const blocks = [...Array(40_000).keys()].map((index) => (index % 2 === 0 ? "a" : "b"));
    blocks.forEach((blockId) => batcher.push(delta(blockId, "x")));
    const started = performance.now();
    runFrame();
    expect(performance.now() - started).toBeLessThan(300);
    expect(delivered).toEqual([blocks.map((blockId) => delta(blockId, "x"))]);
  });

  it("같은 블록 조각 5만 개는 하나로", () => {
    const { batcher, delivered, runFrame } = setup();
    [...Array(50_000).keys()].forEach(() => batcher.push(delta("a", "x")));
    runFrame();
    expect(delivered).toEqual([[delta("a", "x".repeat(50_000))]]);
  });
});

describe("createFrameScheduler", () => {
  const setupScheduler = () => {
    const frames = new Map<number, () => void>();
    const timers = new Map<number, () => void>();
    const ids = { next: 1 };
    const schedule = createFrameScheduler({
      requestFrame: (callback) => (frames.set(ids.next, callback), ids.next++),
      cancelFrame: (id) => void frames.delete(id),
      setTimer: (callback) => (timers.set(ids.next, callback), ids.next++),
      clearTimer: (id) => void timers.delete(id),
    });
    const fire = (map: Map<number, () => void>): void => [...map.values()].forEach((callback) => callback());
    return { schedule, frames, timers, fireFrames: () => fire(frames), fireTimers: () => fire(timers) };
  };

  it("보이는 창: 다음 프레임에 한 번 실행하고 대기 타이머를 지움", () => {
    const { schedule, timers, fireFrames, fireTimers } = setupScheduler();
    const calls: string[] = [];
    schedule(() => calls.push("flush"));
    fireFrames();
    fireTimers();
    expect(calls).toEqual(["flush"]);
    expect(timers.size).toBe(0);
  });

  it("가려진 창(프레임 멈춤): 타이머로 실행하고 프레임 예약을 취소", () => {
    const { schedule, frames, fireFrames, fireTimers } = setupScheduler();
    const calls: string[] = [];
    schedule(() => calls.push("flush"));
    fireTimers();
    fireFrames();
    expect(calls).toEqual(["flush"]);
    expect(frames.size).toBe(0);
  });
});
