// S6: 파일 체크포인트 되감기 (코드: rewindFiles, 대화: resume + resumeSessionAt)
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { claudePath, cleanEnv } from "./lib/env.mts";
import { createRecorder } from "./lib/record.mts";
import { createInput } from "./lib/session.mts";

const cwd = await mkdtemp(join(tmpdir(), "s6-"));
const file = join(cwd, "note.txt");
await writeFile(file, "v0\n");
const record = createRecorder(join("spikes", ".recordings", "s6-rewind.jsonl"));
const base = { cwd, model: "haiku", settingSources: [] as never[], pathToClaudeCodeExecutable: claudePath, env: cleanEnv(), permissionMode: "acceptEdits" as const };

const input = createInput();
const q = query({ prompt: input.iterable, options: { ...base, enableFileCheckpointing: true } });
const ids = [randomUUID(), randomUUID(), randomUUID()];
const turnEnds: { sessionId: string; lastAssistant: string | null }[] = [];
const iterator = q[Symbol.asyncIterator]();
const state: { session: string; lastAssistant: string | null } = { session: "", lastAssistant: null };
// 한 턴: result까지 읽기
const runTurn = async (text: string, uuid: string) => {
  input.send(text, uuid);
  for (;;) {
    const { value, done } = await iterator.next();
    if (done) return;
    await record(value);
    const m = value as any;
    m.session_id && (state.session = m.session_id);
    m.type === "assistant" && (state.lastAssistant = m.uuid);
    if (m.type === "result") {
      turnEnds.push({ sessionId: state.session, lastAssistant: state.lastAssistant });
      return;
    }
  }
};
const contents: string[] = [];
for (const [index, uuid] of ids.entries()) {
  await runTurn(`Overwrite note.txt so its entire content is exactly: v${index + 1}\nUse the Write tool. Then reply "ok".`, uuid);
  contents.push((await readFile(file, "utf8")).trim());
}
const dry = await q.rewindFiles(ids[1] as string, { dryRun: true }).catch((e) => ({ error: String(e) }));
const real = await q.rewindFiles(ids[1] as string).catch((e) => ({ error: String(e) }));
const afterRewind = (await readFile(file, "utf8")).trim();
input.close();
await iterator.return?.();

// 대화 되감기: 1번째 턴의 마지막 assistant 메시지에서 이어서 묻기
const resumeAt = turnEnds[0]?.lastAssistant ?? undefined;
const answers: string[] = [];
const q2 = query({
  prompt: "Without using tools: what exact content did you write to note.txt most recently? Reply with only that content.",
  options: { ...base, resume: state.session, ...(resumeAt ? { resumeSessionAt: resumeAt } : {}), maxTurns: 1, tools: [] },
});
try {
  for await (const message of q2) {
    await record(message);
    (message as any).type === "result" && answers.push(String((message as any).result));
  }
} catch (error) {
  answers.push(`throw: ${String(error).slice(0, 200)}`);
}
console.log(JSON.stringify({ contents, dry, real, afterRewind, resumeAt, answers }, null, 1));
