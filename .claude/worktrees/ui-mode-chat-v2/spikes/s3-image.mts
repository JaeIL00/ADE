// S3: 스트리밍 입력의 base64 이미지 블록 (UP-02)
import { readFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { query, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { claudePath, cleanEnv } from "./lib/env.mts";
import { createRecorder } from "./lib/record.mts";

const cwd = await mkdtemp(join(tmpdir(), "s3-"));
const record = createRecorder(join("spikes", ".recordings", "s3-image.jsonl"));
const data = (await readFile(join("spikes", "fixture-shapes.png"))).toString("base64");
const message: SDKUserMessage = {
  type: "user",
  parent_tool_use_id: null,
  message: {
    role: "user",
    content: [
      { type: "image", source: { type: "base64", media_type: "image/png", data } },
      { type: "text", text: "What shapes and colors are in this image, left to right? One short sentence." },
    ],
  },
};
async function* prompt() {
  yield message;
}
const out: string[] = [];
for await (const m of query({ prompt: prompt(), options: { cwd, model: "haiku", maxTurns: 1, tools: [], settingSources: [], persistSession: false, pathToClaudeCodeExecutable: claudePath, env: cleanEnv() } })) {
  await record(m);
  (m as any).type === "result" && out.push(`${(m as any).subtype}: ${(m as any).result}`);
}
console.log(out.join("\n"));
