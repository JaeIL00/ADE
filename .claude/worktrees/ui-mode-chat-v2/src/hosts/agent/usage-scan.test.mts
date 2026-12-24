import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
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

  it("같은 파일에서 작업 습관 기록도 읽음 (HB-02)", async () => {
    const projects = await mkdtemp(join(tmpdir(), "ade-usage-"));
    await mkdir(join(projects, "-p"), { recursive: true });
    const edit = JSON.stringify({
      type: "assistant",
      cwd: "/p",
      timestamp: new Date().toISOString(),
      message: { id: "m9", content: [{ type: "tool_use", id: "t", name: "Write", input: { content: "a\nb" } }] },
    });
    await writeFile(join(projects, "-p", "a.jsonl"), `${line("m1", 1)}\n${edit}\n`);
    const scan = createUsageScanner(projects);
    await scan(Date.now() - 60_000);
    expect(scan.habits().map((event) => event.aiLines)).toEqual([2]);
  });

  it("파일을 한꺼번에 열지 않고 최대 8개씩 읽음 (기록이 수천 개일 때 메모리·EMFILE)", async () => {
    const projects = await mkdtemp(join(tmpdir(), "ade-usage-"));
    await mkdir(join(projects, "-p"), { recursive: true });
    await Promise.all(
      [...Array(30).keys()].map((index) =>
        writeFile(join(projects, "-p", `${index}.jsonl`), `${line(`m${index}`, 1)}\n`),
      ),
    );
    const flight = { now: 0, max: 0 };
    const read = async (path: string): Promise<string> => {
      flight.now += 1;
      flight.max = Math.max(flight.max, flight.now);
      await new Promise((resolve) => setTimeout(resolve, 2));
      flight.now -= 1;
      return readFile(path, "utf8");
    };
    const entries = await createUsageScanner(projects, { read })(Date.now() - 60_000);
    expect(entries).toHaveLength(30);
    expect(flight.max).toBeGreaterThan(1);
    expect(flight.max).toBeLessThanOrEqual(8);
  });

  it("사라진 파일은 캐시에서도 지움", async () => {
    const projects = await mkdtemp(join(tmpdir(), "ade-usage-"));
    await mkdir(join(projects, "-p"), { recursive: true });
    await writeFile(join(projects, "-p", "a.jsonl"), `${line("m1", 1)}\n`);
    await writeFile(join(projects, "-p", "b.jsonl"), `${line("m2", 1)}\n`);
    const scan = createUsageScanner(projects);
    await scan(Date.now() - 60_000);
    expect(scan.cachedFiles()).toBe(2);
    await rm(join(projects, "-p", "b.jsonl"));
    await scan(Date.now() - 60_000);
    expect(scan.cachedFiles()).toBe(1);
  });
});
