import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { UserMessageInput } from "#shared/domain/agent.mts";

type Queued = { readonly input: UserMessageInput; readonly message: SDKUserMessage };

// 사용자 입력 → SDK 사용자 메시지 (이미지 블록 먼저, 텍스트 다음)
export const toSdkUserMessage = (input: UserMessageInput, uuid: string): SDKUserMessage => ({
  type: "user",
  parent_tool_use_id: null,
  uuid: uuid as NonNullable<SDKUserMessage["uuid"]>,
  message: {
    role: "user",
    content: [
      ...(input.images ?? []).map((image) => ({
        type: "image" as const,
        source: { type: "base64" as const, media_type: image.mediaType, data: image.data },
      })),
      { type: "text" as const, text: input.text },
    ],
  },
});

export type InputQueue = {
  readonly iterable: AsyncIterable<SDKUserMessage>;
  readonly push: (input: UserMessageInput, uuid: string) => void;
  // 아직 SDK가 가져가지 않은 메시지 회수 (세션 전환 시)
  readonly drain: () => readonly UserMessageInput[];
  readonly close: () => void;
};

/**
 * 스트리밍 입력 큐: SDK가 next()로 가져갈 때까지 보관
 */
export const createInputQueue = (): InputQueue => {
  const queue: Queued[] = [];
  const waiters: ((result: IteratorResult<SDKUserMessage>) => void)[] = [];
  const state = { closed: false };
  const finish = (): void => waiters.splice(0).forEach((resolve) => resolve({ value: undefined, done: true }));
  return {
    iterable: {
      [Symbol.asyncIterator]: () => ({
        next: () =>
          new Promise<IteratorResult<SDKUserMessage>>((resolve) => {
            const item = queue.shift();
            item
              ? resolve({ value: item.message, done: false })
              : state.closed
                ? resolve({ value: undefined, done: true })
                : waiters.push(resolve);
          }),
        return: async () => {
          state.closed = true;
          finish();
          return { value: undefined, done: true };
        },
      }),
    },
    push: (input, uuid) => {
      const message = toSdkUserMessage(input, uuid);
      const waiter = state.closed ? undefined : waiters.shift();
      waiter ? waiter({ value: message, done: false }) : state.closed || queue.push({ input, message });
    },
    drain: () => queue.splice(0).map((item) => item.input),
    close: () => {
      state.closed = true;
      finish();
    },
  };
};
