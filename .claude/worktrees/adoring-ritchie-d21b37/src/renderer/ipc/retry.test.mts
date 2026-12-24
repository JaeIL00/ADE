import { describe, expect, it } from "vitest";
import { ipcError } from "#shared/ipc/rpc.mts";
import { err, ok, type Result } from "#shared/result.mts";
import { retryWithBackoff } from "./retry.mts";

const failure = err(ipcError("HOST_UNAVAILABLE", "down"));

// 호출 순서대로 결과를 돌려주는 가짜 연결 함수
const scripted = <T,>(results: readonly Result<T, ReturnType<typeof ipcError>>[]) => {
  const calls = { count: 0 };
  const attempt = async (): Promise<Result<T, ReturnType<typeof ipcError>>> =>
    results[Math.min(calls.count++, results.length - 1)] ?? failure;
  return { attempt, calls };
};

describe("retryWithBackoff", () => {
  it("첫 시도가 성공하면 기다리지 않는다", async () => {
    const waits: number[] = [];
    const { attempt, calls } = scripted([ok(1)]);
    const result = await retryWithBackoff(attempt, [250, 500, 1000], async (ms) => void waits.push(ms));
    expect(result).toEqual(ok(1));
    expect(calls.count).toBe(1);
    expect(waits).toEqual([]);
  });

  it("실패하면 지연 목록 순서대로 기다린 뒤 다시 시도한다", async () => {
    const waits: number[] = [];
    const { attempt, calls } = scripted([failure, failure, ok(2)]);
    const result = await retryWithBackoff(attempt, [250, 500, 1000], async (ms) => void waits.push(ms));
    expect(result).toEqual(ok(2));
    expect(calls.count).toBe(3);
    expect(waits).toEqual([250, 500]);
  });

  it("지연 목록을 다 쓰면 마지막 실패를 반환한다", async () => {
    const waits: number[] = [];
    const { attempt, calls } = scripted([failure]);
    const result = await retryWithBackoff(attempt, [250, 500, 1000], async (ms) => void waits.push(ms));
    expect(result).toEqual(failure);
    expect(calls.count).toBe(4);
    expect(waits).toEqual([250, 500, 1000]);
  });
});
