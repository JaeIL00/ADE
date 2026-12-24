import type { Page } from "@playwright/test";
import { expect, openProject, test } from "./fixtures/app.mts";

const PROMPTS = ["긴 답변 하나", "긴 답변 둘", "긴 답변 셋"] as const;

const send = async (window: Page, text: string): Promise<void> => {
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill(text);
  await input.press("Enter");
};

/**
 * 턴 행 기준으로 대화 스크롤 위치 지정
 * @param index - 턴 index
 * @param ratio - 행 높이 대비 위치 (0 = 행 시작)
 * @param lift - 화면 높이 대비 위로 더 올릴 비율 (0.5면 행 시작이 화면 중간)
 */
const scrollToTurn = (window: Page, index: number, ratio: number, lift = 0): Promise<void> =>
  window.locator("[data-component=ChatScroll]").evaluate(
    (element, { index, ratio, lift }) => {
      const row = element.querySelector<HTMLElement>(`[data-index="${index}"]`);
      const top = row ? row.getBoundingClientRect().top - element.getBoundingClientRect().top + element.scrollTop : 0;
      element.scrollTop = top + (row?.offsetHeight ?? 0) * ratio - element.clientHeight * lift;
    },
    { index, ratio, lift },
  );

// 스크롤 중 지금 읽는 응답의 프롬프트를 상단에 고정 (채팅 고정 헤더 1)
test("프롬프트 고정 헤더: 상단 줄이 속한 턴의 프롬프트를 고정하고 누르면 그 말풍선으로 이동", async ({ window }) => {
  await openProject(window);
  const chat = window.locator("[data-component=ChatPanel]");
  const scroll = chat.locator("[data-component=ChatScroll]");
  const header = chat.locator("[data-component=StickyPrompt]");

  await PROMPTS.reduce<Promise<void>>(async (previous, prompt) => {
    await previous;
    await send(window, prompt);
    await expect(chat.getByText(`${prompt} 답 30.`)).toBeVisible({ timeout: 10_000 });
  }, Promise.resolve());

  // 바닥: 가장 최근 프롬프트와 그 턴의 상태
  await expect(header).toContainText(PROMPTS[2]);
  await expect(header.locator("[data-component=StickyPromptStatus]")).toHaveText("완료");

  // 따라가기를 멈춘 뒤 위치 지정 (프로그램 스크롤만으로는 따라가기가 유지되어 바닥으로 돌아감)
  await scroll.hover();
  await window.mouse.wheel(0, -200);

  // 둘째 턴 응답 중간: 둘째 프롬프트
  await scrollToTurn(window, 1, 0.5);
  await expect(header).toContainText(PROMPTS[1]);

  // 셋째 말풍선이 화면 중간: 상단은 둘째 턴 응답이므로 둘째 프롬프트
  await scrollToTurn(window, 2, 0, 0.5);
  await expect(scroll.getByText(PROMPTS[2], { exact: true })).toBeInViewport();
  await expect(header).toContainText(PROMPTS[1]);

  // 말풍선이 상단에 보이면 헤더 숨김
  await scrollToTurn(window, 0, 0);
  await expect(header).toHaveCount(0);

  // 헤더를 누르면 원래 말풍선이 상단에 보이고 헤더는 사라짐, 따라가기는 멈춤
  await scrollToTurn(window, 1, 0.5);
  await expect(header).toContainText(PROMPTS[1]);
  await header.getByRole("button", { name: /프롬프트로 이동/ }).click();
  await expect(scroll.getByText(PROMPTS[1], { exact: true })).toBeInViewport();
  await expect(header).toHaveCount(0);
  await expect(chat.locator("[data-component=JumpToLatest]")).toBeVisible();

  // 목록 버튼은 숨긴 턴이 없어도 띠 안에 있음
  await scrollToTurn(window, 1, 0.5);
  await expect(header.getByRole("button", { name: "프롬프트 목록" })).toBeVisible();
});

// 첨부가 있는 프롬프트: 클립 + 수로 프롬프트에 붙여, 뒤 상태 문구("완료")와 이어 읽히지 않게
test("프롬프트 고정 헤더: 첨부 수는 클립 아이콘으로, 상태와 섞이지 않음", async ({ window }) => {
  await openProject(window);
  await window
    .getByRole("tree", { name: "파일" })
    .getByRole("treeitem", { name: /README\.md/ })
    .click();
  // 보고 있는 파일은 제안이라(UX-AUDIT C3) 눌러서 함께 보냄
  const active = window.locator("[data-component=ActiveFileCard]");
  await expect(active).toBeVisible({ timeout: 10_000 });
  await active.getByRole("button").click();
  await expect(active).toHaveAttribute("data-enabled", "true");
  await send(window, "긴 답변 하나");
  const chat = window.locator("[data-component=ChatPanel]");
  const header = chat.locator("[data-component=StickyPrompt]");
  await expect(header.locator("[data-component=StickyPromptStatus]")).toHaveText("완료", { timeout: 10_000 });
  await expect(header.locator("[data-component=StickyAttachments]")).toHaveText("1");
  await expect(header).not.toContainText("첨부 1");
});
