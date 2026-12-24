import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { forEachAsync } from "./async-iter.mts";

// 테스트 안에서 GC를 직접 실행 (vitest 워커는 --expose-gc 없이 뜸)
setFlagsFromString("--expose-gc");
const collect = runInNewContext("gc") as () => void;

const iteratorOf = <T,>(items: readonly T[]): AsyncIterator<T> => items.values() as unknown as AsyncIterator<T>;

// 0..count-1을 하나씩 내는 비동기 반복자
const counter = (count: number): AsyncIterator<number> => {
  const state = { next: 0 };
  return {
    next: async () => (state.next < count ? { value: state.next++, done: false } : { value: undefined, done: true }),
  };
};

describe("forEachAsync", () => {
  it("순서대로 모두 전달하고 끝나면 완료", async () => {
    const seen: number[] = [];
    await forEachAsync(counter(5), (item) => seen.push(item));
    expect(seen).toEqual([0, 1, 2, 3, 4]);
  });

  it("동기 반복자 결과(프라미스가 아닌 next)도 처리", async () => {
    const seen: string[] = [];
    await forEachAsync(iteratorOf(["a", "b"]), (item) => seen.push(item));
    expect(seen).toEqual(["a", "b"]);
  });

  it("반복자가 던지면 거부하고 그 뒤는 읽지 않음", async () => {
    const calls = { value: 0 };
    const failing: AsyncIterator<number> = {
      next: async () => {
        calls.value += 1;
        return calls.value === 3 ? Promise.reject(new Error("끊김")) : { value: calls.value, done: false };
      },
    };
    await expect(forEachAsync(failing, () => undefined)).rejects.toThrow("끊김");
    expect(calls.value).toBe(3);
  });

  it("처리 함수가 던지면 거부", async () => {
    await expect(
      forEachAsync(counter(3), (item) => {
        if (item === 1) throw new Error("처리 실패");
      }),
    ).rejects.toThrow("처리 실패");
  });

  // 재귀 호출의 프라미스를 반환하던 구현은 항목마다 체인이 하나씩 남았음 (20만 건에 약 19MB, 감사 4번)
  it("항목 수만큼 메모리가 쌓이지 않음", async () => {
    const count = 200_000;
    const heap = { before: 0, atEnd: 0 };
    collect();
    heap.before = process.memoryUsage().heapUsed;
    const sample = (): void => {
      collect();
      heap.atEnd = process.memoryUsage().heapUsed;
    };
    await forEachAsync(counter(count), (item) => {
      item === count - 1 && sample();
    });
    expect(heap.atEnd - heap.before).toBeLessThan(6 * 1024 * 1024);
  });
});
