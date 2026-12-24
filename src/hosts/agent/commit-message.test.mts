import { describe, expect, it, vi } from "vitest";
import { type OneShotQuery, generateCommitMessage } from "./commit-message.mts";

const request = {
  cwd: "/p",
  diff: "DIFF",
  stat: "",
  recent: ["[feat] a"],
  model: "haiku",
  rules: "[타입] 한국어 제목",
};

// 메시지 배열을 내보내는 가짜 query, 받은 옵션 기록
const fake = (messages: readonly unknown[]) => {
  const seen: { options: Record<string, unknown> | null; prompt: string } = { options: null, prompt: "" };
  const query: OneShotQuery = ({ prompt, options }) => {
    seen.options = options;
    seen.prompt = prompt;
    const queue = [...messages];
    return {
      [Symbol.asyncIterator]: () => ({
        next: async () => {
          const value = queue.shift();
          return value === undefined ? { value: undefined, done: true } : { value, done: false };
        },
      }),
    };
  };
  return { query, seen };
};

describe("generateCommitMessage", () => {
  it("일회성 옵션(도구 없음·세션 저장 안 함·json_schema), 구조화 출력 파싱", async () => {
    const { query, seen } = fake([
      { type: "assistant" },
      { type: "result", is_error: false, structured_output: { title: "[feat] 로그인", body: "" } },
    ]);
    const result = await generateCommitMessage(
      { query, cliPath: async () => "/bin/claude", env: { PATH: "/bin", ANTHROPIC_API_KEY: "k" } },
      request,
    );
    expect(result).toEqual({ ok: true, value: { title: "[feat] 로그인", body: "" } });
    expect(seen.options).toMatchObject({
      model: "haiku",
      maxTurns: 3,
      tools: [],
      settingSources: [],
      persistSession: false,
      outputFormat: { type: "json_schema" },
      pathToClaudeCodeExecutable: "/bin/claude",
      env: { PATH: "/bin" },
    });
    expect(seen.prompt).toContain("- [feat] a");
  });

  it("JSON 조각이 올 때마다 지금까지의 텍스트를 알린다 (이스케이프·덜 온 본문 포함)", async () => {
    const delta = (partial_json: string) => ({
      type: "stream_event",
      event: { type: "content_block_delta", delta: { type: "input_json_delta", partial_json } },
    });
    const partials: string[] = [];
    const { query, seen } = fake([
      { type: "stream_event", event: { type: "content_block_delta", delta: { type: "thinking_delta" } } },
      delta(""),
      delta('{"title": "[feat]'),
      delta(' 로그인", "body": "첫 줄\\'),
      delta('n둘째 \\"줄\\"'),
      delta('"}'),
      { type: "result", is_error: false, structured_output: { title: "[feat] 로그인", body: '첫 줄\n둘째 "줄"' } },
    ]);
    const result = await generateCommitMessage(
      { query, cliPath: async () => null, env: {}, onPartial: (text) => partials.push(text) },
      request,
    );
    expect(seen.options).toMatchObject({ includePartialMessages: true });
    expect(partials).toEqual([
      "[feat]",
      "[feat] 로그인\n\n첫 줄",
      '[feat] 로그인\n\n첫 줄\n둘째 "줄"',
      '[feat] 로그인\n\n첫 줄\n둘째 "줄"',
    ]);
    expect(result).toMatchObject({ ok: true, value: { title: "[feat] 로그인" } });
  });

  it("구조화 출력이 없으면 원인 + 다음 행동 문구, 예외도 오류 결과로", async () => {
    const empty = await generateCommitMessage(
      {
        query: fake([{ type: "result", is_error: true, result: "Not logged in" }]).query,
        cliPath: async () => null,
        env: {},
      },
      request,
    );
    expect(empty).toMatchObject({ ok: false, error: { message: expect.stringContaining("Not logged in") } });
    const thrown = await generateCommitMessage(
      {
        query: () => ({
          [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new Error("boom")) }),
        }),
        cliPath: async () => null,
        env: {},
      },
      request,
    );
    expect(thrown).toMatchObject({ ok: false, error: { message: expect.stringContaining("boom") } });
  });

  it("끝나거나 실패한 뒤 일회성 CLI를 close()로 정리", async () => {
    const close = vi.fn();
    const query: OneShotQuery = () => ({
      [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new Error("CLI 종료")) }),
      close,
    });
    await generateCommitMessage({ query, cliPath: async () => null, env: {} }, request);
    expect(close).toHaveBeenCalled();
  });
});
