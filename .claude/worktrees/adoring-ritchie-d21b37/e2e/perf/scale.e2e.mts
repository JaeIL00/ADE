import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ElectronApplication, Page } from "@playwright/test";
import {
  closeApp,
  expect,
  launchApp,
  openProject,
  runMenuCommand,
  test as base,
  writeSession,
} from "../fixtures/app.mts";
import { recordPerf } from "./record.mts";

// 큰 입력에서의 기준 측정 (docs/plans/perf-improvement.md PF0): 긴 도구 턴, 큰 파일 타이핑, 터미널 대량 출력,
// 대량 untracked, 큰 대화 이어가기. 단언은 넉넉하게 두고 수치는 test-results/perf/*.json에 기록

// ADE_TRACE=1: Host가 이벤트 루프 지연을 main.log에 남김
const test = base.extend<{ mainLog: string }>({
  mainLog: async ({}, use, testInfo) => use(testInfo.outputPath("main.log")),
  app: async ({ userData, mainLog }, use, testInfo) => {
    const app = await launchApp(userData, mainLog, { ADE_TRACE: "1" });
    await use(app);
    await closeApp(app, testInfo);
  },
});

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=e2e@t", "-c", "user.name=e2e", ...args], {
    cwd,
    encoding: "utf8",
  });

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

type Probe = { frames: number[]; longTasks: number[]; running: boolean };
type ProbeWindow = { __adeProbe?: Probe };

// 프레임 간격과 긴 작업(50ms 이상) 기록 시작
const startProbe = (window: Page): Promise<void> =>
  window.evaluate(() => {
    const probe: Probe = { frames: [], longTasks: [], running: true };
    (globalThis as unknown as ProbeWindow).__adeProbe = probe;
    new PerformanceObserver((list) => {
      probe.running && list.getEntries().forEach((entry) => probe.longTasks.push(entry.duration));
    }).observe({ type: "longtask" });
    const tick = (last: number): number =>
      requestAnimationFrame((now) => {
        probe.frames.push(now - last);
        probe.running && tick(now);
      });
    tick(performance.now());
  });

type ProbeResult = {
  readonly frames: number;
  readonly frameP95Ms: number;
  readonly frameMaxMs: number;
  readonly longTasks: number;
  readonly longTaskMaxMs: number;
};

// 기록을 멈추고 요약
const stopProbe = (window: Page): Promise<ProbeResult> =>
  window.evaluate(() => {
    const probe = (globalThis as unknown as ProbeWindow).__adeProbe ?? { frames: [], longTasks: [], running: false };
    probe.running = false;
    const sorted = [...probe.frames].sort((a, b) => a - b);
    return {
      frames: sorted.length,
      frameP95Ms: Math.round(sorted[Math.floor(sorted.length * 0.95)] ?? 0),
      frameMaxMs: Math.round(sorted.at(-1) ?? 0),
      longTasks: probe.longTasks.length,
      longTaskMaxMs: Math.round(Math.max(0, ...probe.longTasks)),
    };
  });

// main.log에 남은 Host 이벤트 루프 지연의 최댓값 (없으면 0: 50ms 미만)
const hostBlockMaxMs = async (logPath: string, host: string): Promise<number> =>
  (await readFile(logPath, "utf8").catch(() => ""))
    .split("\n")
    .filter((line) => line.includes(`[${host}-host] [trace]`))
    .map((line) => Number(/최대 (\d+)ms/.exec(line)?.[1] ?? 0))
    .reduce((max, value) => Math.max(max, value), 0);

test("도구 200개 턴: 도구가 쌓인 뒤 본문 스트리밍 중 프레임 @perf", async ({ window }) => {
  test.setTimeout(120_000);
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("도구 많이 200");
  await input.press("Enter");
  // 도구 200개가 모두 쌓인 뒤(마지막 본문 스트리밍 시작)부터 측정
  await expect(window.getByText("정리 1.", { exact: false }).first()).toBeVisible({ timeout: 60_000 });
  // 측정 중에는 화면을 조회하지 않음: Playwright의 텍스트 조회가 DOM 전체(1만 노드 이상)를 훑어 그 자체가 프레임을 잡아먹음
  await startProbe(window);
  await window.waitForTimeout(1_500);
  const probe = await stopProbe(window);
  await expect(window.getByText("도구 턴 끝").first()).toBeVisible({ timeout: 60_000 });
  await recordPerf("tool-turn-200", probe);
  expect(probe.frameP95Ms).toBeLessThan(50);
});

test("1MB 파일 타이핑: 키 입력 중 긴 작업 @perf", async ({ window, projectDir }) => {
  test.setTimeout(90_000);
  const line = (index: number): string => `export const value${index} = ${index}; // 큰 파일 타이핑 측정용 줄\n`;
  const text = Array.from({ length: 18_000 }, (_, index) => line(index)).join("");
  await writeFile(join(projectDir, "src", "big.ts"), text);
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /^big\.ts/ }).click();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("value0", { timeout: 20_000 });
  await editor.click();
  // 첫 입력(미저장 표시 전환)과 TS 서버 첫 반응을 측정에서 제외
  await window.keyboard.type("// ");
  await window.waitForTimeout(1_500);
  await startProbe(window);
  await window.keyboard.type("typing latency probe 0123456789 abcdefghij", { delay: 30 });
  const probe = await stopProbe(window);
  await recordPerf("typing-1mb", { bytes: Buffer.byteLength(text), ...probe });
  expect(probe.frameP95Ms).toBeLessThan(50);
});

test("터미널 대량 출력: 출력 중 ⌃C가 듣는 시간과 메모리 @perf", async ({ app, window }) => {
  test.setTimeout(90_000);
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const terminal = window.locator("[data-component=TerminalPanel] .xterm").first();
  await expect(terminal).toBeVisible({ timeout: 10_000 });
  await terminal.click();
  const screen = window.locator("[data-component=TerminalPanel] .xterm-rows").first();
  await window.keyboard.type("echo ready-flood\n");
  await expect(screen).toContainText("ready-flood", { timeout: 10_000 });
  const beforeMb = await rendererMemoryMb(app);
  await window.keyboard.type("yes 0123456789012345678901234567890123456789\n");
  await window.waitForTimeout(5_000);
  const floodMb = await rendererMemoryMb(app);
  // 계속 늘어나는지 보려고 한 번 더 (스크롤백 상한에 닿은 뒤에는 평평해야 함)
  await window.waitForTimeout(10_000);
  const flood15Mb = await rendererMemoryMb(app);
  const started = Date.now();
  await window.keyboard.press("Control+c");
  await window.keyboard.type("echo stopped-flood\n");
  await expect(screen).toContainText("stopped-flood", { timeout: 60_000 });
  const ctrlCMs = Date.now() - started;
  await recordPerf("pty-flood", { beforeMb, floodMb, flood15Mb, ctrlCMs });
  // 흐름 제어 전에는 0.4~1.9초 (밀린 출력이 다 그려진 뒤에야 반응)
  expect(ctrlCMs).toBeLessThan(1_000);
});

test("untracked 5만 개 저장소: Git 패널 표시와 변경 반영 @perf", async ({ window, projectDir, mainLog }) => {
  test.setTimeout(180_000);
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  // .gitignore 없는 생성 폴더: 100개 폴더 × 500개 파일
  const dirs = Array.from({ length: 100 }, (_, index) => join(projectDir, "generated", `d${index}`));
  await dirs.reduce<Promise<void>>(async (previous, dir) => {
    await previous;
    await mkdir(dir, { recursive: true });
    await Promise.all(Array.from({ length: 500 }, (_, index) => writeFile(join(dir, `f${index}.js`), "x\n")));
  }, Promise.resolve());

  await openProject(window);
  const opened = Date.now();
  await window.getByRole("button", { name: /^Git( \(변경 [\d,]+개\))?$/ }).click();
  // 상한을 넘어 일부만 표시한다는 안내가 보이면 첫 상태 조회가 끝난 것
  await expect(window.getByText("목록에 표시하지 않았습니다", { exact: false })).toBeVisible({ timeout: 60_000 });
  const statusMs = Date.now() - opened;

  // 목록이 큰 화면에서는 Playwright의 조회가 측정을 왜곡하므로, 페이지 안에서 가볍게 확인 (100ms마다 목록 글자만)
  const reflected = window.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const started = performance.now();
        const timer = setInterval(() => {
          const found = document.querySelector('[aria-label="Changes"]')?.textContent.includes("greet.ts") ?? false;
          found && clearInterval(timer);
          found && resolve(performance.now() - started);
        }, 100);
      }),
  );
  await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => 'changed';\n");
  const reflectMs = Math.round(await reflected);
  const domNodes = await window.evaluate(() => document.querySelectorAll("*").length);
  // 추적 기록이 남을 시간을 줌 (2초 주기)
  await window.waitForTimeout(2_500);
  const hostBlockMs = await hostBlockMaxMs(mainLog, "workspace");
  await recordPerf("untracked-50k", { statusMs, reflectMs, hostBlockMs, domNodes });
  expect(hostBlockMs).toBeLessThan(500);
});

test("큰 도구 결과가 섞인 대화 이어가기: 불러오는 시간과 메모리 @perf", async ({
  app,
  window,
  userData,
  projectDir,
  mainLog,
}) => {
  test.setTimeout(120_000);
  const sessionId = "44444444-0000-4000-8000-000000000001";
  const at = new Date().toISOString();
  const turns = 300;
  // 도구 결과 하나 약 30KB → 전체 약 9MB
  const output = Array.from({ length: 600 }, (_, index) => `line ${index}: ${"x".repeat(40)}`).join("\n");
  await writeSession(
    userData,
    projectDir,
    sessionId,
    Array.from({ length: turns }, (_, i) => [
      {
        parentUuid: i === 0 ? null : `d${i - 1}`,
        type: "user",
        uuid: `u${i}`,
        timestamp: at,
        message: { role: "user", content: `큰 질문 ${i}` },
      },
      {
        parentUuid: `u${i}`,
        type: "assistant",
        uuid: `a${i}`,
        timestamp: at,
        message: {
          id: `m${i}`,
          role: "assistant",
          model: "x",
          content: [
            {
              type: "tool_use",
              id: `tu${i}`,
              name: "Bash",
              input: { command: `npm test -- ${i}`, description: "테스트" },
            },
          ],
        },
      },
      {
        parentUuid: `a${i}`,
        type: "user",
        uuid: `r${i}`,
        timestamp: at,
        message: { role: "user", content: [{ type: "tool_result", tool_use_id: `tu${i}`, content: output }] },
      },
      {
        parentUuid: `r${i}`,
        type: "assistant",
        uuid: `d${i}`,
        timestamp: at,
        message: {
          id: `n${i}`,
          role: "assistant",
          model: "x",
          content: [{ type: "text", text: `결과를 확인했습니다 ${i}` }],
        },
      },
    ]).flat(),
  );
  await openProject(window);
  const beforeMb = await rendererMemoryMb(app);
  await runMenuCommand(app, "view.sessions");
  const row = window.locator("[data-component=SessionRow]").filter({ hasText: "큰 질문 0" });
  await expect(row).toBeVisible({ timeout: 10_000 });
  const started = Date.now();
  await row.getByRole("button", { name: /큰 질문 0/ }).click();
  await expect(window.locator("[data-component=ResumeDivider]")).toBeVisible({ timeout: 60_000 });
  const hydrateMs = Date.now() - started;
  await window.waitForTimeout(2_500);
  const afterMb = await rendererMemoryMb(app);
  const agentBlockMs = await hostBlockMaxMs(mainLog, "agent");
  await recordPerf("resume-large", { turns, outputBytes: output.length, hydrateMs, beforeMb, afterMb, agentBlockMs });
  expect(hydrateMs).toBeLessThan(10_000);
});
