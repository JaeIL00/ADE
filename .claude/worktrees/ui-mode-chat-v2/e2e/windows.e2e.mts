import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ElectronApplication, Page } from "@playwright/test";
import { test as base, expect, openProject, runMenuCommand } from "./fixtures/app.mts";

// 최근 목록: basic(가장 최근) · other
const test = base.extend({
  userData: async ({ projectDir }, use) => {
    const other = join(dirname(projectDir), "other");
    await cp(projectDir, other, { recursive: true });
    const dir = await mkdtemp(join(tmpdir(), "ade-e2e-data-"));
    const now = Date.now();
    const recentProjects = [
      { root: projectDir, openedAt: now },
      { root: other, openedAt: now - 60_000 },
    ];
    await writeFile(join(dir, "config.json"), JSON.stringify({ recentProjects }));
    await use(dir);
    await rm(dir, { recursive: true, force: true });
  },
});

// 새 창이 뜰 때까지 기다리며 동작 실행
const nextWindow = async (app: ElectronApplication, action: () => Promise<void>): Promise<Page> => {
  const [page] = await Promise.all([app.waitForEvent("window"), action()]);
  await page.waitForLoadState("domcontentloaded");
  return page;
};

// 메인 창 수 (설정 창 제외)
const mainWindowCount = (app: ElectronApplication): Promise<number> =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((win) => !win.isDestroyed()).length);

// 대화가 동작하는지 (창마다 Agent Host가 따로 연결됨)
const expectChatWorks = async (page: Page, text: string): Promise<void> => {
  const input = page.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 15_000 });
  await input.fill(text);
  await input.press("Enter");
  await expect(page.locator("[data-component=Markdown]").last()).toHaveText(`받은 메시지: ${text}`, {
    timeout: 10_000,
  });
};

test("새 창(⌘⇧N)에서 다른 프로젝트를 열면 두 창이 따로 동작", async ({ app, window }) => {
  await openProject(window);
  await expect(window).toHaveTitle("basic");

  const second = await nextWindow(app, () => runMenuCommand(app, "window.new"));
  // 새 창은 시작 화면에서 시작
  await second.locator("[data-component=RecentProjectRow] button", { hasText: "other" }).click();
  await second.locator("[data-component=AppShell]").waitFor({ timeout: 15_000 });
  await expect(second).toHaveTitle("other");

  await expectChatWorks(second, "둘째 창");
  await expectChatWorks(window, "첫 창");
  // 첫 창은 그대로 basic
  await expect(window.getByRole("button", { name: /^프로젝트: basic/ })).toBeVisible();
});

test("스위처의 새 창에서 열기: 새 창이 그 프로젝트로 열리고, 이미 열린 프로젝트면 새 창을 만들지 않음", async ({
  app,
  window,
}) => {
  await openProject(window);
  await window.getByRole("button", { name: /^프로젝트: basic/ }).click();
  const switcher = window.locator("[data-component=ProjectSwitcher]");
  const second = await nextWindow(app, () => switcher.getByRole("button", { name: "other 새 창에서 열기" }).click());
  await second.locator("[data-component=AppShell]").waitFor({ timeout: 15_000 });
  await expect(second.getByRole("button", { name: /^프로젝트: other/ })).toBeVisible();
  // 첫 창은 전환되지 않음
  await expect(window.getByRole("button", { name: /^프로젝트: basic/ })).toBeVisible();
  expect(await mainWindowCount(app)).toBe(2);

  // 이미 other가 열린 창이 있으면 그 창으로 이동 (새 창 없음)
  await window.getByRole("button", { name: /^프로젝트: basic/ }).click();
  await switcher.getByRole("button", { name: "other 새 창에서 열기" }).click();
  // 둘째 창에서 basic으로 전환하려 해도 첫 창으로 이동하고 둘째 창은 그대로
  await second.getByRole("button", { name: /^프로젝트: other/ }).click();
  await second.locator("[data-component=ProjectSwitcher] li", { hasText: "basic" }).getByRole("button").first().click();
  await expect(second.getByRole("button", { name: /^프로젝트: other/ })).toBeVisible();
  expect(await mainWindowCount(app)).toBe(2);
});
