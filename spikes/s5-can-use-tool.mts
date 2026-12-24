// S5: canUseTool 왕복 (3초 대기 후 허용 / 거부 사유 / 대기 중 interrupt) + S13 accountInfo
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CanUseTool, query } from "@anthropic-ai/claude-agent-sdk";
import { claudePath, cleanEnv } from "./lib/env.mts";
import { createRecorder } from "./lib/record.mts";
import { createInput } from "./lib/session.mts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const run = async (name: string, decide: (ctx: { interrupt: () => Promise<unknown> }) => CanUseTool) => {
  const cwd = await mkdtemp(join(tmpdir(), `s5-${name}-`));
  await writeFile(join(cwd, "a.txt"), "one\n");
  const record = createRecorder(join("spikes", ".recordings", `s5-${name}.jsonl`));
  const input = createInput();
  const log: string[] = [];
  const holder: { q: ReturnType<typeof query> | null } = { q: null };
  const canUseTool = decide({ interrupt: () => holder.q?.interrupt() ?? Promise.resolve() });
  const wrapped: CanUseTool = async (tool, toolInput, options) => {
    log.push(`canUseTool ${tool} title=${options.title ?? ""} display=${options.displayName ?? ""}`);
    options.signal.addEventListener("abort", () => log.push("signal aborted"));
    const result = await canUseTool(tool, toolInput, options);
    log.push(`decision ${result.behavior}`);
    return result;
  };
  const q = query({
    prompt: input.iterable,
    options: { cwd, model: "haiku", settingSources: [], pathToClaudeCodeExecutable: claudePath, env: cleanEnv(), persistSession: false, canUseTool: wrapped, permissionMode: "default" },
  });
  holder.q = q;
  input.send("Use the Edit tool to change the word 'one' to 'two' in a.txt. After the tool call, answer in one short sentence.");
  const account = name === "allow" ? await q.accountInfo().catch((e) => String(e)) : null;
  const results: string[] = [];
  for await (const message of q) {
    await record(message);
    const m = message as any;
    m.type === "result" && results.push(`${m.subtype} is_error=${m.is_error} result=${String(m.result ?? "").slice(0, 200)}`);
    m.type === "result" && input.close();
  }
  return { name, log, results, file: (await readFile(join(cwd, "a.txt"), "utf8")).trim(), account };
};

const allow = await run("allow", () => async () => {
  await sleep(3000);
  return { behavior: "allow" };
});
const deny = await run("deny", () => async () => ({
  behavior: "deny",
  message: "The user rejected this edit because the file is frozen until Friday.",
}));
const interrupt = await run("interrupt", ({ interrupt }) => async (_tool, _input, options) => {
  setTimeout(() => void interrupt(), 1000);
  await new Promise((resolve) => options.signal.addEventListener("abort", resolve));
  return { behavior: "deny", message: "interrupted" };
});
console.log(JSON.stringify({ allow, deny, interrupt }, null, 1));
