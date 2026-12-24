import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

// 측정값 기록 (docs/perf/M5-results.md 작성용): test-results/perf/<이름>.json
export const recordPerf = async (name: string, values: Readonly<Record<string, number | string>>): Promise<void> => {
  const dir = join(import.meta.dirname, "..", "..", "test-results", "perf");
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, `${name}.json`),
    JSON.stringify({ name, at: new Date().toISOString(), ...values }, null, 2),
  );
};
