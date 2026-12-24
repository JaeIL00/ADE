import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readSavedCost, savedCostIn } from "./saved-cost.mts";

const line = (total: unknown) => JSON.stringify({ type: "cost-state", sessionId: "s", totalCostUSD: total });

describe("savedCostIn", () => {
  it("여러 번 저장됐으면 마지막 값", () => {
    expect(savedCostIn([line(0.5), '{"type":"user"}', line(1.25), '{"type":"assistant"}', ""].join("\n"))).toBe(1.25);
  });

  it("저장된 값이 없거나 형식이 다르거나 줄이 덜 쓰였으면 0", () => {
    expect(savedCostIn('{"type":"user"}')).toBe(0);
    expect(savedCostIn(line("비쌈"))).toBe(0);
    expect(savedCostIn('{"type":"cost-state","totalCos')).toBe(0);
  });

  it("대화 본문에 적힌 같은 글자는 값으로 읽지 않음", () => {
    const quoted = JSON.stringify({ type: "user", message: { content: line(99) } });
    expect(savedCostIn([line(1), quoted].join("\n"))).toBe(1);
  });
});

it("readSavedCost: 기록 파일이 없으면 0", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ade-cost-"));
  await writeFile(join(dir, "s.jsonl"), line(0.75));
  expect(await readSavedCost(join(dir, "s.jsonl"))).toBe(0.75);
  expect(await readSavedCost(join(dir, "none.jsonl"))).toBe(0);
});
