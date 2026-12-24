import { describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { gatedSendWith } from "./use-turn-gate.mts";

describe("gatedSendWith (설계 8.1)", () => {
  it("한도가 차서 기다리는 중에 또 보내면 덮어쓰지 않고 뒤에 붙임 (리뷰 요청 두 개)", async () => {
    const queue = createStore(() => ({ pending: [] as readonly { text: string; attachments: readonly never[] }[] }));
    const send = vi.fn(async () => undefined);
    const requestTurn = vi.fn(async () => false);
    const gated = gatedSendWith({ queue, send, direct: () => false, requestTurn });
    await gated("/code-review 1");
    await gated("/code-review:code-review 1");
    expect(send).not.toHaveBeenCalled();
    // 이미 기다리면 차례를 다시 묻지 않음
    expect(requestTurn).toHaveBeenCalledTimes(1);
    expect(queue.getState().pending.map((message) => message.text)).toEqual([
      "/code-review 1",
      "/code-review:code-review 1",
    ]);
  });

  it("차례를 받으면 바로 보냄", async () => {
    const queue = createStore(() => ({ pending: [] }));
    const send = vi.fn(async () => undefined);
    await gatedSendWith({ queue, send, direct: () => false, requestTurn: async () => true })("a");
    expect(send).toHaveBeenCalledWith("a", []);
  });
});
