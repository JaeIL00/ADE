import { expect, openProject, test } from "./fixtures/app.mts";

// 간결히 보기 (백로그 6): 도구 카드를 요약 한 줄로, 누르면 그 레인만 펼침
test("간결히 보기: 명령 카드가 요약 한 줄로 접히고 누르면 펼쳐짐", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const toggle = window.getByRole("button", { name: "간결히 보기" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");

  await input.fill("긴 명령 보여줘");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("명령 턴 끝")).toBeVisible({ timeout: 15_000 });
  const summary = chat.locator("[data-component=ActivitySummary]");
  await expect(summary).toHaveText("도구 1개 · 명령 1");
  await expect(chat.locator("[data-component=ToolCard]")).toHaveCount(0);

  await summary.click();
  await expect(chat.locator("[data-component=ToolCard]")).toBeVisible();

  // 끄면 원래 카드
  await toggle.click();
  await expect(chat.locator("[data-component=CompactLane]")).toHaveCount(0);
  await expect(chat.locator("[data-component=ToolCard]")).toBeVisible();
});
