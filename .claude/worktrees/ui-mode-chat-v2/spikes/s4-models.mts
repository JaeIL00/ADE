// S4: 모델별 effort·thinking 지원 매트릭스 (supportedModels + thinking 끔 확인 호출)
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ModelInfo, query } from "@anthropic-ai/claude-agent-sdk";
import { claudePath, cleanEnv } from "./lib/env.mts";
import { createRecorder } from "./lib/record.mts";

const cwd = await mkdtemp(join(tmpdir(), "s4-"));
const base = { cwd, settingSources: [] as never[], persistSession: false, pathToClaudeCodeExecutable: claudePath, env: cleanEnv(), tools: [], maxTurns: 1 };

// 1) 호출 없이 모델 목록
const probe = query({ prompt: "hi", options: { ...base, model: "haiku" } });
const models: ModelInfo[] = await probe.supportedModels();
await probe.interrupt().catch(() => undefined);
await probe.return?.(undefined);

// 2) 모델마다 thinking 끔 + 가장 낮은 effort로 1회
const check = async (model: ModelInfo) => {
  const record = createRecorder(join("spikes", ".recordings", `s4-${model.value.replace(/[^a-z0-9]/gi, "_")}.jsonl`));
  const effort = model.supportedEffortLevels?.[0];
  const seen = { thinkingBlocks: 0, result: "", resolved: "" };
  try {
    for await (const m of query({
      prompt: "Reply with one word: ok",
      options: { ...base, model: model.value, thinking: { type: "disabled" }, ...(effort ? { effort } : {}) },
    })) {
      await record(m);
      const x = m as any;
      x.type === "system" && x.subtype === "init" && (seen.resolved = x.model);
      x.type === "assistant" && (seen.thinkingBlocks += x.message.content.filter((c: any) => c.type === "thinking").length);
      x.type === "result" && (seen.result = `${x.subtype}${x.is_error ? " ERROR " + String(x.result).slice(0, 120) : ""}`);
    }
  } catch (error) {
    seen.result = `throw ${String(error).slice(0, 160)}`;
  }
  return { model: model.value, resolved: seen.resolved, effortTried: effort ?? null, thinkingBlocksWithDisabled: seen.thinkingBlocks, result: seen.result };
};
const checks = [];
for (const model of models) checks.push(await check(model));
console.log(JSON.stringify({ models, checks }, null, 1));
