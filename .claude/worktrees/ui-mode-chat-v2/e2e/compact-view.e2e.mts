import { join } from "node:path";
import { expect, fillScreen, openProject, test } from "./fixtures/app.mts";

const SHOTS = join(import.meta.dirname, "..", "test-results", "qa", "chat-images");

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

  // 펼치면 제목만, 제목을 누르면 그 카드 본문
  await summary.click();
  const card = chat.locator("[data-component=ToolCard]");
  await expect(card).toBeVisible();
  await expect(card.locator("pre")).toHaveCount(0);
  await card.locator("[data-component=ToolLine]").click();
  await expect(card.locator("pre").first()).toBeVisible();
  await card.getByRole("button", { name: "접기" }).first().click();
  await expect(card.locator("pre")).toHaveCount(0);

  // 끄면 원래 카드
  await toggle.click();
  await expect(chat.locator("[data-component=CompactLane]")).toHaveCount(0);
  await expect(card).toBeVisible();
  await expect(card.locator("pre").first()).toBeVisible();
});

// 도구 결과 이미지 축소본·원본, thinking 블록마다 토큰, 간결히 보기에서 thinking까지 한 줄로
test("스크린샷: 축소본을 누르면 원본, 생각마다 토큰 따로, 간결히 보기는 생각까지 한 줄로", async ({ app, window }) => {
  await openProject(window);
  await fillScreen(app);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("스크린샷 찍어 줘");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("스크린샷을 확인했습니다.")).toBeVisible({ timeout: 15_000 });

  // 앞 블록의 토큰이 뒤 블록 값으로 바뀌지 않음
  const thinking = chat.locator("[data-component=ThinkingBlock]");
  await expect(thinking).toHaveCount(3);
  await expect(thinking.nth(0)).toContainText("약 120 토큰");
  await expect(thinking.nth(1)).toContainText("약 260 토큰");
  await expect(thinking.nth(2)).toContainText("약 80 토큰");

  const thumb = chat.locator("[data-component=ToolImages] [data-tool-image]");
  await expect(thumb).toHaveCount(1);
  await window.screenshot({ path: join(SHOTS, "01-full.png") });
  await thumb.click();
  const preview = window.locator("[data-component=AttachmentPreview] img");
  await expect(preview).toBeVisible();
  expect(await preview.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(160);
  await window.screenshot({ path: join(SHOTS, "02-preview.png") });
  await window.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);

  // 간결히 보기: 생각 → 명령 → 생각 → 캡처 → 생각이 요약 한 줄 하나로, 축소본은 그 아래
  await window.getByRole("button", { name: "간결히 보기" }).click();
  const lane = chat.locator("[data-component=CompactLane]");
  await expect(lane).toHaveCount(1);
  await expect(lane.locator("[data-component=ActivitySummary]")).toHaveText("도구 2개 · 명령 1 · 기타 1 · 생각 3");
  await expect(thinking).toHaveCount(0);
  await expect(lane.locator("[data-tool-image]")).toHaveCount(1);
  await window.screenshot({ path: join(SHOTS, "03-compact.png") });

  await lane.locator("[data-component=ActivitySummary]").click();
  await expect(thinking).toHaveCount(3);
  await window.screenshot({ path: join(SHOTS, "04-compact-expanded.png") });
});
