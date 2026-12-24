import { execFileSync } from "node:child_process";
import type { ElectronApplication, Locator, Page } from "@playwright/test";
import { expect, openProject, runMenuCommand, test } from "./fixtures/app.mts";

// 대화 탭 (작업 공간 하나에 Claude 대화 여러 개): 탭마다 agent Host가 따로, 탭 막대 끌어 놓기, 그리드는 첫 탭

const tabStrip = (window: Page): Locator =>
  window.locator("[data-workspace-scope][data-entered] [data-component=ChatTabStrip]");
const chatTabs = (window: Page): Locator => tabStrip(window).getByRole("tab");
// 보이는 대화 탭 화면
const visibleTab = (window: Page): Locator =>
  window.locator("[data-workspace-scope][data-entered] [data-chat-tab][data-active]");

const send = async (window: Page, text: string): Promise<void> => {
  const input = visibleTab(window).getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 20_000 });
  await input.fill(text);
  await input.press("Enter");
};

// Main이 아는 열린 대화 수 (agent Host 슬롯)
const resourcesOf = (window: Page) =>
  window.evaluate(async () => {
    const bridge = (globalThis as unknown as { ade: { invoke: (c: string, i: unknown) => Promise<unknown> } }).ade;
    const result = (await bridge.invoke("workspaces.resources", {})) as {
      ok: boolean;
      value: { chats: number; running: number };
    };
    return result.value;
  });

// 탭을 다른 탭 왼쪽 끝으로 끌어 놓음 (포인터 끌기)
const dragTab = async (window: Page, from: Locator, to: Locator): Promise<void> => {
  const source = await from.boundingBox();
  const target = await to.boundingBox();
  expect(source && target).toBeTruthy();
  const y = (source?.y ?? 0) + (source?.height ?? 0) / 2;
  const startX = (source?.x ?? 0) + (source?.width ?? 0) / 2;
  await window.mouse.move(startX, y);
  await window.mouse.down();
  await window.mouse.move(startX - 10, y, { steps: 2 });
  await window.mouse.move((target?.x ?? 0) + 4, y, { steps: 8 });
  await window.mouse.up();
};

test("대화 탭: [+]로 새 대화 탭 → 탭마다 따로 대화 · 끌어 놓아 순서 바꾸기 · 닫으면 Host도 정리", async ({
  window,
}) => {
  test.setTimeout(90_000);
  await openProject(window);
  await expect(chatTabs(window)).toHaveCount(1);
  await send(window, "첫 탭 질문");
  await expect(visibleTab(window).getByText("받은 메시지: 첫 탭 질문").first()).toBeVisible({ timeout: 20_000 });

  await tabStrip(window).getByRole("button", { name: "대화 탭 추가" }).click();
  await expect(chatTabs(window)).toHaveCount(2);
  await expect(chatTabs(window).nth(1)).toHaveAttribute("aria-selected", "true");
  // 새 탭은 빈 대화 (첫 탭의 대화가 보이지 않음)
  await expect(visibleTab(window).getByText("받은 메시지: 첫 탭 질문")).toHaveCount(0);
  await send(window, "둘째 탭 질문");
  await expect(visibleTab(window).getByText("받은 메시지: 둘째 탭 질문").first()).toBeVisible({ timeout: 20_000 });
  // 탭 이름은 첫 요청
  await expect(chatTabs(window).nth(1)).toContainText("둘째 탭 질문");
  await expect.poll(async () => (await resourcesOf(window)).chats, { timeout: 10_000 }).toBe(2);

  // 첫 탭으로 돌아가면 그 대화 그대로
  await chatTabs(window).first().click();
  await expect(visibleTab(window).getByText("받은 메시지: 첫 탭 질문").first()).toBeVisible();
  await expect(visibleTab(window).getByText("받은 메시지: 둘째 탭 질문")).toHaveCount(0);

  // 둘째 탭을 맨 앞으로 끌어 놓음 (끌기만으로는 탭을 고르지 않음)
  await dragTab(window, chatTabs(window).nth(1), chatTabs(window).first());
  await expect(chatTabs(window).first()).toContainText("둘째 탭 질문");
  await expect(chatTabs(window).nth(1)).toHaveAttribute("aria-selected", "true");

  // 상태 바 리소스: 응답 중/한도 · 메모리
  await expect(
    window.locator("[data-workspace-scope][data-entered] [data-component=ResourceStatusItem]"),
  ).toContainText(/대화 \d\/\d · 메모리/);

  // 둘째 탭 닫기 → 그 Host도 멈춤
  const second = chatTabs(window).first();
  await second.hover();
  await second.getByRole("button", { name: /닫기$/ }).click();
  await expect(chatTabs(window)).toHaveCount(1);
  await expect(visibleTab(window).getByText("받은 메시지: 첫 탭 질문").first()).toBeVisible();
  await expect.poll(async () => (await resourcesOf(window)).chats, { timeout: 10_000 }).toBe(1);
});

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=e2e@t", "-c", "user.name=e2e", ...args], {
    cwd,
    encoding: "utf8",
  });

// 워크트리 작업 공간 하나 더 (레일·그리드가 보이게)
const createWorkspace = async (app: ElectronApplication, window: Page): Promise<void> => {
  await runMenuCommand(app, "workspace.new");
  const sheet = window.locator("[data-component=NewWorkspaceSheet]");
  await expect(sheet).toBeVisible();
  await window.getByRole("button", { name: /만들고 시작/ }).click();
  await expect(window.locator("[data-component=WorkspaceRail] [role=tab]")).toHaveCount(2, { timeout: 20_000 });
};

test("모든 작업 공간 그리드는 첫 대화 탭을 보임 (탭 순서를 바꾸면 맨 앞 탭)", async ({ app, window, projectDir }) => {
  test.setTimeout(120_000);
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  await openProject(window);
  await send(window, "메인 첫 탭");
  await expect(visibleTab(window).getByText("받은 메시지: 메인 첫 탭").first()).toBeVisible({ timeout: 20_000 });
  await tabStrip(window).getByRole("button", { name: "대화 탭 추가" }).click();
  await send(window, "메인 둘째 탭");
  await expect(visibleTab(window).getByText("받은 메시지: 메인 둘째 탭").first()).toBeVisible({ timeout: 20_000 });
  // 그리드가 보이려면 작업 공간이 둘
  await createWorkspace(app, window);
  await runMenuCommand(app, "view.workspaces");
  const cell = window.locator('[data-component=WorkspaceGridCell][data-workspace="main"]');
  await expect(cell.getByText("받은 메시지: 메인 첫 탭").first()).toBeVisible({ timeout: 10_000 });
  await expect(cell.getByText("받은 메시지: 메인 둘째 탭")).toHaveCount(0);
  await runMenuCommand(app, "view.workspaces");

  // 메인으로 돌아가 둘째 탭을 맨 앞으로 → 그리드도 그 탭
  await window.locator('[data-component=WorkspaceRail] [role=tab][data-workspace="main"]').click();
  await dragTab(window, chatTabs(window).nth(1), chatTabs(window).first());
  await expect(chatTabs(window).first()).toContainText("메인 둘째 탭");
  await runMenuCommand(app, "view.workspaces");
  await expect(cell.getByText("받은 메시지: 메인 둘째 탭").first()).toBeVisible({ timeout: 10_000 });
  await expect(cell.getByText("받은 메시지: 메인 첫 탭")).toHaveCount(0);
});
