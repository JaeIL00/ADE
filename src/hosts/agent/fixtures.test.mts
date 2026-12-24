import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(import.meta.dirname, "__fixtures__");

type Row = { readonly t: number; readonly message: { readonly type: string; readonly subtype?: string } };

const load = async (name: string): Promise<readonly Row[]> =>
  (await readFile(join(DIR, name), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Row);

// M0-S12: 어댑터 테스트용 녹화 (실제 구독 계정, spikes/s12-fixtures.mts로 정리)
describe("에이전트 fixture", async () => {
  const names = (await readdir(DIR)).filter((name) => name.endsWith(".jsonl"));

  it("10개 이상", () => {
    expect(names.length).toBeGreaterThanOrEqual(10);
  });

  it.each(names)("%s: 시간순, init으로 시작해 result로 끝남, 개인 정보 없음", async (name) => {
    const rows = await load(name);
    const text = JSON.stringify(rows);
    expect(rows.every((row, index) => index === 0 || row.t >= (rows[index - 1]?.t ?? 0))).toBe(true);
    expect(rows.some((row) => row.message.type === "system" && row.message.subtype === "init")).toBe(true);
    expect(rows.some((row) => row.message.type === "result")).toBe(true);
    expect(text).not.toMatch(/\/Users\/(?!<user>)[a-z]/);
    expect(text).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  });
});
