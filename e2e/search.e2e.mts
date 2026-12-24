import { expect, openProject, test } from "./fixtures/app.mts";

test("코드 검색: 결과 트리, 파일 클릭으로 열면 검색 패널이 열려 있을 때만 검색어 강조", async ({ window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "코드 검색" }).click();
  await expect(window.getByLabel("검색어")).toBeFocused();
  // 입력하면 바로 검색 (⏎를 눌러야 하는 것처럼 안내하지 않음)
  await expect(window.getByText("찾을 글자를 입력하면 바로 검색합니다. ↓로 결과로 이동합니다.")).toBeVisible();
  await window.getByLabel("검색어").fill("hello");
  const results = window.getByRole("tree", { name: "검색 결과" });
  const file = results.getByRole("treeitem", { name: /greet\.ts/ });
  await expect(file).toBeVisible({ timeout: 10_000 });
  // 폴더 행(src) 아래라 파일 행에 경로를 다시 쓰지 않음: 이름 + 일치 수만
  await expect(results.getByRole("treeitem", { name: /^src/ })).toBeVisible();
  await expect(file).toHaveText(/^greet\.ts\s*\d+$/);
  await file.click();

  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("hello", { timeout: 15_000 });
  const highlights = editor.locator(".search-match");
  await expect(highlights.first()).toHaveText("hello");

  // 다른 사이드 패널로 바꾸면 강조 해제, 돌아오면 다시 강조
  await window.getByRole("button", { name: "탐색기" }).click();
  await expect(highlights).toHaveCount(0);
  await window.getByRole("button", { name: "코드 검색" }).click();
  await expect(highlights.first()).toHaveText("hello");
  // 패널에 들어오면 검색어 입력에 포커스 (접었다 다시 열어도)
  const input = window.getByLabel("검색어");
  await expect(input).toBeFocused();
  await window.getByRole("button", { name: "코드 검색" }).click();
  await window.getByRole("button", { name: "코드 검색" }).click();
  await expect(input).toBeFocused();
});

test("코드 검색: 결과 우클릭 메뉴에서 경로:줄 복사 (백로그 2)", async ({ app, window }) => {
  // 네이티브 메뉴는 누를 수 없어 popup을 가로채 항목을 기록하고 "경로:줄 복사"를 고름
  await app.evaluate(({ Menu }) => {
    const build = Menu.buildFromTemplate.bind(Menu);
    Menu.buildFromTemplate = (template) => {
      const menu = build(template);
      menu.popup = (options) => {
        (globalThis as { menuLabels?: unknown }).menuLabels = menu.items.map((item) => item.label || "-");
        menu.items.find((item) => item.label === "경로:줄 복사")?.click();
        options?.callback?.();
      };
      return menu;
    };
  });
  await openProject(window);
  await window.getByRole("button", { name: "코드 검색" }).click();
  await window.getByLabel("검색어").fill("hello");
  const results = window.getByRole("tree", { name: "검색 결과" });
  await expect(results.getByRole("treeitem", { name: /greet\.ts/ })).toBeVisible({ timeout: 10_000 });
  // 파일 행 다음이 첫 일치 줄
  const match = results.getByRole("treeitem").filter({ hasText: "hello" }).last();
  await match.click({ button: "right" });
  expect(await app.evaluate(() => (globalThis as { menuLabels?: unknown }).menuLabels)).toEqual([
    "Finder에서 보기",
    "-",
    "경로 복사",
    "상대 경로 복사",
    "경로:줄 복사",
  ]);
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toMatch(/^src\/greet\.ts:\d+$/);
});
