// S15: AskUserQuestion 답변 왕복(canUseTool updatedInput.answers) + TaskCreate/TaskUpdate 메시지 형태 + 백그라운드 Bash/Agent task_* 메시지
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CanUseTool, query } from "@anthropic-ai/claude-agent-sdk";
import { claudePath, cleanEnv } from "./lib/env.mts";
import { createRecorder } from "./lib/record.mts";
import { createInput } from "./lib/session.mts";

const cwd = await mkdtemp(join(tmpdir(), "s15-"));
const record = createRecorder(join("spikes", ".recordings", "s15-hitl-tasks.jsonl"));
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
    permissionMode: "default",
    includePartialMessages: false,
    agentProgressSummaries: true,
  },
});
input.send(
  [
    "Do these steps in order, using tools exactly as described:",
    "1. Create two tasks with TaskCreate (subjects: 'Pick a color', 'Write color file').",
    "2. Mark task 1 in_progress with TaskUpdate.",
    "3. Use AskUserQuestion with one question 'Which color should I use?' (header 'Color') and options Red, Blue (multiSelect false).",
    "4. Mark task 1 completed. Then run in the background with Bash run_in_background: `sleep 3 && echo done-bg`.",
    "5. Launch one Agent (subagent_type general-purpose, run_in_background true) with prompt 'Reply with the word pong.'",
    "6. Write the chosen color to color.txt, mark task 2 completed, and reply in one sentence naming the color.",
  ].join("\n"),
);
const results: string[] = [];
const kinds: string[] = [];
for await (const message of q) {
  await record(message);
  const m = message as any;
  kinds.push(m.type === "system" ? `system/${m.subtype}` : m.type);
  m.type === "result" && results.push(`${m.subtype} result=${String(m.result ?? "").slice(0, 300)}`);
  // 자동 턴(백그라운드 완료)까지 받으려고 두 번째 결과에서 닫음
  m.type === "result" && results.length >= 2 && input.close();
  m.type === "result" && results.length === 1 && setTimeout(() => input.close(), 40_000);
}
console.log(JSON.stringify({ log, results, kinds: [...new Set(kinds)] }, null, 1));
