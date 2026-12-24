import { expect, openProject, runMenuCommand, test } from "./fixtures/app.mts";

type Recorded = { title: string; body: string; click: () => void; closed?: boolean }[];

// 알림·Dock 배지: 창이 비활성일 때 승인 대기 알림, 배지는 대기 수, 클릭하면 승인 카드로 (M5-03, PM-03)
test("창이 비활성이면 승인 대기 알림과 Dock 배지, 알림을 누르면 승인 버튼에 포커스", async ({ app, window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  // 포커스 판단을 비활성으로 고정 (Playwright 창의 포커스는 환경마다 다름)
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getFocusedWindow = () => null;
  });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");
  const card = window.locator("[data-component=ApprovalCard][data-risk=R1]");
  await expect(card).toBeVisible({ timeout: 10_000 });

  const recorded = () =>
    app.evaluate(() =>
      ((globalThis as { __adeNotifications?: Recorded }).__adeNotifications ?? []).map(({ title, body }) => ({
        title,
        body,
      })),
    );
  await expect.poll(recorded).toEqual([{ title: "승인 필요 · basic", body: expect.stringContaining("") }]);
  await expect.poll(() => app.evaluate(({ app: electronApp }) => electronApp.dock?.getBadge())).toBe("1");

  await input.focus();
  await app.evaluate(() => (globalThis as { __adeNotifications?: Recorded }).__adeNotifications?.[0]?.click());
  await expect(card.getByRole("button", { name: /이번만 허용/ })).toBeFocused();

  // 허용하면 다음 승인(Bash)이 새로 알림, 중단하면 대기가 없어져 배지 지움
  await window.keyboard.press("Enter");
  await expect.poll(async () => (await recorded()).length).toBe(2);
  await runMenuCommand(app, "chat.interrupt");
  await expect.poll(() => app.evaluate(({ app: electronApp }) => electronApp.dock?.getBadge())).toBe("");
});

// 목업 06-07: 제목은 "승인 필요 · 프로젝트", 여러 건이면 쌓지 않고 "승인 대기 N건"으로 바꿈, 앱에서 다 결정하면 알림도 닫음
test("승인 알림: 여러 건이면 이전 알림을 닫고 N건으로 갱신, 모두 결정하면 닫음, 위험 명령은 접두", async ({
  app,
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getFocusedWindow = () => null;
  });
  const recorded = () =>
    app.evaluate(() =>
      ((globalThis as { __adeNotifications?: Recorded }).__adeNotifications ?? []).map(({ title, body, closed }) => ({
        title,
        body,
        closed,
      })),
    );
  await input.fill("승인 두 건 해줘");
  await input.press("Enter");
  await expect.poll(recorded, { timeout: 10_000 }).toEqual([
    { title: "승인 필요 · basic", body: "작성 · src/form.css", closed: true },
    { title: "승인 대기 2건 · basic", body: "작성 · src/form.css", closed: false },
  ]);
  const dock = window.locator("[data-component=ApprovalDock]");
  await dock.getByRole("button", { name: /이번만 허용/ }).click();
  await dock.getByRole("button", { name: /이번만 허용/ }).click();
  // 앱에서 모두 결정 → 알림 센터의 지난 승인 알림도 닫힘
  await expect
    .poll(async () => (await recorded()).filter((notice) => notice.title.startsWith("승인")).every((n) => n.closed))
    .toBe(true);
  // 턴이 끝나야 다음 메시지가 새 턴으로 (창이 비활성이라 완료 알림으로 확인)
  await expect
    .poll(async () => (await recorded()).some((notice) => notice.title === "Claude가 응답을 마쳤습니다"), {
      timeout: 10_000,
    })
    .toBe(true);

  await input.fill("위험 명령 승인 해줘");
  await input.press("Enter");
  await expect
    .poll(async () => (await recorded()).at(-1), { timeout: 10_000 })
    .toEqual({
      title: "승인 필요 · basic",
      body: "위험한 명령 · 명령 실행: npm run build && rm -rf dist && git push --force",
      closed: false,
    });
});

test("창이 비활성일 때 턴이 끝나면 완료 알림, 누르면 입력창으로", async ({ app, window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getFocusedWindow = () => null;
  });
  await input.fill("안녕");
  await input.press("Enter");
  const recorded = () =>
    app.evaluate(() =>
      ((globalThis as { __adeNotifications?: Recorded }).__adeNotifications ?? []).map(({ title, body }) => ({
        title,
        body,
      })),
    );
  await expect.poll(recorded, { timeout: 10_000 }).toContainEqual({
    title: "Claude가 응답을 마쳤습니다",
    body: "받은 메시지: 안녕",
  });
  await window.getByRole("button", { name: "탐색기" }).focus();
  await app.evaluate(() =>
    (globalThis as { __adeNotifications?: Recorded }).__adeNotifications
      ?.find(({ title }) => title === "Claude가 응답을 마쳤습니다")
      ?.click(),
  );
  await expect(input).toBeFocused();
});
