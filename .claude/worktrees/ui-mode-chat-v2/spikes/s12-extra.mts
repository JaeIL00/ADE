// S12 보강 녹화: adaptive thinking + TodoWrite + 서브에이전트(Task)
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { claudePath, cleanEnv } from "./lib/env.mts";
import { createRecorder } from "./lib/record.mts";

const cwd = await mkdtemp(join(tmpdir(), "s12-"));
await writeFile(join(cwd, "a.ts"), "export const a = 1;\n");
await writeFile(join(cwd, "b.ts"), "export const b = 2;\n");
const record = createRecorder(join("spikes", ".recordings", "s12-agent-todo.jsonl"));
const kinds = new Map<string, number>();
for await (const m of query({
  prompt: "First use TodoWrite to create a 2-item plan. Then use the Agent tool with the general-purpose subagent to list the .ts files in the current directory. Finally mark the todos complete and reply with the file names.",
  options: { cwd, model: "sonnet", effort: "low", thinking: { type: "adaptive" }, settingSources: [], persistSession: false, pathToClaudeCodeExecutable: claudePath, env: cleanEnv(), includePartialMessages: false, canUseTool: async () => ({ behavior: "allow" }), agentProgressSummaries: true } as never,
})) {
  await record(m);
  const x = m as any;
  const key = x.type === "assistant" ? `assistant:${x.message.content.map((c: any) => c.type === "tool_use" ? c.name : c.type).join("+")}${x.parent_tool_use_id ? " (sub)" : ""}` : `${x.type}/${x.subtype ?? ""}`;
  kinds.set(key, (kinds.get(key) ?? 0) + 1);
}
console.log(JSON.stringify(Object.fromEntries(kinds), null, 1));
