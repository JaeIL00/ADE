import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEventHub, createOrphanReaper } from "./host.mts";

const fakeServer = () => ({ emit: vi.fn() });

describe("createEventHub", () => {
  it("연결 수가 바뀔 때마다 알림 (모든 Renderer 포트가 닫혔는지 알 수 있게)", () => {
    const counts: number[] = [];
    const hub = createEventHub<string>({ onCountChange: (count) => counts.push(count) });
    const detachA = hub.attach(fakeServer());
    const detachB = hub.attach(fakeServer());
    detachA();
    detachB();
    expect(counts).toEqual([1, 2, 1, 0]);
  });
});

describe("createOrphanReaper", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = (ids: string[]) => {
    const killed: string[] = [];
    const reaper = createOrphanReaper(
      30_000,
      () => [...ids],
      (id) => void killed.push(id),
    );
    return { reaper, killed };
  };

  it("모든 화면이 떠난 뒤 다시 연결되면(새로고침) 그때 있던 셸은 바로 정리 (새 화면은 그 셸을 모름)", () => {
    const ids = ["a", "b"];
    const { reaper, killed } = setup(ids);
    reaper.count(1);
    reaper.count(0);
    ids.push("c");
    reaper.count(1);
    expect(killed).toEqual(["a", "b"]);
  });

  it("아무도 다시 연결하지 않으면 유예 뒤 정리", async () => {
    const { reaper, killed } = setup(["a"]);
    reaper.count(1);
    reaper.count(0);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(killed).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(killed).toEqual(["a"]);
  });

  it("한 번 정리한 셸은 다시 정리하지 않음, 화면이 남아 있는 동안은 아무것도 안 함", async () => {
    const { reaper, killed } = setup(["a"]);
    reaper.count(1);
    reaper.count(2);
    reaper.count(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(killed).toEqual([]);
    reaper.count(0);
    reaper.count(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(killed).toEqual(["a"]);
  });

  it("처음 연결되기 전의 0개는 세지 않음 (Host가 막 뜬 상태)", async () => {
    const { reaper, killed } = setup(["a"]);
    reaper.count(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(killed).toEqual([]);
  });
});
