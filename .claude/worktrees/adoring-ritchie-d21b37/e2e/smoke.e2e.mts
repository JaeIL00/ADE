import { expect, openProject, test } from "./fixtures/app.mts";

test("시작 화면에서 최근 프로젝트를 열면 셸이 뜨고 Host가 연결된다 (끊긴 Host 경고 없음)", async ({ window }) => {
  await expect(window.locator("[data-component=WelcomeScreen]")).toBeVisible();
  await openProject(window);
  // Workspace: 파일 트리, Agent: 입력창 활성
  await expect(window.getByRole("treeitem", { name: "src" })).toBeVisible({ timeout: 15_000 });
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toBeEnabled({ timeout: 15_000 });
  await Promise.all(
    ["agent", "workspace", "pty"].map((host) => expect(window.locator(`[data-status-item="${host}"]`)).toHaveCount(0)),
  );
  await expect(window.locator("[data-component=CliStatusItem]")).toBeVisible();
});

test("Renderer에 Node API가 노출되지 않는다 (ARCH 4.1)", async ({ window }) => {
  const exposed = await window.evaluate(() => ({
    require: typeof (globalThis as { require?: unknown }).require,
    process: typeof (globalThis as { process?: unknown }).process,
    ade: typeof (globalThis as { ade?: unknown }).ade,
  }));
  expect(exposed).toEqual({ require: "undefined", process: "undefined", ade: "object" });
});

test("테스트용 앱 데이터 폴더를 쓴다", async ({ app, userData }) => {
  expect(await app.evaluate(({ app: electronApp }) => electronApp.getPath("userData"))).toBe(userData);
});
