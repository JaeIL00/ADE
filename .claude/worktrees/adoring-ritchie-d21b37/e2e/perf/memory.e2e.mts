import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ElectronApplication } from "@playwright/test";
import { expect, openProject, test } from "../fixtures/app.mts";
import { recordPerf } from "./record.mts";

const TABS = 20;

// Renderer 프로세스 메모리 합계 (MB)
const rendererMemoryMb = async (app: ElectronApplication): Promise<number> =>
  app.evaluate(({ app: electronApp }) =>
    Math.round(
      electronApp
        .getAppMetrics()
        .filter((metric) => metric.type === "Tab")
        .reduce((sum, metric) => sum + metric.memory.workingSetSize, 0) / 1024,
    ),
  );

// 탭 20개를 열고 닫은 뒤 Monaco 모델이 모두 정리되고 메모리가 크게 늘지 않음 (PRD R6)
test("메모리: 에디터 탭 20개를 열고 닫은 뒤 모델 정리 @perf", async ({ app, window, projectDir }) => {
  test.setTimeout(90_000);
  await Promise.all(
    Array.from({ length: TABS }, (_, index) =>
      writeFile(
        join(projectDir, "src", `mod-${String(index).padStart(2, "0")}.ts`),
        `export const value${index} = ${index};\n`.repeat(200),
      ),
    ),
  );
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  // 에디터를 한 번 띄워 Monaco 로딩 비용을 기준에서 제외
  await tree.getByRole("treeitem", { name: /greet\.ts/ }).click();
  await expect(window.locator(".monaco-editor").first()).toBeVisible({ timeout: 15_000 });
  await window.getByRole("button", { name: "greet.ts 닫기" }).click();
  const models = (): Promise<number> =>
    window.evaluate(() => (window as unknown as { __adeModelCount?: () => number }).__adeModelCount?.() ?? -1);
  await expect.poll(models).toBe(0);
  const before = await rendererMemoryMb(app);

  const names = Array.from({ length: TABS }, (_, index) => `mod-${String(index).padStart(2, "0")}.ts`);
  await names.reduce(async (previous, name) => {
    await previous;
    // 두 번 클릭: 고정 탭으로 (한 번 클릭은 미리보기 탭이라 서로 대체됨)
    await tree.getByRole("treeitem", { name: new RegExp(`^${name.replace(".", "\\.")}`) }).dblclick();
    await expect(window.getByRole("tab", { name: new RegExp(name.replace(".", "\\.")) })).toBeVisible();
  }, Promise.resolve());
  await expect.poll(models, { timeout: 10_000 }).toBe(TABS);
  const opened = await rendererMemoryMb(app);

  await names.reduce(async (previous, name) => {
    await previous;
    await window.getByRole("button", { name: `${name} 닫기` }).click();
  }, Promise.resolve());
  await expect.poll(models, { timeout: 10_000 }).toBe(0);
  const closed = await rendererMemoryMb(app);

  await recordPerf("memory", { tabs: TABS, beforeMb: before, openedMb: opened, closedMb: closed });
  // 탭을 모두 닫은 뒤 증가분 150MB 미만 (GC 시점에 따라 조금 남을 수 있음)
  expect(closed - before).toBeLessThan(150);
});

// 파일 변경 반영 1초 이내 (PRD 5.2): 밖에서 만든 파일이 펼친 트리에 나타나기까지
test("파일 변경 반영: 밖에서 만든 파일이 1초 안에 트리에 @perf", async ({ window, projectDir }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await expect(tree.getByRole("treeitem", { name: /greet\.ts/ })).toBeVisible();
  const samples = await [0, 1, 2].reduce<Promise<readonly number[]>>(async (previous, index) => {
    const done = await previous;
    const started = Date.now();
    await writeFile(join(projectDir, "src", `outside-${index}.ts`), "export {};\n");
    await expect(tree.getByRole("treeitem", { name: new RegExp(`^outside-${index}\\.ts`) })).toBeVisible({
      timeout: 5_000,
    });
    return [...done, Date.now() - started];
  }, Promise.resolve([]));
  const worst = Math.max(...samples);
  await recordPerf("fs-change", { samplesMs: samples.join(","), worstMs: worst });
  expect(worst).toBeLessThan(1_000);
});
