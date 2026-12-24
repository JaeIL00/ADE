import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, openProject, test } from "../fixtures/app.mts";

// 같은 동작을 반복한 뒤에도 남는 DOM·리스너가 늘지 않는지 (누수 회귀, docs/perf/memory-perf-audit-2026-10.md)
const ROUNDS = 8;

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=e2e@t", "-c", "user.name=e2e", ...args], {
    cwd,
    encoding: "utf8",
  });

type DomCounters = { readonly nodes: number; readonly jsEventListeners: number };

// GC를 돌린 뒤 문서의 노드·리스너 수 (CDP: Electron에서는 Memory.prepareForLeakDetection이 지원되지 않아 HeapProfiler로 GC)
const domCounters = async (window: Page): Promise<DomCounters> => {
  const cdp = await window.context().newCDPSession(window);
  await cdp.send("HeapProfiler.collectGarbage");
  await cdp.send("HeapProfiler.collectGarbage");
  const counters = (await cdp.send("Memory.getDOMCounters" as never)) as unknown as DomCounters;
  await cdp.detach();
  return counters;
};

// 기준보다 크게 늘지 않음 (첫 회차에 생기는 지연 생성분은 기준에 포함: 한 번 해 본 뒤 잼)
const expectFlat = (before: DomCounters, after: DomCounters): void => {
  expect(after.nodes - before.nodes).toBeLessThan(400);
  expect(after.jsEventListeners - before.jsEventListeners).toBeLessThan(40);
};

const modelCount = (window: Page): Promise<number> =>
  window.evaluate(() => (window as unknown as { __adeModelCount?: () => number }).__adeModelCount?.() ?? -1);

test("누수: 터미널 탭을 여러 번 열고 닫아도 DOM·리스너가 늘지 않음 @perf", async ({ window }) => {
  test.setTimeout(120_000);
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const tabs = window.getByRole("tablist", { name: "터미널" }).getByRole("tab");
  await expect(tabs).toHaveCount(1, { timeout: 10_000 });
  const cycle = async (): Promise<void> => {
    await window.getByRole("button", { name: "새 터미널" }).click();
    await expect(tabs).toHaveCount(2);
    await tabs.nth(1).hover();
    await tabs.nth(1).getByRole("button", { name: /닫기/ }).click();
    await expect(tabs).toHaveCount(1);
  };
  await cycle();
  const before = await domCounters(window);
  await [...Array(ROUNDS).keys()].reduce((done) => done.then(cycle), Promise.resolve());
  expectFlat(before, await domCounters(window));
});

test("누수: diff 탭을 여러 번 열고 닫으면 diff 모델이 남지 않음 @perf", async ({ window, projectDir }) => {
  test.setTimeout(120_000);
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => 'changed';\n");
  await openProject(window);
  await window.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
  const changes = window.getByRole("list", { name: "Changes" });
  await expect(changes.getByText("greet.ts")).toBeVisible({ timeout: 10_000 });
  const diffTab = window.getByRole("tab", { name: /greet\.ts \(변경\)/ });
  const cycle = async (): Promise<void> => {
    await changes.getByText("greet.ts").click();
    await expect(window.locator("[data-component=MonacoDiffEditor] .monaco-diff-editor")).toBeVisible({
      timeout: 15_000,
    });
    // 오른쪽 변경 개요 막대는 그대로 보임 (누수를 막으려고 끄지 않음)
    await expect(window.locator("[data-component=MonacoDiffEditor] .diffOverview")).toBeVisible();
    await diffTab.hover();
    await window.getByRole("button", { name: /greet\.ts \(변경\) 닫기/ }).click();
    await expect(diffTab).toHaveCount(0);
  };
  await cycle();
  await expect.poll(() => modelCount(window)).toBe(0);
  const before = await domCounters(window);
  await [...Array(ROUNDS).keys()].reduce((done) => done.then(cycle), Promise.resolve());
  await expect.poll(() => modelCount(window)).toBe(0);
  expectFlat(before, await domCounters(window));
});
