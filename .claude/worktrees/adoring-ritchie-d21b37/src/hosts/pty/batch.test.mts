import { afterEach, describe, expect, it, vi } from "vitest";
import { createBatcher } from "./batch.mts";

describe("createBatcher", () => {
  afterEach(() => vi.useRealTimers());

  it("간격 안의 출력을 터미널별로 합쳐 한 번에 보낸다", () => {
    vi.useFakeTimers();
    const sent: [string, string][] = [];
    const batcher = createBatcher(16, (key, data) => void sent.push([key, data]));
    batcher.push("t1", "a");
    batcher.push("t1", "b");
    batcher.push("t2", "x");
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(16);
    expect(sent).toEqual([
      ["t1", "ab"],
      ["t2", "x"],
    ]);
  });

  it("보낸 뒤 새 출력은 다음 간격에 보낸다", () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    const batcher = createBatcher(16, (_key, data) => void sent.push(data));
    batcher.push("t1", "a");
    vi.advanceTimersByTime(16);
    batcher.push("t1", "b");
    vi.advanceTimersByTime(15);
    expect(sent).toEqual(["a"]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual(["a", "b"]);
  });

  it("flush(key)는 남은 출력을 즉시 보낸다 (종료 직전 출력 유실 방지)", () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    const batcher = createBatcher(16, (_key, data) => void sent.push(data));
    batcher.push("t1", "tail");
    batcher.flush("t1");
    expect(sent).toEqual(["tail"]);
    vi.advanceTimersByTime(16);
    expect(sent).toEqual(["tail"]);
  });
});
