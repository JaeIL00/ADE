import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, fillScreen, openProject, test } from "./fixtures/app.mts";

const DIR = join(import.meta.dirname, "..", "test-results", "qa", "overview");

// 테마 고정 (캡처에는 창 vibrancy가 담기지 않아 창 배경색을 칠함, qa-screens와 같은 방식)
const setTheme = async (window: Page, theme: "light" | "dark"): Promise<void> => {
  await window.evaluate((value) => {
    document.documentElement.setAttribute("data-theme", value);
    document.documentElement.removeAttribute("data-window-focus");
    document.documentElement.style.background = "var(--bg-window)";
  }, theme);
  await window.waitForTimeout(150);
};

// 같은 상태를 라이트·다크로
const capture = async (window: Page, name: string): Promise<void> => {
  await setTheme(window, "light");
  await window.screenshot({ path: join(DIR, `${name}-light.png`) });
  await setTheme(window, "dark");
  await window.screenshot({ path: join(DIR, `${name}-dark.png`) });
  await setTheme(window, "light");
};

// 디자인 검수용 화면 캡처 (M0-S15): 창을 화면 전체로 키워 대화 개요·질문 카드·백그라운드 전환 상태를 찍음
test("디자인 검수 캡처: 대화 개요·질문 카드·백그라운드 작업 (전체 화면, 라이트·다크)", async ({ app, window }) => {
  test.setTimeout(90_000);
  await fillScreen(app);
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await window.getByRole("button", { name: "대화 개요" }).click();
  await capture(window, "01-overview-empty");

  // 질문 2개 (하나 고르기 + 여러 개 고르기), 미리보기 있는 선택지 선택
  await input.fill("여러 가지 질문해 줘");
  await input.press("Enter");
  const card = window.locator("[data-component=QuestionCard]");
  await expect(card.getByText("어떤 색으로 만들까요?")).toBeVisible({ timeout: 10_000 });
  await capture(window, "02-question-step1");
  await card.getByRole("radio", { name: /빨강/ }).click();
  await capture(window, "03-question-step1-selected");
  await card.getByRole("button", { name: /다음/ }).click();
  await card.getByRole("checkbox", { name: /제목/ }).click();
  await card.getByRole("checkbox", { name: /색 견본/ }).click();
  await capture(window, "03-question-step2-selected");
  await card.getByRole("button", { name: /답변 보내기/ }).click();
  await expect(window.getByText("빨강으로 color.html을 만들었습니다.")).toBeVisible({ timeout: 10_000 });
  await capture(window, "04-overview-done");

  // 실행 중인 서브에이전트 카드의 "백그라운드로" → 백그라운드 작업
  await input.fill("에이전트 실행해서 구조 조사해");
  await input.press("Enter");
  const button = window.locator("[data-component=BackgroundButton]");
  await expect(button).toBeVisible({ timeout: 10_000 });
  await capture(window, "05-agent-foreground");
  await button.click();
  await expect(window.getByText("조사는 백그라운드에서 이어집니다.")).toBeVisible({ timeout: 10_000 });
  await capture(window, "06-agent-background");
  await window.getByRole("button", { name: "작업 탭에서 보기" }).click();
  await expect(window.locator("[data-component=JobRow]").first()).toBeVisible();
  await expect(window.locator("[data-component=OverviewJob]").first()).toHaveAttribute("data-status", "completed", {
    timeout: 5_000,
  });
  await capture(window, "07-jobs-tab-done");
});
