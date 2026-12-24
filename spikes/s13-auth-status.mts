// S13: 미로그인 상태 판별 (빈 CLAUDE_CONFIG_DIR로 격리, 실제 로그인은 건드리지 않음)
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { claudePath, cleanEnv } from "./lib/env.mts";
import { createRecorder } from "./lib/record.mts";

const configDir = await mkdtemp(join(tmpdir(), "s13-config-"));
const cwd = await mkdtemp(join(tmpdir(), "s13-"));
const record = createRecorder(join("spikes", ".recordings", "s13-logged-out.jsonl"));
const env = { ...cleanEnv(), CLAUDE_CONFIG_DIR: configDir };
const q = query({
  prompt: "hi",
  options: { cwd, model: "haiku", maxTurns: 1, settingSources: [], persistSession: false, pathToClaudeCodeExecutable: claudePath, env },
});
const account = await Promise.race([
  q.accountInfo().catch((error) => ({ error: String(error).slice(0, 300) })),
  new Promise((r) => setTimeout(() => r({ timeout: true }), 20_000)),
]);
const messages: string[] = [];
const thrown: { error?: string } = {};
try {
  for await (const message of q) {
    await record(message);
    const m = message as any;
    messages.push(`${m.type}/${m.subtype ?? ""} ${m.type === "result" ? JSON.stringify({ is_error: m.is_error, result: m.result, api_error_status: m.api_error_status, terminal_reason: m.terminal_reason }).slice(0, 300) : m.type === "assistant" ? JSON.stringify(m.message?.content ?? m.error).slice(0, 300) : m.type === "system" && m.subtype === "init" ? `apiKeySource=${m.apiKeySource}` : ""}`);
  }
} catch (error) {
  thrown.error = String(error).slice(0, 300);
}
console.log(JSON.stringify({ account, messages, thrown }, null, 1));
