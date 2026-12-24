import type { ElectronApplication, Page } from "@playwright/test";
import { closeApp, expect, launchApp, openProject, test as base } from "./fixtures/app.mts";

// 목업 12-03: claude를 찾지 못하면 어디를 봤는지 숨기지 않음 (가짜 CLI를 "없음"으로)
const test = base.extend({
  app: async ({ userData }, use, testInfo) => {
    const app = await launchApp(userData, testInfo.outputPath("main.log"), { ADE_FAKE_CLI_MISSING: "1" });
    await use(app);
    await closeApp(app, testInfo);
  },
});

const openSettings = async (app: ElectronApplication): Promise<Page> => {
  const opened = app.waitForEvent("window");
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()
      ?.items.flatMap((menu) => menu.submenu?.items ?? [])
      .find((entry) => entry.label === "설정…")
      ?.click();
  });
  const settings = await opened;
  await settings.waitForLoadState("domcontentloaded");
  return settings;
};

test("설정 › Claude Code: claude를 찾지 못하면 다음 행동과 확인한 곳 목록", async ({ app, window }) => {
  // 메인 창이 뜬 뒤에 설정 창 열기 (기다리는 "새 창"이 메인 창으로 잡히지 않게)
  await window.waitForLoadState("domcontentloaded");
  await expect(window.locator("body")).not.toBeEmpty({ timeout: 10_000 });
  const settings = await openSettings(app);
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "Claude Code" }).click();
  await expect(settings.getByText("claude를 찾지 못했습니다.", { exact: false })).toBeVisible({ timeout: 10_000 });
  const places = settings.getByRole("list", { name: "확인한 곳" }).getByRole("listitem");
  await expect(places).toHaveText([
    "로그인 셸 PATH",
    "~/.local/bin/claude",
    "/opt/homebrew/bin/claude",
    "/usr/local/bin/claude",
  ]);
});

// 목업 01-05·06: 대화 자리의 점검 화면에도 확인한 곳, 터미널에서 설치하고 돌아오면(창 포커스) 저절로 다시 확인
test("점검 화면: 확인한 곳 목록, 창으로 돌아오면 다시 확인해 대화로", async ({ app, window }) => {
  await openProject(window);
  const notice = window.locator("[data-component=PreflightCliMissing]");
  await expect(notice).toContainText("Claude Code를 찾지 못했습니다", { timeout: 10_000 });
  await expect(notice.getByRole("list", { name: "확인한 곳" }).getByRole("listitem").first()).toHaveText(
    "로그인 셸 PATH",
  );
  // 사용자가 터미널에서 설치함 → 앱 창으로 돌아옴
  await app.evaluate(() => {
    process.env["ADE_FAKE_CLI_MISSING"] = "0";
  });
  await window.evaluate(() => globalThis.dispatchEvent(new Event("focus")));
  await expect(notice).toHaveCount(0, { timeout: 10_000 });
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toBeEnabled({ timeout: 10_000 });
});

// 목업 01-05: 다른 곳에 설치했으면 "경로 직접 지정…"으로 설정 › Claude Code를 바로 엶 (위치를 글로만 말하지 않음)
test("점검 화면 '경로 직접 지정…'은 설정 › Claude Code로 바로 연다", async ({ app, window }) => {
  await openProject(window);
  const notice = window.locator("[data-component=PreflightCliMissing]");
  await expect(notice).toContainText("다른 곳에 설치했다면 경로를 직접 지정하세요.", { timeout: 10_000 });
  await expect(notice).not.toContainText("설정 >");
  const opened = app.waitForEvent("window");
  await notice.getByRole("button", { name: "경로 직접 지정…" }).click();
  const settings = await opened;
  await expect(settings.locator("[data-component=SettingsWindow] header h1")).toHaveText("Claude Code");
  await expect(settings.getByText("claude를 찾지 못했습니다.", { exact: false })).toBeVisible({ timeout: 10_000 });
});

// 상태 바 CLI 항목도 누를 수 있음 (사용량·TS 항목처럼): 설정 › Claude Code로 바로
test("상태 바 CLI 항목을 누르면 설정 › Claude Code", async ({ app, window }) => {
  await openProject(window);
  const item = window.locator("[data-component=CliStatusItem]");
  await expect(item).toContainText("claude 없음", { timeout: 10_000 });
  const opened = app.waitForEvent("window");
  await item.click();
  const settings = await opened;
  await expect(settings.locator("[data-component=SettingsWindow] header h1")).toHaveText("Claude Code");
});
