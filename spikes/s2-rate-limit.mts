// S2: rate_limit_event 형태·빈도 (3턴 대화)
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { claudePath, cleanEnv } from "./lib/env.mts";
import { createRecorder } from "./lib/record.mts";
import { createInput } from "./lib/session.mts";

const cwd = await mkdtemp(join(tmpdir(), "s2-"));
const record = createRecorder(join("spikes", ".recordings", "s2-rate-limit.jsonl"));
const input = createInput();
const prompts = [
  "Explain in about 150 words how TCP congestion control works.",
  "Now compare it with QUIC in about 150 words.",
  "Summarize both in three bullet points.",
];
const q = query({ prompt: input.iterable, options: { cwd, model: "haiku", tools: [], settingSources: [], persistSession: false, pathToClaudeCodeExecutable: claudePath, env: cleanEnv() } });
const events: unknown[] = [];
const turns = { done: 0 };
input.send(prompts[0] as string);
for await (const m of q) {
  await record(m);
  const x = m as any;
  x.type === "rate_limit_event" && events.push({ turn: turns.done + 1, ...x.rate_limit_info });
  if (x.type === "result") {
    turns.done += 1;
    const next = prompts[turns.done];
    next ? input.send(next) : input.close();
  }
}
console.log(JSON.stringify({ count: events.length, events }, null, 1));
