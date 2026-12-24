// 스트리밍 입력 세션 도우미: 사용자 메시지를 보내고 result까지 기다릴 수 있게
import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

export const createInput = () => {
  const queue: SDKUserMessage[] = [];
  const waiters: ((value: IteratorResult<SDKUserMessage>) => void)[] = [];
  const state = { closed: false };
  const iterable: AsyncIterable<SDKUserMessage> = {
    [Symbol.asyncIterator]: () => ({
      next: () =>
        new Promise((resolve) => {
          const item = queue.shift();
          item ? resolve({ value: item, done: false }) : state.closed ? resolve({ value: undefined, done: true }) : waiters.push(resolve);
        }),
    }),
  };
  const send = (text: string, uuid?: string): void => {
    const message: SDKUserMessage = {
      type: "user",
      message: { role: "user", content: text },
      parent_tool_use_id: null,
      ...(uuid ? { uuid: uuid as SDKUserMessage["uuid"] } : {}),
    };
    const waiter = waiters.shift();
    waiter ? waiter({ value: message, done: false }) : queue.push(message);
  };
  const close = (): void => {
    state.closed = true;
    waiters.splice(0).forEach((waiter) => waiter({ value: undefined, done: true }));
  };
  return { iterable, send, close };
};
