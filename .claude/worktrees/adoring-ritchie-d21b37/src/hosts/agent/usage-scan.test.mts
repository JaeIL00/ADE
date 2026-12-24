import { mkdir, mkdtemp, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createUsageScanner } from "./usage-scan.mts";

const line = (id: string, input: number) =>
  JSON.stringify({
    type: "assistant",
    sessionId: "s",
    cwd: "/p",
    timestamp: new Date().toISOString(),
    message: { id, model: "claude-opus-5-5", usage: { input_tokens: input, output_tokens: 1 } },
  });

describe("createUsageScanner (US-05)", () => {
  it("프로젝트 폴더들의 JSONL에서 응답을 읽고, 기간 전에 바뀐 파일은 건너뛰며, 바뀐 파일은 다시 읽음", async () => {
    const projects = await mkdtemp(join(tmpdir(), "ade-usage-"));
    await mkdir(join(projects, "-p"), { recursive: true });
    const recent = join(projects, "-p", "a.jsonl");
    const old = join(projects, "-p", "b.jsonl");
    await writeFile(recent, `${line("m1", 10)}\n{"type":"user"}\n`);
    await writeFile(old, `${line("m2", 99)}\n`);
    await utimes(old, new Date(2020, 0, 1), new Date(2020, 0, 1));
    const scan = createUsageScanner(projects);
    const since = Date.now() - 60_000;
    expect((await scan(since)).map((entry) => entry.messageId)).toEqual(["m1"]);
    await writeFile(recent, `${line("m1", 10)}\n${line("m3", 5)}\n`);
    expect((await scan(since)).map((entry) => entry.messageId)).toEqual(["m1", "m3"]);
    expect(await createUsageScanner(join(projects, "missing"))(since)).toEqual([]);
  });
});
