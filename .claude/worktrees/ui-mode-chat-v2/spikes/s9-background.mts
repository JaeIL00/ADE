// S9: 백그라운드 Bash 작업의 시작·출력·종료를 SDK 메시지로 식별할 수 있는가
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { claudePath, cleanEnv } from "./lib/env.mts";
import { createRecorder } from "./lib/record.mts";
import { createInput } from "./lib/session.mts";

const cwd = await mkdtemp(join(tmpdir(), "s9-"));
const record = createRecorder(join("spikes", ".recordings", "s9-background.jsonl"));
const input = createInput();
const q = query({
  prompt: input.iterable,
  options: { cwd, model: "haiku", settingSources: [], persistSession: false, pathToClaudeCodeExecutable: claudePath, env: cleanEnv(), canUseTool: async () => ({ behavior: "allow" }) },
});
input.send("Run `sleep 15 && echo done-bg` using the Bash tool with run_in_background set to true. Do not wait for it. Reply 'started' right away.");
const started = Date.now();
const lines: string[] = [];
const results = { count: 0 };
// 첫 result 후에도 40초 동안 계속 받아 백그라운드 완료 알림을 관찰
const stopAt = { at: Number.POSITIVE_INFINITY };
setTimeout(() => input.close(), 60_000);
for await (const message of q) {
  await record(message);
  const m = message as any;
  if (m.type === "stream_event") continue;
  const detail =
    m.type === "assistant"
      ? m.message.content.map((c: any) => (c.type === "tool_use" ? `tool_use ${c.name} ${JSON.stringify(c.input).slice(0, 120)}` : `${c.type}:${String(c.text ?? "").slice(0, 80)}`)).join(" | ")
      : m.type === "user"
        ? JSON.stringify(m.message.content).slice(0, 200)
        : m.type === "system"
          ? JSON.stringify(Object.fromEntries(Object.entries(m).filter(([k]) => !["uuid", "session_id", "type", "tools", "mcp_servers", "slash_commands", "plugins", "skills", "agents"].includes(k)))).slice(0, 250)
          : m.type === "result"
            ? `${m.subtype} ${String(m.result).slice(0, 100)}`
            : "";
  lines.push(`${Date.now() - started}ms ${m.type}/${m.subtype ?? ""} ${detail}`);
  m.type === "result" && (results.count += 1);
  m.type === "result" && results.count === 1 && (stopAt.at = Date.now() + 40_000);
  Date.now() > stopAt.at && input.close();
}
console.log(lines.join("\n"));
