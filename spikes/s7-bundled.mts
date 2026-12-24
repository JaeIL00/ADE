// S7: SDK 번들 바이너리(pathToClaudeCodeExecutable 없음)로 인증되는가, 키체인 확인 창이 뜨는가
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { cleanEnv } from "./lib/env.mts";
import { createRecorder } from "./lib/record.mts";

const cwd = await mkdtemp(join(tmpdir(), "s7-"));
const record = createRecorder(join("spikes", ".recordings", "s7-bundled.jsonl"));
const started = Date.now();
const out: string[] = [];
const q = query({ prompt: "Reply with one word: ok", options: { cwd, model: "haiku", maxTurns: 1, tools: [], settingSources: [], persistSession: false, env: cleanEnv() } });
const timer = setTimeout(() => {
  out.push("timeout 60s (키체인 창 대기 가능성)");
  void q.interrupt().catch(() => undefined);
}, 60_000);
try {
  for await (const m of q) {
    await record(m);
    const x = m as any;
    x.type === "system" && x.subtype === "init" && out.push(`init version=${x.claude_code_version} apiKeySource=${x.apiKeySource}`);
    x.type === "result" && out.push(`${x.subtype} ${String(x.result).slice(0, 120)}`);
  }
} catch (error) {
  out.push(`throw ${String(error).slice(0, 200)}`);
}
clearTimeout(timer);
console.log(JSON.stringify({ ms: Date.now() - started, out }, null, 1));
