import { expect, launchApp, openProject, test } from "./fixtures/app.mts";

// 사전 점검: 미로그인이면 대화 대신 안내, "터미널 열기"로 앱 안 터미널에 claude를 입력해 둠 (실행은 사용자가)
const loggedOut = test.extend({
  app: async ({ userData }, use, testInfo) => {
    const app = await launchApp(userData, testInfo.outputPath("main.log"), { ADE_FAKE_CLI_LOGGED_OUT: "1" });
    await use(app);
    await app.close();
  },
});

loggedOut("미로그인 안내에서 터미널 열기: 앱 안 터미널에 claude가 입력되어 있다", async ({ window }) => {
  await openProject(window);
  const notice = window.locator("[data-component=PreflightLogin]");
  await expect(notice).toContainText("로그인되어 있지 않습니다", { timeout: 10_000 });
  // 입력창도 "연결 중…"(기다리면 될 것처럼)이 아니라 막힌 이유와 할 일
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toHaveAttribute(
    "placeholder",
    "Claude Code에 로그인하면 대화할 수 있습니다",
  );
  await notice.getByRole("button", { name: "터미널 열기" }).click();
  const screen = window.locator("[data-component=TerminalPanel] .xterm-rows").first();
  await expect(screen).toContainText("claude", { timeout: 10_000 });
  // 셸이 프롬프트를 다 그린 뒤 입력: 프롬프트 앞에 먼저 찍힌 "claude%" 같은 중복 없이 한 번만
  await window.waitForTimeout(500);
  expect(((await screen.textContent()) ?? "").split("claude").length - 1).toBe(1);
});

// 목업 12-03b: 설정 › Claude Code의 "로그인 안 됨"도 막다른 상태가 아니게 — [터미널에서 로그인]이 메인 창 터미널에 claude를 입력해 둠
loggedOut(
  "설정 › Claude Code 로그인 안 됨: 터미널에서 로그인을 누르면 메인 창 터미널에 claude",
  async ({ app, window }) => {
    await openProject(window);
    await expect(window.locator("[data-component=PreflightLogin]")).toBeVisible({ timeout: 10_000 });
    const opened = app.waitForEvent("window");
    await app.evaluate(({ Menu }) => {
      Menu.getApplicationMenu()
        ?.items.flatMap((menu) => menu.submenu?.items ?? [])
        .find((entry) => entry.label === "설정…")
        ?.click();
    });
    const settings = await opened;
    await settings.waitForLoadState("domcontentloaded");
    await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "Claude Code" }).click();
    await expect(settings.getByText("로그인 안 됨")).toBeVisible({ timeout: 10_000 });
    await expect(settings.getByText(/메인 창 터미널에 claude를 입력해 둡니다/)).toBeVisible();
    await settings.getByRole("button", { name: "터미널에서 로그인" }).click();
    const screen = window.locator("[data-component=TerminalPanel] .xterm-rows").first();
    await expect(screen).toContainText("claude", { timeout: 10_000 });
  },
);

// 업데이트 필요: 앱 안에서 바로 업데이트(설정 › Claude Code와 같은 동작), 끝나면 다시 확인해 대화 가능
const outdated = test.extend({
  app: async ({ userData }, use, testInfo) => {
    const app = await launchApp(userData, testInfo.outputPath("main.log"), { ADE_FAKE_CLI_OUTDATED: "1" });
    await use(app);
    await app.close();
  },
});

outdated("업데이트 필요 안내에서 업데이트를 누르면 다시 확인해 대화를 시작할 수 있다", async ({ window }) => {
  await openProject(window);
  const notice = window.locator("[data-component=PreflightCliMissing]");
  await expect(notice).toContainText("업데이트가 필요합니다", { timeout: 10_000 });
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toHaveAttribute(
    "placeholder",
    "Claude Code를 업데이트하면 대화할 수 있습니다",
  );
  await notice.getByRole("button", { name: "업데이트" }).click();
  await expect(notice).toHaveCount(0, { timeout: 10_000 });
  await expect(window.locator("[data-component=EmptyChat]")).toBeVisible();
});
