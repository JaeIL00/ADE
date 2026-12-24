import type { Page } from "@playwright/test";
import { expect, openProject, test } from "./fixtures/app.mts";

// 대화 스크롤 요소의 바닥까지 남은 거리
const distanceToBottom = (window: Page): Promise<number> =>
  window
    .locator("[data-component=ChatScroll]")
    .evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight);

const send = async (window: Page, text: string): Promise<void> => {
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill(text);
  await input.press("Enter");
};

// 바닥에 있으면 도구 결과(bash 출력)가 늦게 붙어도 끝까지 따라감 (백로그 5)
test("대화 스크롤: 바닥에 있으면 bash 출력과 이후 응답까지 끝까지 따라감", async ({ window }) => {
  await openProject(window);
  await send(window, "긴 명령 보여줘");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("build line 20")).toBeVisible({ timeout: 10_000 });
  await expect(chat.getByText("명령 턴 끝")).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => distanceToBottom(window)).toBeLessThanOrEqual(4);
  await expect(chat.locator("[data-component=JumpToLatest]")).toHaveCount(0);
});

// 사용자가 위로 올리면 스트리밍 중에도 끌려 내려가지 않음 (백로그 4)
test("대화 스크롤: 스트리밍 중 위로 올리면 따라가지 않고, 최신으로를 누르면 재개", async ({ window }) => {
  await openProject(window);
  await send(window, "긴 명령 보여줘");
  const chat = window.locator("[data-component=ChatPanel]");
  const scroll = window.locator("[data-component=ChatScroll]");
  // 명령 출력은 한 요소에 여러 줄로 그려짐: "build line 1"(10~19 제외)이 들어 있으면 결과 도착
  await expect(chat.getByText(/build line 1(?!\d)/)).toBeVisible({ timeout: 10_000 });

  await scroll.hover();
  await window.mouse.wheel(0, -600);
  const jump = chat.locator("[data-component=JumpToLatest]");
  await expect(jump).toBeVisible();
  const held = await scroll.evaluate((element) => element.scrollTop);
  // 스트리밍이 이어지는 동안 위치 유지
  await window.waitForTimeout(800);
  expect(await scroll.evaluate((element) => element.scrollTop)).toBe(held);

  await jump.click();
  await expect(jump).toHaveCount(0);
  await expect(chat.getByText("명령 턴 끝")).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => distanceToBottom(window)).toBeLessThanOrEqual(4);
});

// 목업 05-11: 읽는 동안(위로 올린 뒤) 아래에 새 응답이 오면 버튼에 accent 점 + "새 응답", 새 내용이 없으면 그냥 "최신으로"
// (가상 스크롤은 옛 턴을 잴 때도 높이가 바뀌므로 높이가 아니라 대화 내용으로 판단)
test("대화 스크롤: 읽는 중 새 응답이 오면 '새 응답' 점, 없으면 '최신으로'", async ({ window }) => {
  await openProject(window);
  await send(window, "긴 명령 보여줘");
  const chat = window.locator("[data-component=ChatPanel]");
  const scroll = window.locator("[data-component=ChatScroll]");
  await expect(chat.getByText(/build line 1(?!\d)/)).toBeVisible({ timeout: 10_000 });

  // 스트리밍 중에 위로 → 이어서 온 응답 때문에 "새 응답"
  await scroll.hover();
  await window.mouse.wheel(0, -600);
  const jump = chat.locator("[data-component=JumpToLatest]");
  await expect(jump).toContainText("새 응답", { timeout: 10_000 });
  await expect(jump.locator("[data-component=JumpToLatestDot]")).toHaveCount(1);
  await jump.click();
  await expect(jump).toHaveCount(0);

  // 턴이 다 끝난 뒤 위로 → 새 내용이 없으니 "최신으로" (점 없음), 옛 턴을 재며 높이가 바뀌어도 그대로
  await expect(chat.getByText("명령 턴 끝")).toBeVisible({ timeout: 15_000 });
  await scroll.hover();
  await window.mouse.wheel(0, -900);
  await expect(jump).toContainText("최신으로");
  await window.waitForTimeout(600);
  await expect(jump.locator("[data-component=JumpToLatestDot]")).toHaveCount(0);
});

// 펼침·접기는 누른 자리 그대로: 바닥을 따라가던 중에도 누른 줄이 오르내리지 않음 (시선이 따라가지 않게)
test("대화 스크롤: 바닥에서 도구 카드를 펼쳐도 누른 제목 줄이 제자리", async ({ window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "간결히 보기" }).click();
  await send(window, "긴 명령 보여줘");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("명령 턴 끝")).toBeVisible({ timeout: 15_000 });
  await chat.locator("[data-component=ActivitySummary]").click();
  const title = chat.locator("[data-component=ToolCard] [data-expand-toggle]");
  await expect(title).toBeVisible();
  const before = (await title.boundingBox())?.y ?? 0;

  await title.click();
  await expect(chat.getByText(/build line 20/)).toBeVisible();
  // 펼친 뒤 스크롤할 내용이 생겨야 의미 있는 확인 (예전엔 여기서 바닥으로 끌려 내려가 제목이 위로 밀림)
  await expect.poll(() => distanceToBottom(window)).toBeGreaterThan(4);
  await window.waitForTimeout(500);
  expect(Math.abs(((await title.boundingBox())?.y ?? 0) - before)).toBeLessThanOrEqual(1);
});
