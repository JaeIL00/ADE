// S15b (bypassPermissions): AskUserQuestion 답변 왕복(canUseTool updatedInput.answers) + TaskCreate/TaskUpdate 메시지 형태 + 백그라운드 Bash/Agent task_* 메시지
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CanUseTool, query } from "@anthropic-ai/claude-agent-sdk";
import { claudePath, cleanEnv } from "./lib/env.mts";
import { createRecorder } from "./lib/record.mts";
import { createInput } from "./lib/session.mts";

const cwd = await mkdtemp(join(tmpdir(), "s15b-"));
const record = createRecorder(join("spikes", ".recordings", "s15-bypass.jsonl"));
const input = createInput();
const log: string[] = [];

const canUseTool: CanUseTool = async (tool, toolInput) => {
  log.push(`canUseTool ${tool} ${JSON.stringify(toolInput).slice(0, 400)}`);
  if (tool === "AskUserQuestion") {
    const questions = (toolInput["questions"] as { question: string; options: { label: string }[] }[]) ?? [];
    const answers = Object.fromEntries(questions.map((q) => [q.question, q.options[1]?.label ?? q.options[0]?.label ?? ""]));
    return { behavior: "allow", updatedInput: { ...toolInput, answers } };
  }
  return { behavior: "allow" };
};

const q = query({
  prompt: input.iterable,
  options: {
    cwd,
    model: "haiku",
    settingSources: [],
    pathToClaudeCodeExecutable: claudePath,
    env: cleanEnv(),
    persistSession: false,
    canUseTool,
    permissionMode: "bypassPermissions", allowDangerouslySkipPermissions: true,
    includePartialMessages: false,
    agentProgressSummaries: true,
  },
});
input.send("Use AskUserQuestion once: question 'Which color should I use?' header 'Color', options Red and Blue. Then reply with the chosen color only.");
const results: string[] = [];
const kinds: string[] = [];
for await (const message of q) {
  await record(message);
  const m = message as any;
  kinds.push(m.type === "system" ? `system/${m.subtype}` : m.type);
  m.type === "result" && results.push(`${m.subtype} result=${String(m.result ?? "").slice(0, 300)}`);
  // 자동 턴(백그라운드 완료)까지 받으려고 두 번째 결과에서 닫음
  m.type === "result" && results.length >= 1 && input.close();
}
console.log(JSON.stringify({ log, results, kinds: [...new Set(kinds)] }, null, 1));
