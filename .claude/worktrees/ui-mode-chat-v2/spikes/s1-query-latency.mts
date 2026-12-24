// S1: 구독 로그인으로 SDK query() 동작 + 첫 text_delta 지연 (SDK vs CLI 직접, 5회씩)
import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { claudePath, cleanEnv } from "./lib/env.mts";
import { createRecorder } from "./lib/record.mts";

const PROMPT = "Reply with exactly one word: hi";
const MODEL = "haiku";
const RUNS = 5;
const cwd = await mkdtemp(join(tmpdir(), "s1-"));

const isTextDelta = (message: any): boolean =>
  message?.type === "stream_event" && message.event?.type === "content_block_delta" && message.event.delta?.type === "text_delta";

const sdkRun = async (index: number) => {
  const record = createRecorder(join("spikes", ".recordings", `s1-sdk-${index}.jsonl`));
  const started = performance.now();
  const state: { first: number | null; error: string | null; init: any } = { first: null, error: null, init: null };
  for await (const message of query({
    prompt: PROMPT,
    options: { cwd, model: MODEL, maxTurns: 1, includePartialMessages: true, pathToClaudeCodeExecutable: claudePath, env: cleanEnv(), persistSession: false },
  })) {
    await record(message);
    state.first ??= isTextDelta(message) ? performance.now() - started : null;
    (message as any).type === "system" && (message as any).subtype === "init" && (state.init = message);
    (message as any).type === "result" && (message as any).is_error && (state.error = JSON.stringify(message).slice(0, 300));
  }
  return { first: state.first, total: performance.now() - started, error: state.error, init: state.init };
};

const cliRun = (index: number) =>
  new Promise<{ first: number | null; total: number }>((resolve) => {
    const record = createRecorder(join("spikes", ".recordings", `s1-cli-${index}.jsonl`));
    const started = performance.now();
    const state: { first: number | null; buffer: string } = { first: null, buffer: "" };
    const child = spawn(claudePath, ["-p", PROMPT, "--model", MODEL, "--max-turns", "1", "--output-format", "stream-json", "--include-partial-messages", "--verbose", "--no-session-persistence"], { cwd, env: cleanEnv(), stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (chunk: Buffer) => {
      const lines = (state.buffer + chunk.toString()).split("\n");
      state.buffer = lines.pop() ?? "";
      lines.filter(Boolean).forEach((line) => {
        const message = JSON.parse(line);
        void record(message);
        state.first ??= isTextDelta(message) ? performance.now() - started : null;
      });
    });
    child.on("exit", () => resolve({ first: state.first, total: performance.now() - started }));
  });

const results: { kind: string; first: number | null; total: number; error?: string | null }[] = [];
const initInfo: any[] = [];
for (const index of Array.from({ length: RUNS }, (_, i) => i)) {
  const sdk = await sdkRun(index);
  initInfo.push(sdk.init);
  results.push({ kind: "sdk", first: sdk.first, total: sdk.total, error: sdk.error });
  results.push({ kind: "cli", ...(await cliRun(index)) });
}
const avg = (kind: string) => {
  const values = results.filter((r) => r.kind === kind && r.first !== null).map((r) => r.first as number);
  return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
};
console.log(JSON.stringify({
  results: results.map((r) => ({ ...r, first: r.first && Math.round(r.first), total: Math.round(r.total) })),
  avgFirstMs: { sdk: avg("sdk"), cli: avg("cli") },
  init: initInfo[0] && { claude_code_version: initInfo[0].claude_code_version, model: initInfo[0].model, apiKeySource: initInfo[0].apiKeySource, permissionMode: initInfo[0].permissionMode, keys: Object.keys(initInfo[0]) },
}, null, 1));
