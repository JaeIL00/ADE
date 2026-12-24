import { execFileSync } from "node:child_process";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, openProject, runMenuCommand, test } from "./fixtures/app.mts";
import { recordPerf } from "./perf/record.mts";

test("파일 트리: 폴더를 펼치면 자식이 보이고, 밖에서 만든 파일이 반영된다 (FM-01·03)", async ({
  window,
  projectDir,
}) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await expect(tree.getByRole("treeitem", { name: /greet\.ts/ })).toBeVisible();
  // Claude가 만든 파일처럼 앱 밖에서 생성 (감시: 네이티브 1초, 폴링 2초)
  await writeFile(join(projectDir, "src", "made-by-claude.ts"), "export {};\n");
  await expect(tree.getByRole("treeitem", { name: /made-by-claude\.ts/ })).toBeVisible({ timeout: 3_000 });
});

// 파일 아이콘 (탐색기): 평소 흑백, 머물거나 키보드로 탐색하면 컬러. 클릭으로 파일을 연 뒤엔 흑백 (DS 11.3)
test("파일 아이콘: 평소 흑백, 패널에 머물면 컬러, 클릭으로 연 뒤엔 흑백, 키보드 탐색은 컬러", async ({ window }) => {
  await openProject(window);
  const icon = window.getByRole("tree", { name: "파일" }).locator("img.file-icon-quiet").first();
  const filter = (): Promise<string> => icon.evaluate((element) => getComputedStyle(element).filter);
  const chat = window.locator("[data-component=ChatPanel]");
  await chat.hover();
  await window.getByRole("textbox", { name: "메시지 입력" }).focus();
  await expect.poll(filter).toContain("grayscale");

  // 지나가는 커서(머무름 300ms 미만)에는 반응하지 않음
  await icon.hover();
  await chat.hover();
  await window.waitForTimeout(500);
  expect(await filter()).toContain("grayscale");

  // 머물면 컬러
  await icon.hover();
  await expect.poll(filter, { timeout: 3_000 }).toBe("none");

  // 파일을 클릭해 고른 뒤 커서가 떠나면 흑백으로: 클릭 포커스는 상호작용이 끝난 것으로 봄
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /README/ }).click();
  await chat.hover();
  await expect.poll(filter, { timeout: 3_000 }).toContain("grayscale");

  // 키보드로 탐색하면(:focus-visible) 커서가 밖에 있어도 컬러
  await tree.getByRole("treeitem", { name: /README/ }).focus();
  await window.keyboard.press("ArrowUp");
  await expect.poll(filter, { timeout: 3_000 }).toBe("none");
});

test("1만 파일 폴더를 펼쳐 첫 행이 1초 안에 보인다 (PRD 5.2, 가상 스크롤)", async ({ window, projectDir }) => {
  const dir = join(projectDir, "many");
  await mkdir(dir);
  await Promise.all(Array.from({ length: 10_000 }, (_, index) => writeFile(join(dir, `file-${index}.ts`), "")));
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  const started = Date.now();
  await tree.getByRole("treeitem", { name: /^many/ }).click();
  await expect(tree.getByRole("treeitem", { name: /^file-0\.ts/ })).toBeVisible();
  const elapsed = Date.now() - started;
  // 가상 스크롤: 1만 행 중 화면에 보이는 만큼만 DOM에 있음
  const rendered = await tree.getByRole("treeitem").count();
  await recordPerf("tree-10k", { firstRowMs: elapsed, renderedRows: rendered });
  expect(elapsed).toBeLessThan(1_000);
  expect(rendered).toBeLessThan(200);
});

test("보고 있는 파일이 접힌 폴더 안에 있으면 펼쳐 선택하고 그 행으로 스크롤한다", async ({ window, projectDir }) => {
  const dir = join(projectDir, "many");
  await mkdir(dir);
  await Promise.all(Array.from({ length: 300 }, (_, index) => writeFile(join(dir, `file-${index}.ts`), "")));
  await writeFile(join(dir, "zz-target.ts"), "export {};\n");
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await expect(tree.getByRole("treeitem", { name: /^many/ })).toHaveAttribute("aria-expanded", "false");
  // 팔레트로 열어 탐색기를 거치지 않음
  await window.getByRole("button", { name: /파일, 명령, 대화 검색/ }).click();
  const search = window.locator("[data-component=CommandPalette]").getByRole("combobox", { name: "팔레트 검색" });
  await search.fill("zz-target");
  await expect(window.getByRole("option", { name: /zz-target\.ts/ })).toBeVisible();
  await search.press("Enter");
  const target = tree.getByRole("treeitem", { name: /^zz-target\.ts/ });
  await expect(target).toHaveAttribute("aria-selected", "true");
  await expect(target).toBeInViewport();
  // 폴더가 펼쳐져 그 안(2단계)에 보임 — 가상 목록이라 맨 아래로 스크롤하면 위쪽 "many" 행은 DOM에서 빠지므로 대상 행으로 확인
  await expect(target).toHaveAttribute("aria-level", "2");
});

// 목업 03-02 앞글자 이동 (Finder·VS Code, WAI-ARIA tree type-ahead): 글자를 치면 그 글자로 시작하는 행으로
test("트리에서 글자를 치면 이름이 그 글자로 시작하는 행으로 가고, 같은 글자를 거듭 치면 차례로 돈다", async ({
  window,
  projectDir,
}) => {
  await writeFile(join(projectDir, "setup.sh"), "");
  await writeFile(join(projectDir, "server.ts"), "");
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  const item = (name: RegExp) => tree.getByRole("treeitem", { name });
  await expect(item(/^setup\.sh/)).toBeVisible();
  await item(/^package\.json/).click();
  // 한 번 클릭은 미리보기 탭 하나
  const tabs = window.getByRole("tablist", { name: "열린 파일" }).getByRole("tab");
  await expect(tabs).toHaveCount(1, { timeout: 15_000 });

  // 행 순서: src/ · package.json · README.md · server.ts · setup.sh — s는 지금 행 다음부터 찾고, 거듭 치면 차례로 돌며 끝에서 처음으로
  await window.keyboard.press("s");
  await expect(item(/^server\.ts/)).toHaveAttribute("aria-selected", "true");
  await window.keyboard.press("s");
  await expect(item(/^setup\.sh/)).toHaveAttribute("aria-selected", "true");
  await window.keyboard.press("s");
  await expect(item(/^src/)).toHaveAttribute("aria-selected", "true");
  await window.keyboard.press("s");
  await expect(item(/^server\.ts/)).toHaveAttribute("aria-selected", "true");

  // 잠깐 쉰 뒤 여러 글자는 이어 붙여 다듬음 (re → README.md, 대소문자 무시)
  await window.waitForTimeout(900);
  await window.keyboard.type("re");
  await expect(item(/^README\.md/)).toHaveAttribute("aria-selected", "true");
  // 글자 입력은 행만 옮기고 파일을 열지 않음 (탭은 처음 클릭한 미리보기 그대로)
  await expect(tabs).toHaveCount(1);
  await expect(tabs.first()).toContainText("package.json");
});

// 목업 03-04: Claude가 파일을 고치면 트리에서 바로 보임 — 그 행이 깜빡이고 이름 옆 "이번 대화에서 Claude가 수정" 점,
// 접힌 폴더 안을 고치면 자동으로 펼치지 않고 그 폴더 행이 깜빡임, 새 대화를 시작하면 점이 사라짐
// (Claude가 쓴 파일은 편집기에 열리고 탐색기가 그 파일까지 펼치므로, 접힌 폴더는 같은 파일을 다시 고칠 때 확인)
test("Claude가 고친 파일: 행 깜빡임·점, 접힌 폴더는 폴더가 깜빡임, 새 대화면 점이 사라짐", async ({ app, window }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  const src = tree.getByRole("treeitem", { name: /^src/ });
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  const send = async (text: string, turns: number): Promise<void> => {
    await expect(input).toBeEnabled({ timeout: 10_000 });
    await input.fill(text);
    await input.press("Enter");
    await expect(window.getByText(/이 턴에서 파일 \d+개 변경/)).toHaveCount(turns, { timeout: 15_000 });
  };
  await send("파일 만들기 v1", 1);
  const hello = tree.getByRole("treeitem", { name: /hello\.ts/ });
  await expect(hello.locator("[data-tree-flash]")).toHaveCount(1, { timeout: 10_000 });
  await expect(hello.locator("[data-component=ClaudeTouchedDot]")).toHaveCount(1);
  await expect(
    tree.getByRole("treeitem", { name: /greet\.ts/ }).locator("[data-component=ClaudeTouchedDot]"),
  ).toHaveCount(0);

  // 접은 뒤 같은 파일을 다시 고치면 그 폴더 행이 깜빡이고 펼치지 않음
  await src.click();
  await expect(src).toHaveAttribute("aria-expanded", "false");
  await send("파일 만들기 v2", 2);
  await expect(src.locator("[data-tree-flash]")).toHaveCount(1, { timeout: 10_000 });
  await expect(src).toHaveAttribute("aria-expanded", "false");

  await src.click();
  await runMenuCommand(app, "chat.new");
  await expect(hello.locator("[data-component=ClaudeTouchedDot]")).toHaveCount(0, { timeout: 10_000 });
});

// 계획 모드: 계획 파일은 프로젝트 안 .claude/plans에 써지고, 편집기에 열리며 탐색기가 그 파일까지 펼쳐 고름.
// 팀 저장소 변경으로 보이지 않게 Git은 무시
test("계획 파일: 써지면 편집기에 열리고 탐색기에서 펼쳐 선택, Git 변경에는 없음", async ({ window, projectDir }) => {
  const git = (...args: string[]): string => execFileSync("git", args, { cwd: projectDir, encoding: "utf8" });
  git("init", "-q");
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("계획 세우기");
  await input.press("Enter");
  const tabs = window.getByRole("tablist", { name: "열린 파일" }).getByRole("tab");
  await expect(tabs.filter({ hasText: "quiet-fox.md" })).toHaveAttribute("aria-selected", "true", { timeout: 15_000 });
  const tree = window.getByRole("tree", { name: "파일" });
  await expect(tree.getByRole("treeitem", { name: /^plans/ })).toHaveAttribute("aria-expanded", "true");
  await expect(tree.getByRole("treeitem", { name: /quiet-fox\.md/ })).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => git("status", "--porcelain", "--untracked-files=all")).not.toContain("plans");
});

// 목업 03-10: 펼친 빈 폴더는 "비어 있음", 읽을 수 없는 폴더는 원인 — 예전엔 빈 폴더는 아무 표시가 없고(로딩인지 모름),
// 실패한 폴더는 펼침 표시가 계속 돌았음
test("빈 폴더는 '비어 있음', 읽을 수 없는 폴더는 원인 안내 (돌기만 하지 않음)", async ({ window, projectDir }) => {
  await mkdir(join(projectDir, "emptydir"));
  await mkdir(join(projectDir, "locked"));
  await chmod(join(projectDir, "locked"), 0o000);
  try {
    await openProject(window);
    const tree = window.getByRole("tree", { name: "파일" });
    await tree.getByRole("treeitem", { name: /^emptydir/ }).click();
    const empty = tree.locator("[data-component=TreeNote][data-note=empty]");
    await expect(empty).toHaveText("비어 있음");
    await tree.getByRole("treeitem", { name: /^locked/ }).click();
    const failed = tree.locator("[data-component=TreeNote][data-note=error]");
    await expect(failed).toContainText("읽지 못함", { timeout: 10_000 });
    await expect(failed).toHaveAttribute("title", /이 폴더를 읽지 못했습니다/);
    // 펼침 표시가 계속 돌지 않음
    await expect(tree.getByRole("treeitem", { name: /^locked/ }).locator(".animate-spin")).toHaveCount(0);
  } finally {
    await chmod(join(projectDir, "locked"), 0o755);
  }
});
