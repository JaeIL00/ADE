import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, openProject, test } from "./fixtures/app.mts";

// 편집기 글자에 칠해진 서로 다른 색 수 (문법 강조가 살아 있는지)
const tokenColors = (window: Page): Promise<number> =>
  window.evaluate(
    () =>
      new Set(
        [...document.querySelectorAll(".monaco-editor .view-line span span")].map((s) => getComputedStyle(s).color),
      ).size,
  );

const openSrcFile = async (window: Page, name: RegExp): Promise<Locator> => {
  const tree = window.getByRole("tree", { name: "파일" });
  const src = tree.getByRole("treeitem", { name: /^src/ });
  (await src.getAttribute("aria-expanded")) !== "true" && (await src.click());
  await tree.getByRole("treeitem", { name }).click();
  return window.locator(".monaco-editor").first();
};

// 줄 안 낱말 가운데를 ⌘클릭 (토큰 span은 같은 색끼리 합쳐져 낱말만 따로 잡을 수 없음, 고정폭 글꼴)
const metaClickWord = async (line: Locator, word: string): Promise<void> => {
  // 줄 div는 편집기 폭 전체라 글자 폭은 안쪽 span으로 잼
  const content = line.locator("> span");
  await expect(content).toBeVisible();
  const box = await content.boundingBox();
  const text = (await content.textContent())?.replace(/\u00a0/g, " ") ?? "";
  const index = text.indexOf(word);
  expect(index, `${word} in ${text}`).toBeGreaterThanOrEqual(0);
  const width = (box?.width ?? 0) / text.length;
  await content.click({
    modifiers: ["Meta"],
    position: { x: (index + word.length / 2) * width, y: (box?.height ?? 0) / 2 },
  });
};

// 다크로 바꿔도 색이 남고 (예전엔 두 번째 테마부터 모두 평문), 처음 싣지 않은 언어(java)도 열면 강조
test("문법 강조: 외관을 바꿔도 색이 유지되고, java 같은 언어도 열면 강조된다", async ({ window, projectDir }) => {
  await writeFile(
    join(projectDir, "src", "probe.tsx"),
    'import { greet } from "./greet";\n// 주석\nexport const A = (n: number): string => `x${n}` + greet("a");\n',
  );
  await writeFile(
    join(projectDir, "src", "Main.java"),
    'public class Main {\n  // 주석\n  public static void main(String[] args) { System.out.println("hi" + 1); }\n}\n',
  );
  await openProject(window);
  const editor = await openSrcFile(window, /probe\.tsx/);
  await expect(editor).toContainText("주석", { timeout: 15_000 });
  await expect.poll(() => tokenColors(window)).toBeGreaterThan(4);

  await window.emulateMedia({ colorScheme: "dark" });
  await expect(window.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect.poll(() => tokenColors(window)).toBeGreaterThan(4);

  await openSrcFile(window, /Main\.java/);
  await expect(editor).toContainText("System", { timeout: 15_000 });
  await expect.poll(() => tokenColors(window), { timeout: 10_000 }).toBeGreaterThan(3);
});

// 보고 있는 파일 + 선택한 줄: 커서만 두면 파일만, 선택하면 카드 이름이 파일:줄, 보낼 때 @경로 (줄)
test("보고 있는 파일은 선택한 줄을 담아 보낸다 (커서만 두면 파일만)", async ({ window, projectDir }) => {
  await writeFile(
    join(projectDir, "src", "lines.ts"),
    "export const a = 1;\nexport const b = 2;\nexport const c = 3;\n",
  );
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const editor = await openSrcFile(window, /lines\.ts/);
  const card = window.locator("[data-component=ActiveFileCard]");
  // 열기만 하면 줄 없음
  await expect(card).toContainText("lines.ts");
  await expect(card).not.toContainText("lines.ts:");

  // 커서만 옮기면 줄 없음
  await editor.locator(".view-line").nth(1).click();
  await window.keyboard.press("Home");
  await expect(card).not.toContainText("lines.ts:");
  // 한 줄 안을 선택하면 그 줄, 아래로 넓히면 범위
  await window.keyboard.press("Shift+End");
  await expect(card).toContainText("lines.ts:2");
  await window.keyboard.press("Shift+ArrowDown");
  await expect(card).toContainText("lines.ts:2-3");

  await card.getByRole("button").click();
  await input.fill("이 부분 봐줘");
  await input.press("Enter");
  const turns = window.locator("[data-component=ChatPanel] [data-component=AssistantTurn]");
  await expect(turns.first()).toContainText("@src/lines.ts (2-3줄)", { timeout: 10_000 });
});

// ⌘클릭 정의로 이동 (TS 진단 서버): 같은 파일이면 그 줄로, import한 이름이면 정의 파일을 열어 그 줄로
test("⌘클릭으로 import한 함수·같은 파일 상수의 정의로 이동한다", async ({ window, projectDir }) => {
  await writeFile(
    join(projectDir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }),
  );
  await writeFile(join(projectDir, "src", "lib.ts"), "// 인사\n\nexport const hello = (): number => 1;\n");
  await writeFile(
    join(projectDir, "src", "main.ts"),
    'import { hello } from "./lib";\nconst LOCAL_VALUE = 2;\n\nexport const total = hello() + LOCAL_VALUE;\n',
  );
  await openProject(window);
  const editor = await openSrcFile(window, /main\.ts/);
  await expect(editor).toContainText("LOCAL_VALUE", { timeout: 15_000 });
  await expect(window.locator("[data-component=TsStatusItem]")).toContainText(/TS 7/, { timeout: 20_000 });
  const lastLine = editor.locator(".view-line", { hasText: "export const total" });
  const activeLine = (): Promise<string | null | undefined> =>
    window.evaluate(() => document.querySelector(".monaco-editor .line-numbers.active-line-number")?.textContent);

  // 같은 파일: 2줄로
  await metaClickWord(lastLine, "LOCAL_VALUE");
  await expect.poll(activeLine).toBe("2");

  // 다른 파일: lib.ts 탭이 열리고 3줄로
  await metaClickWord(lastLine, "hello");
  await expect(window.getByRole("tab", { name: /lib\.ts/, selected: true })).toBeVisible({ timeout: 10_000 });
  await expect.poll(activeLine).toBe("3");
});
