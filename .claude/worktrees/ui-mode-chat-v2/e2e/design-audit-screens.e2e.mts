import { execFileSync } from "node:child_process";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, fillScreen, openProject, test } from "./fixtures/app.mts";

const DIR = join(import.meta.dirname, "..", "test-results", "qa", "audit");

// 테마 고정 (캡처에는 창 vibrancy가 담기지 않아 창 배경색을 칠함, qa-screens와 같은 방식)
const setTheme = async (window: Page, theme: "light" | "dark"): Promise<void> => {
  // 시스템 외관으로 바꿔 편집기(Monaco)·터미널(xterm) 테마도 따라오게 — data-theme만 바꾸면 둘은 라이트로 남아 감사가 틀림
  await window.emulateMedia({ colorScheme: theme });
  await window.evaluate((value) => {
    document.documentElement.setAttribute("data-theme", value);
    document.documentElement.removeAttribute("data-window-focus");
    document.documentElement.style.background = "var(--bg-window)";
  }, theme);
  // 가장 긴 전환(--duration-slow 360ms)이 끝난 뒤 찍음: 짧으면 전환 중간 색이 담김
  await window.waitForTimeout(400);
};

// 같은 상태를 라이트·다크로
const capture = async (window: Page, name: string): Promise<void> => {
  await setTheme(window, "light");
  await window.screenshot({ path: join(DIR, `${name}-light.png`) });
  await setTheme(window, "dark");
  await window.screenshot({ path: join(DIR, `${name}-dark.png`) });
  await setTheme(window, "light");
};

// Git 패널이 실제 변경을 보이도록 fixture를 저장소로
const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=e2e@t", "-c", "user.name=e2e", ...args], {
    cwd,
    encoding: "utf8",
  });

// 디자인 감사용 화면 캡처: 시작 화면부터 대화·승인·Git·터미널·팔레트·설정까지 전체 화면으로 찍음 (사람이 보고 판정)
test("디자인 감사 캡처: 주요 화면 전체 (전체 화면, 라이트·다크)", async ({ app, window, projectDir }) => {
  test.setTimeout(120_000);
  git(projectDir, "init", "-q", "-b", "dev");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  await fillScreen(app);
  await window.locator("[data-component=RecentProjectRow]").first().waitFor({ timeout: 15_000 });
  await capture(window, "01-start");

  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await capture(window, "02-workspace-empty");

  await input.fill("코드 예시 보여줘");
  await input.press("Enter");
  await window.waitForTimeout(2_500);
  await input.fill("도구 많이 써줘");
  await input.press("Enter");
  await window.waitForTimeout(3_500);
  await capture(window, "03-chat-tools");

  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");
  await expect(window.locator("[data-component=ApprovalCard]").first()).toBeVisible({ timeout: 10_000 });
  await capture(window, "04-approval");

  await window.getByRole("button", { name: /^Git/ }).first().click();
  await window.waitForTimeout(500);
  await capture(window, "05-git");

  await window.getByRole("button", { name: "대화 목록" }).click();
  await window.waitForTimeout(400);
  await capture(window, "06-sessions");

  await window.getByRole("button", { name: "탐색기" }).click();
  await window.getByRole("button", { name: "하단 패널" }).click();
  await window.waitForTimeout(1_000);
  await capture(window, "07-terminal");

  await window.getByRole("button", { name: /파일, 명령, 대화 검색/ }).click();
  await window.waitForTimeout(500);
  await capture(window, "08-palette");
  await window.keyboard.press("Escape");

  const opened = app.waitForEvent("window");
  // 이름이 "설정"인 버튼만 (부분 일치면 "메시지 생성 설정…" 등과 겹침)
  await window.getByRole("button", { name: "설정", exact: true }).click();
  const settings = await opened;
  await settings.waitForLoadState("domcontentloaded");
  await settings.waitForTimeout(800);
  // 설정 창은 외관 스토어가 data-theme을 다시 적용하므로 실제 테마 컨트롤로 바꿔 찍음
  const theme = settings.getByRole("group", { name: "테마" });
  await theme.getByRole("button", { name: "라이트" }).click();
  await settings.waitForTimeout(300);
  await settings.screenshot({ path: join(DIR, "09-settings-light.png") });
  await theme.getByRole("button", { name: "다크" }).click();
  await settings.waitForTimeout(300);
  await settings.screenshot({ path: join(DIR, "09-settings-dark.png") });
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "Claude Code" }).click();
  await settings.waitForTimeout(300);
  await settings.screenshot({ path: join(DIR, "10-settings-claude-dark.png") });
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "단축키" }).click();
  await settings.waitForTimeout(300);
  await settings.screenshot({ path: join(DIR, "11-settings-shortcuts-dark.png") });
});
