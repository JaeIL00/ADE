import { expect, openProject, runMenuCommand, test, writeSession } from "../fixtures/app.mts";
import { recordPerf } from "./record.mts";

const median = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? NaN;

// 첫 토큰 추가 지연 (PRD 8: CLI 대비 300ms 이내): 가짜 Agent Host는 바로 스트리밍하므로 측정값 = 앱 경로(IPC·델타 묶음·렌더) 지연
test("첫 토큰: ⏎부터 첫 응답 글자가 화면에 보이기까지 앱이 더하는 지연 @perf", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const samples = await [1, 2, 3, 4, 5].reduce<Promise<readonly number[]>>(async (acc, n) => {
    const done = await acc;
    await input.fill(`측정 ${n}`);
    // ⏎ 직전부터 해당 응답 텍스트가 DOM에 나타날 때까지 (페이지 시계)
    const elapsed = window.evaluate(
      (expected) =>
        new Promise<number>((resolve) => {
          const started = performance.now();
          const observer = new MutationObserver(() => {
            const found = document.body.innerText.includes(expected);
            found && observer.disconnect();
            found && resolve(performance.now() - started);
          });
          observer.observe(document.body, { childList: true, subtree: true, characterData: true });
        }),
      `받은 메시지: 측정 ${n}`,
    );
    await input.press("Enter");
    return [...done, await elapsed];
  }, Promise.resolve([]));
  const firstTokenMs = Math.round(median(samples));
  await recordPerf("first-token", { firstTokenMedianMs: firstTokenMs, samples: samples.map(Math.round).join(",") });
  expect(firstTokenMs).toBeLessThan(300);
});

// 메시지 1,000개 (사용자 500 + 응답 500): 이어가기 시간, 가상 스크롤 DOM 수, 스크롤 프레임
// 긴 대화 숨김 이후로는 마지막 150턴 창만 불러옴 (docs/plans/chat-sticky-prompt-history-window.md)
test("메시지 1,000개 대화: 불러오기·스크롤이 끊기지 않음 @perf", async ({ app, window, userData, projectDir }) => {
  const sessionId = "33333333-0000-4000-8000-000000000001";
  const at = new Date().toISOString();
  const body =
    "로그인 폼을 만들고 검증을 추가했습니다.\n\n- 이메일 형식 확인\n- 비밀번호 8자 이상\n\n```ts\nexport const ok = true;\n```";
  await writeSession(
    userData,
    projectDir,
    sessionId,
    Array.from({ length: 500 }, (_, i) => [
      {
        parentUuid: i === 0 ? null : `a${i - 1}`,
        type: "user",
        uuid: `u${i}`,
        timestamp: at,
        message: { role: "user", content: `질문 ${i}` },
      },
      {
        parentUuid: `u${i}`,
        type: "assistant",
        uuid: `a${i}`,
        timestamp: at,
        message: { id: `m${i}`, role: "assistant", model: "x", content: [{ type: "text", text: `${body} ${i}` }] },
      },
    ]).flat(),
  );
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const row = window.locator("[data-component=SessionRow]").filter({ hasText: "질문 0" });
  await expect(row).toBeVisible({ timeout: 10_000 });
  const started = Date.now();
  await row.getByRole("button", { name: /질문 0/ }).click();
  await expect(window.locator("[data-component=ResumeDivider]")).toBeVisible({ timeout: 20_000 });
  const hydrateMs = Date.now() - started;
  // 사용자처럼 휠로 먼저 올려 바닥 따라가기를 멈춤 (프로그램 스크롤만으로는 측정 보정 때마다 바닥으로 돌아감)
  await window.locator("[data-component=ChatScroll]").hover();
  await window.mouse.wheel(0, -400);

  // 맨 위까지 400px씩 끌어올리며 프레임 간격 기록 (가상 스크롤이 높이를 측정하며 늘어남)
  const frames = await window.evaluate(async () => {
    const scroller = document.querySelector<HTMLElement>("[data-component=ChatScroll]");
    const deltas: number[] = [];
    const step = (last: number): Promise<void> =>
      new Promise((resolve) =>
        requestAnimationFrame((now) => {
          deltas.push(now - last);
          scroller && (scroller.scrollTop = Math.max(0, scroller.scrollTop - 400));
          resolve();
        }),
      );
    // 맨 위에 닿을 때까지 (최대 2,000프레임)
    const run = async (count: number, last: number): Promise<void> =>
      count === 0 || scroller?.scrollTop === 0 ? undefined : (await step(last), run(count - 1, performance.now()));
    await run(2_000, performance.now());
    const sorted = [...deltas].sort((a, b) => a - b);
    return {
      count: deltas.length,
      p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
      max: sorted.at(-1) ?? 0,
      turnsInDom: document.querySelectorAll("[data-component=AssistantTurn]").length,
      atTop: (scroller?.scrollTop ?? -1) === 0,
    };
  });
  await recordPerf("chat-1000", {
    hydrateMs,
    frameP95Ms: Math.round(frames.p95),
    frameMaxMs: Math.round(frames.max),
    frames: frames.count,
    turnsInDom: frames.turnsInDom,
  });
  // 실제로 맨 위까지 스크롤했는지: 긴 대화 숨김으로 마지막 150턴만 있고 그 위는 숨긴 턴 경계
  expect(frames.atTop).toBe(true);
  await expect(window.locator("[data-component=HistoryBoundary]")).toContainText("이전 대화 350턴 더 있음");
  await expect(window.locator("[data-component=MessageRow]").filter({ hasText: /^질문 350$/ })).toBeVisible();
  expect(frames.turnsInDom).toBeLessThan(60);
  expect(frames.p95).toBeLessThan(50);
  expect(hydrateMs).toBeLessThan(3_000);
});
