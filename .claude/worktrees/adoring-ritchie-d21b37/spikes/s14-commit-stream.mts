// S14: 커밋 메시지 스트리밍 (includePartialMessages + json_schema): 실제 SDK로 generateCommitMessage의 onPartial 확인
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { type OneShotQuery, generateCommitMessage } from "../src/hosts/agent/commit-message.mts";
import { claudePath, cleanEnv } from "./lib/env.mts";

const cwd = await mkdtemp(join(tmpdir(), "s14-"));
const diff = `diff --git a/src/login.ts b/src/login.ts
+export const login = async (email: string, password: string) => {
+  if (!email.includes("@")) throw new Error("invalid email");
+  return api.post("/login", { email, password });
+};`;
const started = performance.now();
const result = await generateCommitMessage(
  {
    query: query as unknown as OneShotQuery,
    cliPath: async () => claudePath,
    env: cleanEnv(),
    onPartial: (text) => console.log(Math.round(performance.now() - started), JSON.stringify(text)),
  },
  { cwd, diff, stat: "", recent: [], model: "haiku", rules: "[타입] 한국어 제목" },
);
console.log(JSON.stringify(result, null, 1));
