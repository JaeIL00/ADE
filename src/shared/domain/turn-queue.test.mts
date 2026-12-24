import { describe, expect, it } from "vitest";
import { EMPTY_QUEUE, RESERVATION_MS, drainQueue, leaveQueue, positionOf, requestTurn } from "./turn-queue.mts";

const running = (...ids: string[]): ReadonlySet<string> => new Set(ids);

describe("requestTurn", () => {
  it("한도 안이면 바로 차례 (자리 예약)", () => {
    const result = requestTurn(EMPTY_QUEUE, "a", running("b"), 2, 0);
    expect(result.granted).toBe(true);
    expect(result.queue.reserved).toEqual({ a: 0 });
  });

  it("넘치면 차례 대기, 순번", () => {
    const first = requestTurn(EMPTY_QUEUE, "c", running("a", "b"), 2, 0);
    const second = requestTurn(first.queue, "d", running("a", "b"), 2, 0);
    expect([first.granted, first.position, second.position]).toEqual([false, 1, 2]);
    expect(positionOf(second.queue, "d")).toBe(2);
  });

  it("예약도 자리를 차지하고, 오래된 예약은 돌려받음", () => {
    const reserved = requestTurn(EMPTY_QUEUE, "a", running(), 1, 0).queue;
    expect(requestTurn(reserved, "b", running(), 1, 1000).granted).toBe(false);
    expect(requestTurn(reserved, "b", running(), 1, RESERVATION_MS + 1).granted).toBe(true);
  });

  it("[지금 시작]은 한도를 무시", () => {
    expect(requestTurn(EMPTY_QUEUE, "c", running("a", "b"), 2, 0, true).granted).toBe(true);
  });

  it("자기 자신은 세지 않음 (이미 응답 중이면 이어서 보냄)", () => {
    expect(requestTurn(EMPTY_QUEUE, "a", running("a"), 1, 0).granted).toBe(true);
  });
});

describe("drainQueue", () => {
  it("응답이 끝나면 먼저 온 순서로 빈자리만큼", () => {
    const queue = { waiting: ["c", "d"], reserved: {} };
    const result = drainQueue(queue, running("a"), 2, 0);
    expect(result.granted).toEqual(["c"]);
    expect(result.queue.waiting).toEqual(["d"]);
    expect(result.queue.reserved).toEqual({ c: 0 });
  });

  it("응답이 시작되면 예약을 지움", () => {
    expect(drainQueue({ waiting: [], reserved: { a: 0 } }, running("a"), 2, 1).queue.reserved).toEqual({});
  });

  it("기다리기 취소", () => {
    expect(leaveQueue({ waiting: ["a", "b"], reserved: {} }, "a").waiting).toEqual(["b"]);
  });
});
