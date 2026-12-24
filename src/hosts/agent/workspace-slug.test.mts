import { describe, expect, it, vi } from "vitest";
import { generateSlug } from "./workspace-slug.mts";

const queryOf = (messages: readonly unknown[]) => (): AsyncIterable<unknown> => ({
  [Symbol.asyncIterator]: () => {
    const queue = [...messages];
    return {
      next: async () => (queue.length > 0 ? { value: queue.shift(), done: false } : { value: undefined, done: true }),
    };
  },
});

const deps = (messages: readonly unknown[]) => ({
  query: queryOf(messages),
  cliPath: async () => null,
  env: {},
});

describe("generateSlug", () => {
  it("구조화 출력을 slug 규칙으로 다듬음", async () => {
    expect(
      await generateSlug(deps([{ type: "result", structured_output: { slug: "Fix Login Token" } }]), "/r", "로그인"),
    ).toBe("fix-login-token");
  });

  it("출력이 없으면 null", async () => {
    expect(await generateSlug(deps([{ type: "result", is_error: true }]), "/r", "x")).toBeNull();
  });

  it("스트림이 실패해도 일회성 CLI를 close()로 정리", async () => {
    const close = vi.fn();
    const query = () => ({
      [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new Error("CLI 종료")) }),
      close,
    });
    expect(await generateSlug({ query, cliPath: async () => null, env: {} }, "/r", "x")).toBeNull();
    expect(close).toHaveBeenCalled();
  });
});
