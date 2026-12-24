import { describe, expect, it } from "vitest";
import type { AgentEvent } from "#shared/domain/agent.mts";
import type { BlockId, TurnId } from "#shared/domain/brand.mts";
import { createDeltaBatcher } from "./delta-batcher.mts";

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
});
