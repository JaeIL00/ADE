// S12: 녹화에서 대표 흐름을 골라 정리해 src/hosts/agent/__fixtures__/로 복사
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { sanitize } from "./lib/sanitize.mts";

const PICKS: Readonly<Record<string, string>> = {
  "text-with-hooks": "s1-sdk-0",
  "multi-turn-text": "s2-rate-limit",
  "image-input": "s3-image",
  "thinking-disabled-opus": "s4-default",
  "tool-approval-allow": "s5-allow",
  "tool-approval-deny": "s5-deny",
  "interrupt-during-approval": "s5-interrupt",
  "multi-turn-write-rewind": "s6-rewind",
  "structured-output": "s8-commit",
  "background-task": "s9-background",
  "logged-out": "s13-logged-out",
  "subagent-thinking": "s12-agent-todo",
  "hitl-tasks": "s15-hitl-tasks",
};
const out = join("src", "hosts", "agent", "__fixtures__");
await mkdir(out, { recursive: true });
const summary: string[] = [];
for (const [name, source] of Object.entries(PICKS)) {
  const rows = (await readFile(join("spikes", ".recordings", `${source}.jsonl`), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  const t0 = rows[0]?.at ?? 0;
  // 스트림 조각은 텍스트 흐름을 보는 파일(text-with-hooks)만 유지해 크기를 줄임
  const kept = rows.filter((row) => name === "text-with-hooks" || row.message?.type !== "stream_event");
  // 훅 출력은 다른 플러그인의 긴 본문이라 앞부분만 남김
  const trimHook = (message: any) =>
    message?.subtype === "hook_response"
      ? { ...message, output: String(message.output ?? "").slice(0, 200), stdout: String(message.stdout ?? "").slice(0, 200) }
      : message;
  const body = kept.map((row) => sanitize(JSON.stringify({ t: row.at - t0, message: trimHook(row.message) }))).join("\n") + "\n";
  await writeFile(join(out, `${name}.jsonl`), body);
  summary.push(`${name}: ${kept.length} messages, ${Math.round(body.length / 1024)}KB`);
}
console.log(summary.join("\n"));
