import { describe, expect, it } from "vitest";
import { createInputQueue, toSdkUserMessage } from "./input-queue.mts";

describe("createInputQueue", () => {
  it("기다리던 next()에 바로 전달, 보관된 메시지는 순서대로", async () => {
    const queue = createInputQueue();
    const iterator = queue.iterable[Symbol.asyncIterator]();
    const first = iterator.next();
    queue.push({ text: "a" }, "u1");
    queue.push({ text: "b" }, "u2");
    expect((await first).value?.uuid).toBe("u1");
    expect((await iterator.next()).value?.uuid).toBe("u2");
  });

  it("drain은 아직 가져가지 않은 입력을 회수, close 후에는 done", async () => {
    const queue = createInputQueue();
    queue.push({ text: "a" }, "u1");
    queue.push({ text: "b" }, "u2");
    expect(queue.drain()).toEqual([{ text: "a" }, { text: "b" }]);
    queue.close();
    expect(await queue.iterable[Symbol.asyncIterator]().next()).toEqual({ value: undefined, done: true });
  });

  it("이미지 블록 먼저, 텍스트 다음 (M0-S3)", () => {
    const message = toSdkUserMessage({ text: "무엇이 보여?", images: [{ mediaType: "image/png", data: "AAA" }] }, "u");
    expect(message.message.content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: "AAA" } },
      { type: "text", text: "무엇이 보여?" },
    ]);
  });
});
