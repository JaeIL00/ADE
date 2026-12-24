import type { ElectronApplication, Page } from "@playwright/test";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { claudeConfigDir, expect, openProject, runMenuCommand, test, writeSession } from "../fixtures/app.mts";
import { recordPerf } from "./record.mts";

// 긴 대화 숨김 0단계 측정 (docs/plans/chat-sticky-prompt-history-window.md): 턴 수에 따라 무엇이 느려지는지
const SIZES = [200, 1_000, 5_000] as const;

const AT = new Date().toISOString();
const BODY =
  "로그인 폼을 만들고 검증을 추가했습니다.\n\n- 이메일 형식 확인\n- 비밀번호 8자 이상\n\n```ts\nexport const validate = (email: string): boolean => /@/.test(email);\n```";
// Read 도구 결과 (약 1.5KB): 실제 세션처럼 턴마다 도구 결과가 store에 쌓이게
const TOOL_OUTPUT = Array.from({ length: 40 }, (_, line) => `${line + 1}\texport const value${line} = ${line};`).join(
  "\n",
);

// 턴 하나: 질문 → 본문 + Read → 도구 결과 → 마무리 본문
const turnLines = (i: number): readonly Record<string, unknown>[] => [
  {
    parentUuid: i === 0 ? null : `b${i - 1}`,
    type: "user",
    uuid: `u${i}`,
    timestamp: AT,
    message: { role: "user", content: `질문 ${i}` },
  },
  {
    parentUuid: `u${i}`,
    type: "assistant",
    uuid: `a${i}`,
    timestamp: AT,
    message: {
      id: `m${i}`,
      role: "assistant",
      model: "x",
      content: [
        { type: "text", text: `파일을 먼저 읽습니다. ${i}` },
        { type: "tool_use", id: `t${i}`, name: "Read", input: { file_path: `/work/src/mod-${i}.ts` } },
      ],
    },
  },
  {
    parentUuid: `a${i}`,
    type: "user",
    uuid: `r${i}`,
    timestamp: AT,
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: `t${i}`, content: TOOL_OUTPUT }] },
  },
  {
    parentUuid: `r${i}`,
    type: "assistant",
    uuid: `b${i}`,
    timestamp: AT,
    message: { id: `n${i}`, role: "assistant", model: "x", content: [{ type: "text", text: `${BODY} ${i}` }] },
  },
];

// Renderer 프로세스 메모리 합계 (MB)
const rendererMemoryMb = (app: ElectronApplication): Promise<number> =>
  app.evaluate(({ app: electronApp }) =>
    Math.round(
      electronApp
        .getAppMetrics()
        .filter((metric) => metric.type === "Tab")
        .reduce((sum, metric) => sum + metric.memory.workingSetSize, 0) / 1024,
    ),
  );

// JS 힙 사용량 (MB, Chromium 전용 performance.memory)
const heapMb = (window: Page): Promise<number> =>
  window.evaluate(() =>
    Math.round(
      ((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1024 / 1024,
    ),
  );

// 스트리밍 중 메인 스레드 비용: long task·프레임 간격을 끝 문구가 보일 때까지 기록
const measureStreaming = (window: Page, until: string) =>
  window.evaluate(
    (expected) =>
      new Promise<{
        longTasks: number;
        longTaskMaxMs: number;
        longTaskTotalMs: number;
        frameP95Ms: number;
        frameMaxMs: number;
      }>((resolve) => {
        const tasks: number[] = [];
        const frames: number[] = [];
        const observer = new PerformanceObserver((list) => {
          list.getEntries().forEach((entry) => tasks.push(entry.duration));
        });
        observer.observe({ type: "longtask" });
        const tick = (last: number): void => {
          requestAnimationFrame((now) => {
            frames.push(now - last);
            const done = document.body.innerText.includes(expected);
            done ? finish() : tick(now);
          });
        };
        const finish = (): void => {
          observer.disconnect();
          const sorted = [...frames].sort((a, b) => a - b);
          resolve({
            longTasks: tasks.length,
            longTaskMaxMs: Math.round(Math.max(0, ...tasks)),
            longTaskTotalMs: Math.round(tasks.reduce((sum, value) => sum + value, 0)),
            frameP95Ms: Math.round(sorted[Math.floor(sorted.length * 0.95)] ?? 0),
            frameMaxMs: Math.round(sorted.at(-1) ?? 0),
          });
        };
        tick(performance.now());
      }),
    until,
  );

SIZES.forEach((size) => {
  test(`긴 대화 ${size}턴: 이어가기·메모리·스트리밍 비용 @perf`, async ({ app, window, userData, projectDir }) => {
    test.setTimeout(240_000);
    const sessionId = `44444444-0000-4000-8000-${String(size).padStart(12, "0")}`;
    await writeSession(userData, projectDir, sessionId, Array.from({ length: size }, (_, i) => turnLines(i)).flat());
    const jsonl = join(claudeConfigDir(userData), "projects");
    await openProject(window);
    const baseMb = await rendererMemoryMb(app);
    const baseHeapMb = await heapMb(window);

    await runMenuCommand(app, "view.sessions");
    const row = window.locator("[data-component=SessionRow]").filter({ hasText: "질문 0" });
    await expect(row).toBeVisible({ timeout: 30_000 });
    const started = Date.now();
    await row.getByRole("button", { name: /질문 0/ }).click();
    await expect(window.locator("[data-component=ResumeDivider]")).toBeVisible({ timeout: 120_000 });
    const hydrateMs = Date.now() - started;
    const resumedMb = await rendererMemoryMb(app);
    const resumedHeapMb = await heapMb(window);

    // 이어간 대화에서 느린 스트리밍(60조각, 50ms 간격): 조각마다 store 갱신 비용이 턴 수에 비례하는지
    const input = window.getByRole("textbox", { name: "메시지 입력" });
    await expect(input).toBeEnabled({ timeout: 30_000 });
    await input.fill("긴 명령 측정");
    const streaming = measureStreaming(window, "명령 턴 끝");
    const sent = Date.now();
    await input.press("Enter");
    const stream = await streaming;
    const streamMs = Date.now() - sent;

    const fileBytes = await stat(join(jsonl, projectDir.replace(/[^a-zA-Z0-9]/g, "-"), `${sessionId}.jsonl`))
      .then((info) => info.size)
      .catch(() => 0);
    await recordPerf(`chat-history-${size}`, {
      turns: size,
      jsonlKb: Math.round(fileBytes / 1024),
      hydrateMs,
      rendererBaseMb: baseMb,
      rendererResumedMb: resumedMb,
      heapBaseMb: baseHeapMb,
      heapResumedMb: resumedHeapMb,
      streamMs,
      ...stream,
    });
  });
});
