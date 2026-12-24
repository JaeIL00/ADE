import { expect, openProject, test } from "./fixtures/app.mts";

// Claude가 만든 HTML을 기본 브라우저로 (백로그 7): 도구 카드·변경 요약·본문 링크
test("HTML 파일: 도구 카드 버튼과 본문 링크로 기본 브라우저에서 연다", async ({ app, window }) => {
  // 실제 브라우저를 띄우지 않도록 openExternal을 가로채 URL만 기록
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url) => {
      const store = globalThis as { opened?: string[] };
      store.opened = [...(store.opened ?? []), url];
    };
  });
  const opened = () => app.evaluate(() => (globalThis as { opened?: string[] }).opened ?? []);

  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("HTML 만들기");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("페이지를 만들었습니다.")).toBeVisible({ timeout: 10_000 });
  // 도구 줄 경로는 프로젝트 기준: 루트의 파일에 프로젝트 폴더 이름("basic/")을 달지 않음
  const header = chat.locator("[data-component=ToolCard] [data-component=ToolLine]").first();
  await expect(header).toContainText("작성 demo.html");
  await expect(header).not.toContainText("basic/");

  await chat.locator("[data-component=ToolCard]").getByRole("button", { name: "demo.html 브라우저에서 열기" }).click();
  await expect.poll(opened).toEqual([expect.stringMatching(/^file:\/\/.*\/demo\.html$/)]);

  await chat.getByRole("link", { name: "demo.html" }).click();
  await expect.poll(opened).toHaveLength(2);
  expect((await opened())[1]).toMatch(/^file:\/\/.*\/demo\.html$/);
});

// 대화의 파일 링크("src/greet.ts#L1")는 편집기에서 그 파일로 (창 열기 처리기가 거부해 아무 일도 없었음)
test("대화의 프로젝트 파일 링크를 누르면 편집기에서 연다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("링크 [greet 파일](src/greet.ts#L1)");
  await input.press("Enter");
  const link = window.locator("[data-component=ChatPanel]").getByRole("link", { name: "greet 파일" }).last();
  await expect(link).toHaveAttribute("title", "편집기에서 열기", { timeout: 10_000 });
  await link.click();
  await expect(window.getByRole("tab", { name: /^greet\.ts greet\.ts/ })).toHaveAttribute("aria-selected", "true");
});

// 인라인 코드 경로("`src/greet.ts:1`")도 눌러서 편집기로 — Claude가 링크보다 자주 쓰는 표기
test("대화의 인라인 코드 파일 경로를 누르면 편집기에서 연다, 경로가 아닌 코드는 그대로", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("경로 `src/greet.ts:1` 와 코드 `npm test`");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  const pathButton = chat.getByRole("button", { name: "src/greet.ts:1" }).last();
  await expect(pathButton).toHaveAttribute("title", "편집기에서 열기", { timeout: 10_000 });
  await expect(chat.getByRole("button", { name: "npm test" })).toHaveCount(0);
  await pathButton.click();
  await expect(window.getByRole("tab", { name: /^greet\.ts greet\.ts/ })).toHaveAttribute("aria-selected", "true");
});

// 도구 줄의 파일 경로("읽기 src/greet.ts")도 눌러서 열기
test("도구 줄의 파일 경로를 누르면 편집기에서 연다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");
  const path = window.locator("[data-component=ChatPanel]").getByRole("button", { name: "src/greet.ts" }).first();
  await expect(path).toHaveAttribute("title", "편집기에서 열기", { timeout: 10_000 });
  await path.click();
  await expect(window.getByRole("tab", { name: /^greet\.ts greet\.ts/ })).toHaveAttribute("aria-selected", "true");
});
