import { execFileSync } from "node:child_process";
import { join } from "node:path";
import type { ElectronApplication } from "@playwright/test";
import { expect, openProject, test } from "../fixtures/app.mts";
import { recordPerf } from "./record.mts";

// 스파이크 S16 (설계 14장, 13.1 B안): 렌더러 하나에 작업 공간 4개(화면 틀 4개) + Host 세트 4개
// 합격선: 앱 전체 메모리 ≤ 2.5GB, 들어가기 ≤ 100ms (중앙값)

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=e2e@t", "-c", "user.name=e2e", ...args], {
    cwd,
    encoding: "utf8",
  });

type Hub = {
  readonly refresh: (windowId: number) => Promise<void>;
  readonly snapshotOf: (windowId: number) => { readonly items: readonly { readonly id: string }[] };
  readonly enter: (windowId: number, id: string) => boolean;
};
type Windows = { readonly windows: () => readonly { readonly webContents: { readonly id: number } }[] };
type Spike = { readonly hub: Hub; readonly windows: Windows };

// 화면 안 브리지 (evaluate 안에서: 테스트의 window 매개변수가 전역을 가리므로 globalThis로)
type AdeBridge = { readonly invoke: (command: string, input: unknown) => Promise<unknown> };

// 앱 전체 프로세스 트리 메모리 (Electron 프로세스 + Host가 띄운 자식, MB)
const treeMemoryMb = async (app: ElectronApplication): Promise<number> => {
  const root = app.process().pid ?? 0;
  const rows = execFileSync("ps", ["-A", "-o", "pid=,ppid=,rss="], { encoding: "utf8" })
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number))
    .filter((row) => row.length === 3 && row.every((value) => !Number.isNaN(value)));
  const childrenOf = (pid: number): readonly number[] =>
    rows.filter(([, ppid]) => ppid === pid).flatMap(([child = 0]) => [child, ...childrenOf(child)]);
  const pids = new Set([root, ...childrenOf(root)]);
  return Math.round(rows.filter(([pid = 0]) => pids.has(pid)).reduce((sum, [, , rss = 0]) => sum + rss, 0) / 1024);
};

// 렌더러 프로세스 메모리 (Electron 앱 지표의 Tab, MB)
const rendererMemoryMb = (app: ElectronApplication): Promise<number> =>
  app.evaluate(({ app: electronApp }) =>
    Math.round(
      electronApp
        .getAppMetrics()
        .filter((metric) => metric.type === "Tab")
        .reduce((sum, metric) => sum + metric.memory.workingSetSize, 0) / 1024,
    ),
  );

test("스파이크 S16: 작업 공간 4개 (렌더러 하나) 메모리·들어가기 시간 @perf", async ({
  app,
  window,
  projectDir,
  userData,
}) => {
  test.setTimeout(180_000);
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  ["a", "b", "c"].forEach((name) =>
    git(projectDir, "worktree", "add", "-q", "-b", `claude/${name}`, join(userData, "external", name)),
  );
  await openProject(window);
  const baselineMb = await treeMemoryMb(app);
  const baselineRendererMb = await rendererMemoryMb(app);

  // 외부 worktree 3개가 작업 공간으로 나타남 (E4)
  const ids = await app.evaluate(async () => {
    const { hub, windows } = (globalThis as unknown as { __adeWorkspaces: Spike }).__adeWorkspaces;
    const windowId = windows.windows()[0]?.webContents.id ?? 0;
    await hub.refresh(windowId);
    return hub.snapshotOf(windowId).items.map((item) => item.id);
  });
  expect(ids).toHaveLength(4);

  // 각 작업 공간에 들어가 그 화면 틀에 프로젝트 화면이 뜰 때까지 (화면 틀·Host를 모두 띄움)
  await ids.reduce(async (previous, id) => {
    await previous;
    await app.evaluate(async (_electron, target) => {
      const { hub, windows } = (globalThis as unknown as { __adeWorkspaces: Spike }).__adeWorkspaces;
      hub.enter(windows.windows()[0]?.webContents.id ?? 0, target);
    }, id);
    await window
      .locator(`[data-workspace-scope="${id}"][data-entered] [data-component=AppShell]`)
      .waitFor({ timeout: 30_000 });
  }, Promise.resolve());
  // 렌더러는 창에 하나뿐 (작업 공간마다 화면을 따로 띄우지 않음)
  expect(app.windows()).toHaveLength(1);
  await expect(window.locator("[data-workspace-scope] [data-component=AppShell]")).toHaveCount(4);
  // Host·TS 서버가 자리 잡을 시간
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  const fourMb = await treeMemoryMb(app);
  const rendererMb = await rendererMemoryMb(app);

  // 들어가기 시간: 화면에서 요청 → 그 틀이 data-entered가 되고 다음 두 프레임까지 (2바퀴)
  const samples = await window.evaluate(async (list) => {
    const ade = (globalThis as unknown as { ade: AdeBridge }).ade;
    const frame = (): Promise<void> => new Promise((resolve) => globalThis.requestAnimationFrame(() => resolve()));
    const isEntered = (id: string): boolean =>
      document.querySelector(`[data-workspace-scope="${id}"][data-entered]`) !== null;
    const untilEntered = (id: string): Promise<void> =>
      isEntered(id) ? Promise.resolve() : frame().then(() => untilEntered(id));
    return [...list, ...list].reduce<Promise<readonly number[]>>(async (previous, id) => {
      const done = await previous;
      const started = performance.now();
      void ade.invoke("workspaces.enter", { id });
      await untilEntered(id);
      await frame();
      await frame();
      return [...done, Math.round(performance.now() - started)];
    }, Promise.resolve([]));
  }, ids);
  const worst = Math.max(...samples);
  const median = [...samples].sort((a, b) => a - b)[Math.floor(samples.length / 2)] ?? 0;
  await recordPerf("workspace-views", {
    baselineMb,
    fourMb,
    baselineRendererMb,
    rendererMb,
    samples: samples.join(","),
    median,
    worst,
  });
  console.log(JSON.stringify({ baselineMb, fourMb, baselineRendererMb, rendererMb, samples, median, worst }));
  expect(fourMb).toBeLessThan(2560);
  expect(median).toBeLessThan(100);
});
