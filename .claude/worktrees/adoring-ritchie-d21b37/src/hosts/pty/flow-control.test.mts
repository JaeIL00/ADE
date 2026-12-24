import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFlowControl } from "./flow-control.mts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const setup = () => {
  const calls: string[] = [];
  const flow = createFlowControl({
    pause: () => void calls.push("pause"),
    resume: () => void calls.push("resume"),
    highChars: 100,
    lowChars: 20,
    stallMs: 1_000,
  });
  return { calls, flow };
};

// 출력이 화면 처리보다 빠르면 셸을 잠시 멈춰, 밀린 출력 때문에 ⌃C가 늦게 듣거나 메모리가 쌓이지 않게 (감사 14번)
describe("createFlowControl", () => {
  it("확인받지 못한 출력이 상한을 넘으면 멈추고, 하한 아래로 내려가면 다시 흐름", () => {
    const { calls, flow } = setup();
    flow.sent(60);
    expect(calls).toEqual([]);
    flow.sent(60);
    expect(calls).toEqual(["pause"]);
    flow.sent(10);
    expect(calls).toEqual(["pause"]);
    flow.acked(100);
    // 남은 30 > 하한 20
    expect(calls).toEqual(["pause"]);
    flow.acked(15);
    expect(calls).toEqual(["pause", "resume"]);
  });

  it("멈춘 뒤 확인이 오지 않으면(화면이 사라짐·다시 불러옴) 일정 시간 뒤 스스로 풀림", () => {
    const { calls, flow } = setup();
    flow.sent(150);
    expect(calls).toEqual(["pause"]);
    vi.advanceTimersByTime(999);
    expect(calls).toEqual(["pause"]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual(["pause", "resume"]);
    // 밀린 수를 비웠으므로 다시 상한까지는 멈추지 않음
    flow.sent(60);
    expect(calls).toEqual(["pause", "resume"]);
  });

  it("확인이 계속 오면 스스로 풀리는 타이머는 다시 시작", () => {
    const { calls, flow } = setup();
    flow.sent(150);
    vi.advanceTimersByTime(800);
    flow.acked(10);
    vi.advanceTimersByTime(800);
    expect(calls).toEqual(["pause"]);
    vi.advanceTimersByTime(200);
    expect(calls).toEqual(["pause", "resume"]);
  });

  it("보낸 것보다 많이 확인해도 음수가 되지 않고, 정리 뒤에는 타이머가 돌지 않음", () => {
    const { calls, flow } = setup();
    flow.acked(500);
    flow.sent(99);
    expect(calls).toEqual([]);
    flow.sent(1);
    flow.sent(1);
    expect(calls).toEqual(["pause"]);
    flow.dispose();
    vi.advanceTimersByTime(5_000);
    expect(calls).toEqual(["pause"]);
  });
});
