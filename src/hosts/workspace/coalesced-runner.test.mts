import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCoalescedRunner } from "./coalesced-runner.mts";

// durationMs 걸리는 작업: 호출 순번을 결과로 돌려줌
const fakeTask = (durationMs: number) => {
  const calls: number[] = [];
  const run = (): Promise<number> => {
    calls.push(Date.now());
    const n = calls.length;
    return new Promise((resolve) => setTimeout(() => resolve(n), durationMs));
  };
  return { calls, run };
};

describe("createCoalescedRunner", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });
  afterEach(() => vi.useRealTimers());

  it("쉬고 있으면 바로 실행하고, 같은 틱의 요청은 한 번 실행 결과를 나눠 가짐", async () => {
    const task = fakeTask(40);
    const runner = createCoalescedRunner(task.run);
    const results = Promise.all([runner.request(), runner.request(), runner.request()]);
    await Promise.resolve();
    expect(task.calls).toEqual([0]);
    await vi.advanceTimersByTimeAsync(40);
    expect(await results).toEqual([1, 1, 1]);
  });

  it("실행 중 요청은 진행 중 결과가 아니라 다음 실행 결과를 받음 (실행 뒤 바뀐 상태를 놓치지 않음)", async () => {
    const task = fakeTask(40);
    const runner = createCoalescedRunner(task.run);
    const first = runner.request();
    await vi.advanceTimersByTimeAsync(10);
    const second = Promise.all([runner.request(), runner.request()]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await first).toBe(1);
    expect(await second).toEqual([2, 2]);
    expect(task.calls).toHaveLength(2);
  });

  it("동시에 두 개 이상 실행하지 않음", async () => {
    const active = { now: 0, max: 0 };
    const runner = createCoalescedRunner(async () => {
      active.now += 1;
      active.max = Math.max(active.max, active.now);
      await new Promise((resolve) => setTimeout(resolve, 500));
      active.now -= 1;
    });
    await Array.from({ length: 50 }).reduce<Promise<void>>(async (prev) => {
      await prev;
      void runner.request();
      await vi.advanceTimersByTimeAsync(37);
    }, Promise.resolve());
    await vi.advanceTimersByTimeAsync(10_000);
    expect(active.max).toBe(1);
    expect(active.now).toBe(0);
  });

  it("최소 간격(300ms) 안의 요청은 끝난 뒤 300ms에 한 번 실행", async () => {
    const task = fakeTask(40);
    const runner = createCoalescedRunner(task.run);
    void runner.request();
    await vi.advanceTimersByTimeAsync(100);
    const late = Promise.all([runner.request(), runner.request()]);
    await vi.advanceTimersByTimeAsync(239);
    expect(task.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(task.calls).toEqual([0, 340]);
    await vi.advanceTimersByTimeAsync(40);
    expect(await late).toEqual([2, 2]);
  });

  it("느린 작업은 직전 실행 시간의 2배만큼 쉼 (느린 저장소일수록 덜 자주)", async () => {
    const task = fakeTask(1_000);
    const runner = createCoalescedRunner(task.run);
    void runner.request();
    await vi.advanceTimersByTimeAsync(500);
    void runner.request();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(task.calls).toEqual([0, 3_000]);
  });

  it("오래 쉬었으면 지연 없이 바로 실행", async () => {
    const task = fakeTask(40);
    const runner = createCoalescedRunner(task.run);
    void runner.request();
    await vi.advanceTimersByTimeAsync(5_000);
    void runner.request();
    await Promise.resolve();
    expect(task.calls).toEqual([0, 5_000]);
  });

  it("3초 폭주(10ms마다 요청)에도 실행 횟수는 간격으로 제한되고 마지막 요청 뒤 한 번 더 실행", async () => {
    const task = fakeTask(40);
    const runner = createCoalescedRunner(task.run);
    // async 함수가 Promise를 평탄화하지 않도록 객체로 감쌈
    const { last } = await Array.from({ length: 300 }).reduce<Promise<{ last: Promise<number> }>>(
      async (prev) => {
        await prev;
        const pending = runner.request();
        await vi.advanceTimersByTimeAsync(10);
        return { last: pending };
      },
      Promise.resolve({ last: Promise.resolve(0) }),
    );
    await vi.advanceTimersByTimeAsync(1_000);
    // 실행 1회 = 40ms 실행 + 300ms 쉼 → 3초에 약 9회
    expect(task.calls.length).toBeLessThanOrEqual(10);
    // 마지막 요청(2990ms)보다 늦게 시작한 실행 결과를 받음
    expect(task.calls[(await last) - 1]).toBeGreaterThanOrEqual(2_990);
  });

  it("실패는 그 회차 요청자에게만 전달되고 다음 요청은 다시 실행", async () => {
    const outcomes = [Promise.reject(new Error("boom")), Promise.resolve("ok")];
    outcomes[0]?.catch(() => undefined);
    const run = vi.fn(() => outcomes[run.mock.calls.length - 1] as Promise<string>);
    const runner = createCoalescedRunner(run);
    await expect(runner.request()).rejects.toThrow("boom");
    await vi.advanceTimersByTimeAsync(300);
    await expect(runner.request()).resolves.toBe("ok");
  });
});
