import type { Locator, Page } from "@playwright/test";
import { expect, openProject, runMenuCommand, test, writeSession } from "./fixtures/app.mts";

const TURNS = 300;
const AT = new Date().toISOString();

// 질문·답 TURNS개 대화 (프롬프트 uuid u0, u1, …)
const sessionLines = (): readonly Record<string, unknown>[] =>
  Array.from({ length: TURNS }, (_, i) => [
    {
      parentUuid: i === 0 ? null : `a${i - 1}`,
      type: "user",
      uuid: `u${i}`,
      timestamp: AT,
      message: { role: "user", content: `질문 ${i}` },
    },
    {
      parentUuid: `u${i}`,
      type: "assistant",
      uuid: `a${i}`,
      timestamp: AT,
      message: { id: `m${i}`, role: "assistant", model: "x", content: [{ type: "text", text: `답 ${i}` }] },
    },
  ]).flat();

const bubble = (window: Page, n: number): Locator =>
  window.locator("[data-component=MessageRow]").filter({ hasText: new RegExp(`^질문 ${n}$`) });

// 대화 스크롤 맨 위로 (휠로 따라가기를 먼저 멈춤)
const scrollToTop = async (window: Page): Promise<void> => {
  const scroll = window.locator("[data-component=ChatScroll]");
  await scroll.hover();
  await window.mouse.wheel(0, -400);
  await scroll.evaluate((element) => (element.scrollTop = 0));
};

const resumeLongSession = async (window: Page, app: Parameters<typeof runMenuCommand>[0]): Promise<void> => {
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const row = window.locator("[data-component=SessionRow]").filter({ hasText: "질문 0" });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.getByRole("button", { name: /질문 0/ }).click();
  await expect(window.locator("[data-component=ResumeDivider]")).toBeVisible({ timeout: 15_000 });
};

const boundary = (window: Page, side: "before" | "after"): Locator =>
  window.locator(`[data-component=HistoryBoundary][data-side=${side}]`);

// 긴 대화 숨김 (채팅 2번): 마지막 150턴만 불러오고, 앞쪽은 보던 위치를 지키며 20턴씩
test("긴 대화 숨김: 이어가면 마지막 창만, 이전 턴을 불러와도 보던 턴이 제자리", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  await writeSession(userData, projectDir, "55555555-0000-4000-8000-000000000001", sessionLines());
  await resumeLongSession(window, app);
  await expect(bubble(window, TURNS - 1)).toBeVisible();

  await scrollToTop(window);
  await expect(boundary(window, "before")).toContainText("이전 대화 150턴 더 있음");
  await expect(bubble(window, 149)).toHaveCount(0);
  const first = bubble(window, 150);
  await expect(first).toBeVisible();
  const before = (await first.boundingBox())?.y ?? NaN;

  await boundary(window, "before").getByRole("button", { name: "이전 20턴 보기" }).click();
  // 불러온 턴이 바로 위에 붙음 (경계 행은 위로 밀려 화면 밖)
  await expect(bubble(window, 149)).toBeAttached();
  // 불러온 묶음 맨 위로 튀지 않고 보던 턴이 같은 자리 (새 행 측정 보정까지 기다림)
  await expect.poll(async () => Math.abs(((await first.boundingBox())?.y ?? NaN) - before)).toBeLessThanOrEqual(2);

  // 위로 올리면 불러온 턴과 줄어든 숨김 수
  await scrollToTop(window);
  await expect(boundary(window, "before")).toContainText("이전 대화 130턴 더 있음");
  await expect(bubble(window, 130)).toBeVisible();
});

test("긴 대화 숨김: 프롬프트 목록으로 처음 턴에 가고, 최신 대화로 돌아옴", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  await writeSession(userData, projectDir, "55555555-0000-4000-8000-000000000002", sessionLines());
  await resumeLongSession(window, app);
  await scrollToTop(window);
  await boundary(window, "before").getByRole("button", { name: "프롬프트 목록" }).click();

  const navigator = window.locator("[data-component=PromptNavigator]");
  await expect(navigator.getByRole("option")).toHaveCount(300);
  await expect(navigator).toContainText("300개");
  await navigator.getByRole("combobox", { name: "프롬프트 검색" }).fill("질문 0");
  await expect(navigator.getByRole("option").first()).toContainText("질문 0");
  await navigator.getByRole("combobox", { name: "프롬프트 검색" }).press("Enter");

  // 창 밖 프롬프트: 주변을 불러와 과거 보기
  await expect(bubble(window, 0)).toBeInViewport();
  await expect(boundary(window, "before")).toHaveCount(0);
  // 과거 보기 중 출구는 아래 경계의 "최신 대화로" 하나 (부유 버튼과 겹치지 않게)
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.locator("[data-component=JumpToLatest]")).toHaveCount(0);

  // 뒤 경계에서 최신 대화로: 보던 최신 창 복원
  await window.locator("[data-component=ChatScroll]").evaluate((element) => (element.scrollTop = element.scrollHeight));
  await expect(boundary(window, "after")).toContainText("이후 대화");
  await boundary(window, "after").getByRole("button", { name: "최신 대화로" }).click();
  await expect(bubble(window, TURNS - 1)).toBeInViewport();
  await expect(boundary(window, "after")).toHaveCount(0);
  await expect(chat.locator("[data-component=JumpToLatest]")).toHaveCount(0);
});

test("긴 대화 숨김: 불러와서 창이 200턴을 넘으면 바닥으로 돌아올 때 150턴으로 줄임", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  await writeSession(userData, projectDir, "55555555-0000-4000-8000-000000000003", sessionLines());
  await resumeLongSession(window, app);
  const load = boundary(window, "before").getByRole("button", { name: "이전 20턴 보기" });
  await [130, 110, 90].reduce<Promise<void>>(async (previous, hidden) => {
    await previous;
    await scrollToTop(window);
    await load.click();
    // 보던 턴 바로 위에 붙은 마지막 불러온 턴
    await expect(bubble(window, hidden + 19)).toBeAttached();
    // 읽는 중(맨 위)에는 200턴을 넘어도 줄이지 않음
    await scrollToTop(window);
    await expect(boundary(window, "before")).toContainText(`이전 대화 ${hidden}턴 더 있음`);
  }, Promise.resolve());

  await window.locator("[data-component=JumpToLatest]").click();
  await scrollToTop(window);
  await expect(boundary(window, "before")).toContainText("이전 대화 150턴 더 있음");
});
