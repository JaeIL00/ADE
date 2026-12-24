// S8: 커밋 메시지 일회성 호출 (maxTurns 1, json_schema 출력, 도구 없음, 세션 저장 안 함) + S13 accountInfo
import { mkdtemp, readdir } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { claudePath, cleanEnv } from "./lib/env.mts";
import { createRecorder } from "./lib/record.mts";

const cwd = await mkdtemp(join(tmpdir(), "s8-"));
const record = createRecorder(join("spikes", ".recordings", "s8-commit.jsonl"));
const diff = `diff --git a/src/login.ts b/src/login.ts
+export const login = async (email: string, password: string) => {
+  if (!email.includes("@")) throw new Error("invalid email");
+  return api.post("/login", { email, password });
+};`;
const schema = {
  type: "object",
  properties: { title: { type: "string" }, body: { type: "string" } },
  required: ["title", "body"],
  additionalProperties: false,
};
const projectDir = join(homedir(), ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"));
const started = performance.now();
const q = query({
  prompt: `다음 staged diff의 커밋 메시지를 작성하세요. 규칙: 제목은 "[타입] 한국어 제목".\n\n${diff}`,
  options: {
    cwd,
    model: "haiku",
    maxTurns: 1,
    tools: [],
    settingSources: [],
    persistSession: false,
    outputFormat: { type: "json_schema", schema },
    pathToClaudeCodeExecutable: claudePath,
    env: cleanEnv(),
  },
});
const account = await q.accountInfo().catch((error) => ({ error: String(error) }));
const out: { result?: any } = {};
for await (const message of q) {
  await record(message);
  (message as any).type === "result" && (out.result = message);
}
const sessionFiles = await readdir(projectDir).catch(() => []);
const r = out.result;
console.log(
  JSON.stringify(
    {
      ms: Math.round(performance.now() - started),
      subtype: r?.subtype,
      is_error: r?.is_error,
      structured_output: r?.structured_output,
      result: String(r?.result ?? "").slice(0, 300),
      num_turns: r?.num_turns,
      sessionFiles,
      account: { ...account, email: (account as any).email ? "<redacted>" : undefined },
    },
    null,
    1,
  ),
);
