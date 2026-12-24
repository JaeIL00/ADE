import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, openProject, runMenuCommand, test } from "./fixtures/app.mts";

const must = <T,>(value: T | null | undefined, message: string): T => {
  expect(value, message).toBeTruthy();
  return value as T;
};

test("파일을 열어 편집하고 ⌘S로 저장한다 (ED-01·02)", async ({ window, projectDir }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /greet\.ts/ }).click();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("hello", { timeout: 15_000 });
  await editor.click();
  await window.keyboard.press("Meta+End");
  await window.keyboard.type("\n// edited");
  await expect(window.getByLabel("저장 안 됨")).toBeVisible();
  await window.keyboard.press("Meta+s");
  await expect(window.getByLabel("저장 안 됨")).toHaveCount(0);
  expect(await readFile(join(projectDir, "src", "greet.ts"), "utf8")).toContain("// edited");
});

// 저장 확인 (목업 04-15 ③): 토스트 없이 상태 바에 "저장됨 · 시각"이 2초 보인 뒤 사라짐, 다시 저장하면 다시 보임
test("⌘S로 저장하면 상태 바에 '저장됨 · 시각'이 잠깐 보였다가 구분선과 함께 사라진다", async ({ window }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /greet\.ts/ }).dblclick();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("hello", { timeout: 15_000 });
  const statusBar = window.locator("[data-component=StatusBar]");
  const notice = statusBar.getByRole("status").filter({ hasText: "저장됨" });
  await expect(notice).toHaveCount(0);

  await editor.click();
  await window.keyboard.press("Meta+End");
  await window.keyboard.type("\n// edited");
  await window.keyboard.press("Meta+s");
  await expect(notice).toHaveText(/^저장됨 · \d{2}:\d{2}$/);
  await expect(notice).toHaveAttribute("title", "src/greet.ts");
  // 일상 동작은 조용하게: 토스트 없음
  await expect(window.locator("[data-component=ToastTitle]")).toHaveCount(0);
  // 2초 + 페이드 뒤 항목이 비어 구분선까지 숨음
  await expect(notice).toHaveCount(0, { timeout: 5_000 });
  await expect(statusBar.locator("[data-status-item=saved]")).toBeHidden();

  await window.keyboard.type(" again");
  await window.keyboard.press("Meta+s");
  await expect(notice).toBeVisible();
});

test("외부 수정: 저장 안 한 변경이 없으면 다시 불러오고, 있으면 충돌 배너 (ED-03)", async ({ window, projectDir }) => {
  const file = join(projectDir, "src", "greet.ts");
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /greet\.ts/ }).click();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("hello", { timeout: 15_000 });

  await writeFile(file, "export const changedByClaude = 1;\n");
  await expect(editor).toContainText("changedByClaude", { timeout: 4_000 });

  await editor.click();
  await window.keyboard.type("// mine ");
  await writeFile(file, "export const secondChange = 2;\n");
  const banner = window.getByRole("alert").filter({ hasText: "다른 곳에서 이 파일이 수정되었습니다" });
  await expect(banner).toBeVisible({ timeout: 4_000 });
  await banner.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(editor).toContainText("secondChange");
  await expect(banner).toHaveCount(0);
});

// 뒤에 있는 탭(편집기가 안 그려짐)이 바깥에서 바뀌면 다시 앞으로 올 때 새 내용 — 예전엔 남은 모델의 옛 본문이 보였고 저장하면 덮어썼음
test("외부 수정: 뒤에 있던 탭도 다시 열면 디스크의 새 내용", async ({ window, projectDir }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  const tabs = window.getByRole("tablist", { name: "열린 파일" }).getByRole("tab");
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /greet\.ts/ }).dblclick();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("hello", { timeout: 15_000 });
  await tree.getByRole("treeitem", { name: /package\.json/ }).dblclick();
  await expect(editor).toContainText('"name"');

  // greet.ts가 뒤에 있는 동안 바뀜. 뒤이은 package.json 변경이 보이면 앞선 변경도 반영된 것
  await writeFile(join(projectDir, "src", "greet.ts"), "export const changedWhileHidden = 1;\n");
  await writeFile(join(projectDir, "package.json"), '{ "name": "eventsArrived" }\n');
  await expect(editor).toContainText("eventsArrived", { timeout: 4_000 });

  await tabs.filter({ hasText: "greet.ts" }).click();
  await expect(editor).toContainText("changedWhileHidden");
  await expect(editor).not.toContainText("hello");
  // 고쳐 저장해도 바깥 변경을 지우지 않음
  await editor.click();
  await window.keyboard.press("Meta+End");
  await window.keyboard.type("// mine");
  await window.keyboard.press("Meta+s");
  await expect(window.getByLabel("저장 안 됨")).toHaveCount(0);
  const saved = await readFile(join(projectDir, "src", "greet.ts"), "utf8");
  expect(saved).toContain("changedWhileHidden");
  expect(saved).not.toContain("hello");
});

// 바이너리·대용량 (ED-05, 목업 04-08): 무엇인지(형식·크기)와 열 길(기본 앱·Finder), 실행될 수 있는 파일은 Main이 거부
test("바이너리 파일은 형식·크기와 기본 앱·Finder로 여는 길, 실행 파일은 열지 않음", async ({
  app,
  window,
  projectDir,
}) => {
  await writeFile(join(projectDir, "app.wasm"), Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01]));
  await writeFile(join(projectDir, "server"), Buffer.from([0xcf, 0xfa, 0x00, 0xfe]));
  await chmod(join(projectDir, "server"), 0o755);
  // 실제 앱·Finder를 띄우지 않고 기록만
  await app.evaluate(({ shell }) => {
    const record = globalThis as { opened?: string[]; revealed?: string };
    record.opened = [];
    shell.openPath = async (path) => (record.opened?.push(path), "");
    shell.showItemInFolder = (path) => void (record.revealed = path);
  });
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /app\.wasm/ }).click();
  const guard = window.locator("[data-component=FileGuard]");
  await expect(guard).toContainText("바이너리 파일은 표시할 수 없습니다", { timeout: 15_000 });
  await expect(guard).toContainText("WebAssembly · 5B");
  await expect(guard.locator("[data-icon]").first()).toHaveAttribute("data-icon", "fileBinary");

  await guard.getByRole("button", { name: "기본 앱으로 열기" }).click();
  await expect
    .poll(() => app.evaluate(() => (globalThis as { opened?: string[] }).opened))
    .toEqual([expect.stringMatching(/\/app\.wasm$/)]);
  await guard.getByRole("button", { name: "Finder에서 보기" }).click();
  await expect.poll(() => app.evaluate(() => (globalThis as { revealed?: string }).revealed)).toMatch(/\/app\.wasm$/);

  // 실행 비트가 있는 바이너리: 열지 않고 이유 + 다음 행동
  await tree.getByRole("treeitem", { name: /^server/ }).click();
  await expect(guard).toContainText("바이너리 파일 · 4B");
  await guard.getByRole("button", { name: "기본 앱으로 열기" }).click();
  await expect(window.locator("[data-component=ToastTitle]")).toContainText(
    "실행될 수 있는 파일이라 앱에서 열지 않습니다",
  );
  expect(await app.evaluate(() => (globalThis as { opened?: string[] }).opened)).toHaveLength(1);
});

test("5MB를 넘는 파일은 크기 비교와 이유, 같은 열기 길", async ({ window, projectDir }) => {
  await writeFile(join(projectDir, "bundle.js.map"), "x".repeat(7_400_000));
  await openProject(window);
  await window
    .getByRole("tree", { name: "파일" })
    .getByRole("treeitem", { name: /bundle\.js\.map/ })
    .click();
  const guard = window.locator("[data-component=FileGuard]");
  await expect(guard).toContainText("파일이 커서 열지 않았습니다", { timeout: 15_000 });
  await expect(guard).toContainText("7.4MB > 5MB");
  await expect(guard).toContainText("큰 파일은 에디터와 Claude의 응답을 느리게 만듭니다.");
  await expect(guard.getByRole("button", { name: "기본 앱으로 열기" })).toBeVisible();
});

test("저장 안 한 탭을 닫으면 확인: 저장 안 함은 쓰지 않고 닫고, 저장은 저장 후 닫는다", async ({
  window,
  projectDir,
}) => {
  const file = join(projectDir, "src", "greet.ts");
  const original = await readFile(file, "utf8");
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /greet\.ts/ }).click();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("hello", { timeout: 15_000 });

  // 저장 안 함
  await editor.click();
  await window.keyboard.type("// discard ");
  await window.getByRole("button", { name: "greet.ts 닫기" }).click();
  const dialog = window.getByRole("alertdialog", { name: /greet\.ts의 변경 사항을 저장할까요/ });
  await expect(dialog.getByRole("button", { name: "저장", exact: true })).toBeFocused();
  await dialog.getByRole("button", { name: "저장 안 함" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(window.getByRole("tab", { name: /greet\.ts/ })).toHaveCount(0);
  expect(await readFile(file, "utf8")).toBe(original);

  // 저장
  await tree.getByRole("treeitem", { name: /greet\.ts/ }).click();
  await expect(editor).toContainText("hello", { timeout: 15_000 });
  await editor.click();
  await window.keyboard.type("// keep ");
  await window.getByRole("button", { name: "greet.ts 닫기" }).click();
  // 대화상자가 "저장"에 포커스를 옮긴 뒤 Enter (열리는 도중의 Enter는 아무 버튼에도 가지 않음)
  await expect(dialog.getByRole("button", { name: "저장", exact: true })).toBeFocused();
  await window.keyboard.press("Enter");
  // 모달이 열려 있는 동안 바깥 요소는 접근성 트리에서 숨겨지므로 닫힌 뒤 확인
  await expect(dialog).toHaveCount(0);
  await expect(window.getByRole("tab", { name: /greet\.ts/ })).toHaveCount(0);
  expect(await readFile(file, "utf8")).toContain("// keep");
});

test("기본 편집 기능: ⌘F 찾기·⌘/ 주석·한국어 우클릭 메뉴, 앱 전역 키(⌘K)는 에디터가 가로채지 않음", async ({
  window,
}) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /greet\.ts/ }).click();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("hello", { timeout: 15_000 });
  // 창 크기에 따라 좌표가 줄 번호 칸에 걸리지 않게 첫 줄 자체를 누름
  const firstLine = editor.locator(".view-line").first();
  await firstLine.click();

  await window.keyboard.press("Meta+f");
  await window.keyboard.type("name");
  await expect(window.locator(".find-widget.visible")).toBeVisible();
  await expect(window.locator(".find-widget .matchesCount")).toHaveText(/^2의 [12]$/);
  await window.keyboard.press("Escape");
  await expect(window.locator(".find-widget.visible")).toHaveCount(0);

  await firstLine.click();
  await window.keyboard.press("Meta+/");
  await expect(firstLine).toHaveText(/^\/\/\sexport\sconst\sgreet/);
  await window.keyboard.press("Meta+z");
  await expect(firstLine).toHaveText(/^export\sconst\sgreet/);

  // 선택 후 우클릭: 앱 동작이 맨 위, Monaco 기본 동작은 한국어
  await window.keyboard.press("Home");
  await window.keyboard.press("Shift+End");
  await firstLine.click({ button: "right" });
  const menu = window.locator(".monaco-menu .action-label");
  await expect(menu.first()).toHaveText("선택 영역을 채팅에 첨부");
  await expect(menu.filter({ hasText: "복사" })).toHaveCount(1);
  await window.keyboard.press("Escape");

  // ⌘K는 Monaco 연속 키(⌘K ⌘C 등)의 시작이지만, 막지 않아야 앱 메뉴(명령 팔레트)가 받음
  // 이벤트를 저장해 두고 전달이 끝난 뒤 읽음 (기록 시점엔 아직 Monaco가 처리 전)
  await firstLine.click();
  await window.evaluate(() => {
    const store = window as unknown as { keyK?: KeyboardEvent };
    document.addEventListener("keydown", (event) => void (event.code === "KeyK" && (store.keyK = event)), true);
  });
  await window.keyboard.press("Meta+k");
  expect(await window.evaluate(() => (window as unknown as { keyK?: KeyboardEvent }).keyK?.defaultPrevented)).toBe(
    false,
  );
});

// 선택 → 채팅 (목업 04-09): 마우스로 고르면 선택 끝 아래 "채팅에 첨부 ⌘L" — 터미널 선택 버튼과 같은 모양·문구
test("코드를 여러 줄 고르면 끝 줄 아래 '채팅에 첨부' 버튼, 누르면 선택 카드와 입력창 포커스", async ({
  window,
  projectDir,
}) => {
  await writeFile(
    join(projectDir, "src", "sum.ts"),
    [
      "// 합계",
      "export const sum = (a: number, b: number): number => {",
      "  const total = a + b;",
      "  return total;",
      "};",
      "",
    ].join("\n"),
  );
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /sum\.ts/ }).dblclick();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("return total", { timeout: 15_000 });
  const lines = editor.locator(".view-line");
  const float = window.locator("[data-component=SelectionActions]");

  // 낱말만 두 번 클릭: 버튼 없음 (이름 바꾸기·복사마다 뜨면 소음)
  // Monaco는 줄 DOM을 재사용해 순서가 화면 순서와 다를 수 있어 글로 찾음 (공백은 nbsp)
  const line = (pattern: RegExp) => lines.filter({ hasText: pattern });
  // 미리보기 탭을 고정하는 동안 편집기가 줄을 다시 그려 잰 순간 상자가 빌 수 있음: 잡힐 때까지 다시 잼
  const boxOf = async (pattern: RegExp, name: string) => {
    const found: { box: { x: number; y: number; width: number; height: number } | null } = { box: null };
    await expect(async () => {
      found.box = await line(pattern).boundingBox({ timeout: 1_000 });
      expect(found.box, name).not.toBeNull();
    }).toPass({ timeout: 10_000 });
    return must(found.box, name);
  };
  const word = await boxOf(/const\stotal/, "3줄 없음");
  await window.mouse.dblclick(word.x + 80, word.y + word.height / 2);
  await expect(editor.locator(".selected-text").first()).toBeAttached();
  await expect(float).toHaveCount(0);

  // 2~4줄을 끌어 선택 → 끝 줄 바로 아래 버튼
  const from = await boxOf(/^export\sconst\ssum/, "2줄 없음");
  const to = await boxOf(/return\stotal/, "4줄 없음");
  await window.mouse.move(from.x + 2, from.y + from.height / 2);
  await window.mouse.down();
  await window.mouse.move(to.x + 120, to.y + to.height / 2, { steps: 6 });
  await expect(float).toHaveCount(0);
  await window.mouse.up();
  await expect(float).toBeVisible();
  await expect(float).toContainText("채팅에 첨부");
  const button = must(await float.boundingBox(), "버튼 없음");
  const gap = button.y - (to.y + to.height);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(24);

  await float.click();
  const card = window.locator("[data-component=Composer] [data-component=AttachmentCard][data-kind=selection]");
  await expect(card).toContainText("sum.ts");
  await expect(card).toContainText("2–4줄");
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toBeFocused();
  await expect(float).toHaveCount(0);

  // 키보드 선택(⇧↓)에도 보이고 Esc로 사라짐
  await line(/합계/).click();
  await window.keyboard.press("Home");
  await window.keyboard.press("Shift+ArrowDown");
  await window.keyboard.press("Shift+ArrowDown");
  await expect(float).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(float).toHaveCount(0);
});

test("키보드로 탭을 닫으면 다음 편집기로 포커스, 마지막 탭이면 입력창으로", async ({ window }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /README/ }).dblclick();
  await tree.getByRole("treeitem", { name: /package/ }).dblclick();
  await expect(window.getByRole("tab", { name: /package\.json/ })).toBeVisible({ timeout: 15_000 });
  // 탭에도 파일 종류 아이콘 (목업 04·탐색기와 같은 아이콘, 16px)
  const icon = window.getByRole("tab", { name: /package\.json/ }).locator("img");
  await expect(icon).toHaveCount(1);
  expect(await icon.evaluate((el) => el.getBoundingClientRect().width)).toBe(16);
  const inEditor = () => window.evaluate(() => document.activeElement?.closest(".monaco-editor") !== null);
  await window.getByRole("button", { name: "package.json 닫기" }).focus();
  await window.keyboard.press("Enter");
  await expect.poll(inEditor).toBe(true);
  await window.getByRole("button", { name: "README.md 닫기" }).focus();
  await window.keyboard.press("Enter");
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toBeFocused();
});

test("⌘W는 편집기에 포커스가 있으면 활성 탭만 닫음 (창은 그대로, 탭 있는 macOS 앱 관례)", async ({ app, window }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /README/ }).dblclick();
  await tree.getByRole("treeitem", { name: /package/ }).dblclick();
  await expect(window.getByRole("tab", { name: /package\.json/ })).toBeVisible({ timeout: 15_000 });
  await window.locator(".monaco-editor .view-line").first().click();
  await runMenuCommand(app, "file.closeTab");
  await expect(window.getByRole("tab", { name: /package\.json/ })).toHaveCount(0);
  await expect(window.getByRole("tab", { name: /README\.md/ })).toBeVisible();
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
});

test("이름이 같은 탭은 가르는 상위 폴더를 옆에 (겹칠 때만), 활성 파일 전체 경로는 탭 아래 줄에", async ({
  window,
  projectDir,
}) => {
  await mkdir(join(projectDir, "lib"), { recursive: true });
  await writeFile(join(projectDir, "lib", "greet.ts"), "export {};\n");
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  // 두 폴더를 다 펼친 뒤 (lib가 src보다 위) 각 greet.ts를 엶
  await tree.getByRole("treeitem", { name: /^src/ }).click();
  await tree.getByRole("treeitem", { name: /^lib/ }).click();
  await expect(tree.getByRole("treeitem", { name: /^greet\.ts/ })).toHaveCount(2);
  await tree
    .getByRole("treeitem", { name: /^greet\.ts/ })
    .first()
    .dblclick();
  await tree
    .getByRole("treeitem", { name: /^greet\.ts/ })
    .last()
    .dblclick();
  const tabs = window.getByRole("tablist", { name: "열린 파일" });
  await expect(tabs.getByRole("button", { name: "greet.ts — src 닫기" })).toBeAttached({ timeout: 15_000 });
  await expect(tabs.getByRole("button", { name: "greet.ts — lib 닫기" })).toBeAttached();
  // 경로 줄은 활성 파일 하나만, 프로젝트 루트 기준 전체 경로 (줄이지 않음)
  const pathBar = window.locator("[data-component=EditorPathBar]");
  await expect(pathBar).toHaveCount(1);
  await expect(pathBar).toHaveText("/src/greet.ts");
  await tabs.getByRole("tab", { name: /greet\.ts lib/ }).click();
  await expect(pathBar).toHaveText("/lib/greet.ts");
  // 하나를 닫으면 겹치지 않으므로 힌트 없음
  await tabs.getByRole("button", { name: "greet.ts — lib 닫기" }).click();
  await expect(tabs.getByRole("button", { name: "greet.ts 닫기" })).toBeAttached();
});

// ADE에서 "다른 곳"은 대개 Claude: 누가 바꿨는지와 각 선택의 결과를 밝힘
test("저장 안 한 파일을 Claude가 바꾸면 충돌 배너가 Claude를 원인으로, 선택의 결과와 함께", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("파일 만들기 v1");
  await input.press("Enter");
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("v1", { timeout: 10_000 });
  await editor.click();
  await window.keyboard.type("// mine ");

  await input.click();
  await input.fill("파일 만들기 v2");
  await input.press("Enter");
  const banner = window.locator("[data-component=EditorBanner]");
  await expect(banner).toContainText("Claude가 이 파일을 수정했습니다.", { timeout: 10_000 });
  await expect(banner).toContainText("다시 불러오면 저장하지 않은 내 변경이 사라지고");
  await expect(banner).toContainText("Claude의 내용을 덮어씁니다");
  // 저장소가 아니라는 안내는 턴마다 반복하지 않고 최근 턴의 요약에만
  await expect(window.locator("[data-component=NoRepoNote]")).toHaveCount(1);
  // 고르기 전에 비교: 왼쪽 바뀐 내용(v2), 오른쪽 저장하지 않은 내 변경
  await banner.getByRole("button", { name: "비교" }).click();
  const diff = window.locator("[data-component=MonacoDiffEditor]");
  // 좁은 패널에서도 잘리지 않는 짧은 머리, 어느 쪽이 무엇인지는 툴팁
  await expect(diff.getByText("디스크 ↔ 내 변경")).toBeVisible();
  await expect(diff.getByText("디스크 ↔ 내 변경")).toHaveAttribute(
    "title",
    "왼쪽: 바뀐 내용(디스크) · 오른쪽: 저장하지 않은 내 변경",
  );
  await expect(window.getByRole("tab", { name: /hello\.ts \(비교\)/ })).toHaveAttribute("aria-selected", "true");
  await expect(diff).toContainText("v2", { timeout: 10_000 });
  await expect(diff).toContainText("// mine");
  await window.getByRole("tab", { name: /^hello\.ts hello\.ts/ }).click();
  // 새 대화로 턴이 비어도 같은 충돌의 원인은 그대로 Claude ("다른 곳에서"로 바뀌지 않음)
  await window.getByRole("button", { name: "새 대화" }).first().click();
  await expect(window.locator("[data-component=EmptyChat]")).toBeVisible();
  await expect(banner).toContainText("Claude가 이 파일을 수정했습니다.");
  await banner.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(editor).toContainText("v2");
});

// 충돌 비교에서 바로 결정 (목업 04-05): 비교한 자리에서 [디스크 버전 사용]·[내 변경 유지], 고르면 비교 탭이 닫히고 파일 탭으로
test("충돌 비교 도구 막대에서 고르면 비교 탭이 닫히고 결과가 파일 탭에 남는다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("파일 만들기 v1");
  await input.press("Enter");
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("v1", { timeout: 10_000 });
  await editor.click();
  await window.keyboard.type("// mine ");
  await input.click();
  await input.fill("파일 만들기 v2");
  await input.press("Enter");
  const banner = window.locator("[data-component=EditorBanner]");
  await expect(banner).toContainText("Claude가 이 파일을 수정했습니다.", { timeout: 10_000 });

  await banner.getByRole("button", { name: "비교" }).click();
  const tabs = window.getByRole("tablist", { name: "열린 파일" }).getByRole("tab");
  await expect(tabs.filter({ hasText: "(비교)" })).toHaveAttribute("aria-selected", "true");
  const toolbar = window.locator("[data-component=DiffToolbar]");
  await expect(toolbar.getByRole("button", { name: "디스크 버전 사용" })).toBeVisible();
  // 파일 탭으로 가는 길은 결정 버튼이 대신함
  await expect(toolbar.getByRole("button", { name: "파일 열기" })).toHaveCount(0);

  await toolbar.getByRole("button", { name: "내 변경 유지" }).click();
  await expect(tabs.filter({ hasText: "(비교)" })).toHaveCount(0);
  const fileTab = tabs.filter({ hasText: "hello.ts" });
  await expect(fileTab).toHaveAttribute("aria-selected", "true");
  await expect(banner).toHaveCount(0);
  // 내 변경은 남고 저장 안 됨 점도 그대로
  await expect(window.locator(".monaco-editor").first()).toContainText("// mine");
  await expect(fileTab.getByLabel("저장 안 됨")).toBeAttached();
});

// 끌어 놓아 열기 (목업 04-13, VS Code·Xcode): 탐색기 파일 행을 에디터에 놓으면 고정 탭으로 열림, 폴더는 받지 않음
test("탐색기 파일을 에디터 영역에 끌어 놓으면 열리고, 폴더는 받지 않는다", async ({ window }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /greet\.ts/ }).dblclick();
  const tabs = window.getByRole("tablist", { name: "열린 파일" }).getByRole("tab");
  await expect(tabs).toHaveCount(1, { timeout: 15_000 });
  const zone = window.locator("[data-component=EditorDropZone]");
  const overlay = window.locator("[data-component=EditorDropOverlay]");
  // 끌기: 행에서 눌러 조금 움직인 뒤 에디터 가운데로
  const drag = async (name: RegExp, inspect: () => Promise<void>): Promise<void> => {
    const from = must(await tree.getByRole("treeitem", { name }).boundingBox(), "행 없음");
    const to = must(await zone.boundingBox(), "에디터 없음");
    await window.mouse.move(from.x + 40, from.y + from.height / 2);
    await window.mouse.down();
    await window.mouse.move(from.x + 60, from.y + from.height / 2 + 20, { steps: 4 });
    await window.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
    await inspect();
    await window.mouse.up();
  };

  await drag(/^README\.md/, async () => {
    await expect(overlay).toHaveAttribute("aria-hidden", "false");
    await expect(window.locator("[data-component=EditorDropLabel]")).toHaveText("놓아서 열기");
  });
  const readme = tabs.filter({ hasText: "README.md" });
  await expect(readme).toHaveAttribute("aria-selected", "true");
  // 일부러 끌어 연 파일은 고정 탭 (미리보기 이탤릭이 아님)
  await expect(readme).not.toHaveAttribute("data-preview", "true");
  await expect(overlay).toHaveAttribute("aria-hidden", "true");

  // 폴더: 놓기 안내 없음, 탭도 그대로
  await drag(/^src/, async () => {
    await expect(overlay).toHaveAttribute("aria-hidden", "true");
  });
  await expect(tabs).toHaveCount(2);
});

// 미리보기 탭 (목업 04, VS Code 관례): 탐색기 한 번 클릭은 이탤릭 탭을 그 자리에서 바꿔 탭이 쌓이지 않고, 두 번 클릭·편집하면 고정
test("탐색기 한 번 클릭은 미리보기 탭(대체), 두 번 클릭하면 고정", async ({ window }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  const tabs = window.getByRole("tablist", { name: "열린 파일" }).getByRole("tab");
  await tree.getByRole("treeitem", { name: /package\.json/ }).click();
  await expect(tabs).toHaveCount(1);
  await expect(tabs.first()).toHaveAttribute("data-preview", "true");
  await tree.getByRole("treeitem", { name: /README\.md/ }).click();
  await expect(tabs).toHaveCount(1);
  await expect(tabs.first()).toContainText("README.md");

  await tree.getByRole("treeitem", { name: /README\.md/ }).dblclick();
  await expect(tabs.first()).not.toHaveAttribute("data-preview", "true");
  await tree.getByRole("treeitem", { name: /package\.json/ }).click();
  await expect(tabs).toHaveCount(2);
  // 탭을 두 번 클릭해도 고정
  await tabs.nth(1).dblclick();
  await expect(tabs.nth(1)).not.toHaveAttribute("data-preview", "true");
});

// 마크다운 미리보기 (목업 04): 소스/미리보기 전환, 저장 안 한 편집도 바로 보임, ⌘⇧V로 되돌아옴
// 목업 05-10·ND: 문서 미리보기는 h1 > h2 > h3 > 본문 (채팅과 달리 문서 위계를 그대로) — 예전엔 h3이 본문보다 작았음
test("마크다운 미리보기의 제목은 h1 > h2 > h3 > 본문 순으로 작아진다", async ({ window, projectDir }) => {
  await writeFile(join(projectDir, "guide.md"), "# 안내\n\n## 설치\n\n### 요구 사항\n\n본문 문단입니다.\n");
  await openProject(window);
  await window
    .getByRole("tree", { name: "파일" })
    .getByRole("treeitem", { name: /guide\.md/ })
    .dblclick();
  const toolbar = window.locator("[data-component=MarkdownToolbar]");
  await expect(toolbar).toBeVisible({ timeout: 15_000 });
  // 마크다운은 미리보기가 기본
  await expect(toolbar.getByRole("button", { name: "미리보기" })).toHaveAttribute("data-pressed", "");
  const preview = window.locator("[data-component=MarkdownPreview]");
  await expect(preview).toContainText("본문 문단입니다.");
  const size = (selector: string) =>
    preview
      .locator(selector)
      .first()
      .evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize));
  const [h1, h2, h3, p] = await Promise.all([size("h1"), size("h2"), size("h3"), size("p")]);
  expect(h1).toBeGreaterThan(h2);
  expect(h2).toBeGreaterThan(h3);
  expect(h3).toBeGreaterThan(p);
});

test("마크다운 파일은 소스·미리보기를 전환하고, 미리보기는 저장 안 한 편집을 반영", async ({ window }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /README\.md/ }).dblclick();
  const toolbar = window.locator("[data-component=MarkdownToolbar]");
  await expect(toolbar).toBeVisible({ timeout: 15_000 });
  // 마크다운이 아닌 파일에는 없음
  await tree.getByRole("treeitem", { name: /package\.json/ }).dblclick();
  await expect(toolbar).toHaveCount(0);
  await window.getByRole("tab", { name: /README\.md/ }).click();

  const editor = window.locator(".monaco-editor").first();
  await toolbar.getByRole("button", { name: "소스" }).click();
  await editor.locator(".view-line").last().click();
  await window.keyboard.press("Meta+ArrowDown");
  await window.keyboard.type("\n## 새 절");
  await toolbar.getByRole("button", { name: "미리보기" }).click();
  const preview = window.locator("[data-component=MarkdownPreview]");
  await expect(preview.getByRole("heading", { level: 1 })).toHaveText("basic fixture");
  await expect(preview.getByRole("heading", { level: 2 })).toHaveText("새 절");
  await expect(editor).toBeHidden();

  await preview.focus();
  await window.keyboard.press("Meta+Shift+V");
  await expect(preview).toHaveCount(0);
  await expect(editor).toBeVisible();
});

// 마크다운은 미리보기가 기본, 블록을 누르면 그 블록만 원문 입력칸으로 바뀌어 고치고 ⌘S로 저장
test("마크다운 미리보기에서 블록을 눌러 그 자리에서 고치고 저장", async ({ app, window, projectDir }) => {
  const file = join(projectDir, "EDIT.md");
  await writeFile(file, "# 제목\n\n첫 문단\n\n## 둘째 절\n");
  await openProject(window);
  await window
    .getByRole("tree", { name: "파일" })
    .getByRole("treeitem", { name: /EDIT\.md/ })
    .dblclick();
  const preview = window.locator("[data-component=MarkdownPreview]");
  await expect(preview.getByText("첫 문단")).toBeVisible({ timeout: 15_000 });
  await expect(window.locator(".monaco-editor").first()).toBeHidden();

  await preview.getByText("첫 문단").click();
  const box = preview.getByRole("textbox", { name: "3번 줄부터 원문 고치기" });
  await expect(box).toBeFocused();
  await expect(box).toHaveValue("첫 문단");
  // 다른 블록은 그대로 미리보기
  await expect(preview.getByRole("heading", { level: 2 })).toHaveText("둘째 절");
  await box.press("End");
  await box.pressSequentially(" 고침");
  await expect(window.getByRole("tab", { name: /EDIT\.md/ }).getByLabel("저장 안 됨")).toBeAttached();
  // 입력칸 안의 ⌘S는 앱 메뉴가 받음 (합성 키는 메뉴 단축키에 닿지 않아 명령으로)
  await runMenuCommand(app, "file.save");
  await expect.poll(() => readFile(file, "utf8")).toBe("# 제목\n\n첫 문단 고침\n\n## 둘째 절\n");

  // 다른 블록을 누르면 그 블록으로, Esc는 미리보기로
  await preview.getByRole("heading", { level: 2 }).click();
  const next = preview.getByRole("textbox", { name: "5번 줄부터 원문 고치기" });
  await expect(next).toHaveValue("## 둘째 절");
  await next.press("Escape");
  await expect(preview.getByRole("textbox")).toHaveCount(0);
  await expect(preview.getByText("첫 문단 고침")).toBeVisible();
});

// 목업 04-07: 분할(소스 | 미리보기), ⌘⇧V 순환, 미리보기 블록을 두 번 누르면 그 소스 줄로, 새 마크다운 탭은 마지막 방식으로
test("마크다운 분할 보기: 블록을 두 번 누르면 소스 줄로, 마지막 방식을 기억", async ({ app, window, projectDir }) => {
  await writeFile(join(projectDir, "NOTES.md"), "# 노트\n\n첫 문단\n\n## 둘째 절\n\n둘째 문단\n");
  await openProject(window);
  // 검토 패널을 넓힘 (분할은 560px 이상)
  await runMenuCommand(app, "view.layoutReview");
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /NOTES\.md/ }).dblclick();
  const toolbar = window.locator("[data-component=MarkdownToolbar]");
  await expect(toolbar.getByRole("button", { name: "미리보기" })).toHaveAttribute("data-pressed", "", {
    timeout: 15_000,
  });
  await toolbar.getByRole("button", { name: "분할" }).click();
  await expect(toolbar.getByRole("button", { name: "분할" })).toHaveAttribute("data-pressed", "");
  const editor = window.locator(".monaco-editor").first();
  const preview = window.locator("[data-component=MarkdownPreview]");
  await expect(editor).toBeVisible();
  await expect(preview.getByRole("heading", { level: 2 })).toHaveText("둘째 절");
  // 나란히: 미리보기가 편집기 오른쪽
  const editorBox = await editor.boundingBox();
  const previewBox = await preview.boundingBox();
  expect((previewBox?.x ?? 0) >= (editorBox?.x ?? 0) + (editorBox?.width ?? 0) - 2).toBe(true);

  // "둘째 절" 블록을 두 번 → 5번 줄로
  await preview.getByRole("heading", { level: 2 }).dblclick();
  await expect(editor.locator(".active-line-number")).toHaveText("5");

  // ⌘⇧V: 분할 → 미리보기 → 소스
  await editor.locator(".view-line").first().click();
  await window.keyboard.press("Meta+Shift+V");
  await expect(toolbar.getByRole("button", { name: "미리보기" })).toHaveAttribute("data-pressed", "");
  await expect(editor).toBeHidden();
  await preview.focus();
  await window.keyboard.press("Meta+Shift+V");
  await expect(toolbar.getByRole("button", { name: "소스" })).toHaveAttribute("data-pressed", "");
  await expect(preview).toHaveCount(0);

  // 새 마크다운 탭은 마지막으로 고른 방식(소스)으로
  await tree.getByRole("treeitem", { name: /README\.md/ }).dblclick();
  await expect(toolbar.getByRole("button", { name: "소스" })).toHaveAttribute("data-pressed", "");
});

// 목업 04-07: 분할 보기는 편집기 스크롤을 미리보기가 따라가고, 커서가 옮긴 블록을 1.2s 강조 (예전에는 미리보기가 맨 위에 멈춰 있었음)
test("마크다운 분할 보기 동기화: 편집기를 내리면 미리보기가 따라가고, 커서 블록을 잠시 강조", async ({
  app,
  window,
  projectDir,
}) => {
  const sections = Array.from({ length: 40 }, (_, index) => `## 절 ${index + 1}\n\n문단 ${index + 1}\n`).join("\n");
  await writeFile(join(projectDir, "LONG.md"), `# 긴 노트\n\n${sections}`);
  await openProject(window);
  await runMenuCommand(app, "view.layoutReview");
  await window
    .getByRole("tree", { name: "파일" })
    .getByRole("treeitem", { name: /LONG\.md/ })
    .dblclick();
  const toolbar = window.locator("[data-component=MarkdownToolbar]");
  await toolbar.getByRole("button", { name: "분할" }).click({ timeout: 15_000 });
  await expect(toolbar.getByRole("button", { name: "분할" })).toHaveAttribute("data-pressed", "");
  const editor = window.locator(".monaco-editor").first();
  const preview = window.locator("[data-component=MarkdownPreview]");
  await expect(preview.getByRole("heading", { name: "절 40" })).toBeAttached();
  const previewTop = (): Promise<number> => preview.evaluate((node) => node.scrollTop);
  expect(await previewTop()).toBe(0);

  // 문서 끝으로 (커서 이동 → 편집기 스크롤) → 미리보기도 끝 쪽으로, 마지막 블록 강조
  await editor.locator(".view-line").first().click();
  await window.keyboard.press("Meta+ArrowDown");
  await expect.poll(previewTop).toBeGreaterThan(300);
  await expect(preview.getByRole("heading", { name: "절 40" })).toBeInViewport();
  await expect(preview.locator("[data-sync-flash]")).toContainText("문단 40");
  // 1.2s 뒤 강조가 사라짐
  await expect(preview.locator("[data-sync-flash]")).toHaveCount(0, { timeout: 3_000 });

  // 커서는 그대로 두고 편집기만 맨 위로 굴리면 미리보기도 맨 위로 (강조 없음)
  // ⌘PageUp: 커서는 그대로 두고 화면만 위로 (합성 휠은 Electron에서 Monaco까지 닿지 않음)
  await window.keyboard.press("Meta+PageUp", { delay: 20 });
  await window.keyboard.press("Meta+PageUp", { delay: 20 });
  await window.keyboard.press("Meta+PageUp", { delay: 20 });
  await window.keyboard.press("Meta+PageUp", { delay: 20 });
  await window.keyboard.press("Meta+PageUp", { delay: 20 });
  await expect.poll(previewTop).toBeLessThan(40);
  await expect(preview.getByRole("heading", { name: "긴 노트" })).toBeInViewport();
  await expect(preview.locator("[data-sync-flash]")).toHaveCount(0);
});

// 목업 04-06: SVG는 그림으로 열고(정보 바에 viewBox) 소스·분할로 바꿀 수 있음 — 예전에는 소스 글만 보여 결과를 볼 수 없었음
test("SVG 미리보기: 그림으로 열리고 viewBox를 보이며, 분할에서 고치면 다시 그리고 문법이 깨지면 안내", async ({
  app,
  window,
  projectDir,
}) => {
  await writeFile(
    join(projectDir, "logo.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="red"/></svg>\n',
  );
  await openProject(window);
  await runMenuCommand(app, "view.layoutReview");
  await window
    .getByRole("tree", { name: "파일" })
    .getByRole("treeitem", { name: /logo\.svg/ })
    .dblclick();
  // 미리보기만 볼 때는 보기 전환이 이미지 막대 끝에 있음 (HA)
  const toolbar = window.getByRole("group", { name: "SVG 보기 방식" });
  await expect(toolbar).toBeVisible({ timeout: 15_000 });
  // 처음에는 그림 (목업 04-06 이미지 미리보기)
  await expect(toolbar.getByRole("button", { name: "미리보기" })).toHaveAttribute("data-pressed", "");
  const image = window.getByRole("img", { name: "logo.svg 미리보기" });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  // 크기는 Finder처럼 10진 · 1KB 미만은 바이트 (예전 1024 기준 올림은 몇십 바이트도 "1KB")
  await expect(window.locator("[data-component=ImageInfo]")).toHaveText(/^viewBox 24 × 24 · SVG · \d{2,3}B$/);

  // 분할: 소스를 고치면 그림이 따라 바뀜
  await toolbar.getByRole("button", { name: "분할" }).click();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("circle");
  await expect(image).toBeVisible();
  const before = await image.getAttribute("src");
  await editor.locator(".view-line").first().click();
  await window.keyboard.press("Meta+ArrowDown");
  await window.keyboard.type("<");
  // 문법이 깨지면 그릴 수 없다는 안내, 되돌리면 다시 그림
  await expect(window.getByText("SVG를 그릴 수 없습니다", { exact: false })).toBeVisible();
  await window.keyboard.press("Meta+Z");
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute("src", before ?? "");
});

// 목업 04-06 이미지 막대: 정보 · 채팅에 첨부 · 확대가 한 줄 — SVG 미리보기는 보기 전환까지 같은 막대에 (예전에는 32px 막대 두 줄), 이미지는 대화에 바로 첨부 (SVG는 그린 그림을 PNG로)
test("이미지 막대: SVG 미리보기는 막대 하나, 채팅에 첨부하면 입력창에 이미지 첨부", async ({
  app,
  window,
  projectDir,
}) => {
  await writeFile(
    join(projectDir, "mark.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="blue"/></svg>\n',
  );
  await writeFile(join(projectDir, "shot.png"), PNG_2X2);
  await openProject(window);
  await runMenuCommand(app, "view.layoutReview");
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /mark\.svg/ }).dblclick();
  const viewer = window.locator("[data-component=ImageViewer]");
  // 보기 전환·정보·확대가 이미지 막대 한 줄에 — 따로 쌓인 도구 막대 없음
  await expect(viewer.getByRole("group", { name: "SVG 보기 방식" })).toBeVisible({ timeout: 15_000 });
  await expect(window.locator("[data-component=MarkdownToolbar]")).toHaveCount(0);
  const [info, zoom] = await Promise.all([
    viewer.locator("[data-component=ImageInfo]").boundingBox(),
    viewer.getByRole("group", { name: "SVG 보기 방식" }).boundingBox(),
  ]);
  expect(Math.abs((info?.y ?? 0) + (info?.height ?? 0) / 2 - ((zoom?.y ?? 0) + (zoom?.height ?? 0) / 2))).toBeLessThan(
    4,
  );
  // SVG 소스는 "보고 있는 파일"로 이미 가므로 지금 그림을 PNG로 첨부
  await viewer.getByRole("button", { name: "그림으로 채팅에 첨부" }).click();
  await expect(window.locator("[data-component=Composer] [data-component=AttachmentTile]")).toContainText(
    "mark.svg.png",
  );
  // 분할에서는 편집기와 함께 쓰는 도구 막대로 돌아감
  await viewer.getByRole("group", { name: "SVG 보기 방식" }).getByRole("button", { name: "분할" }).click();
  await expect(window.locator("[data-component=MarkdownToolbar]")).toBeVisible();

  // PNG: 막대의 "채팅에 첨부" → 입력창 이미지 첨부 + 입력창 포커스
  await tree.getByRole("treeitem", { name: /shot\.png/ }).dblclick();
  await expect(viewer.getByRole("img", { name: "shot.png" })).toBeVisible();
  await viewer.getByRole("button", { name: "채팅에 첨부" }).click();
  await expect(window.locator("[data-component=Composer] [data-component=AttachmentTile]").last()).toContainText(
    "shot.png",
  );
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toBeFocused();
});

// WCAG 2.1.2 키보드 갇힘 방지: 편집기에서 Tab은 들여쓰기라 키보드만으로는 빠져나올 수 없었음 — ⌃⇧M으로 "Tab 키로 포커스 이동" (VS Code 관례)
test("편집기 Tab 키로 포커스 이동: ⌃⇧M으로 켜면 Tab이 편집기를 빠져나가고 상태 바에 표시, 누르면 끔", async ({
  window,
}) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /greet\.ts/ }).click();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("hello", { timeout: 15_000 });
  const item = window.locator("[data-status-item=tabFocus]");
  // 꺼져 있으면 빈 항목이라 숨김 (구분선도 남지 않음)
  await expect(item).toBeHidden();
  const before = await editor.locator(".view-lines").textContent();
  await editor.locator(".view-lines").click();
  await window.keyboard.press("Control+Shift+M");
  await expect(item).toContainText("Tab 키로 포커스 이동");
  await window.keyboard.press("Tab");
  // 포커스가 편집기 밖으로, 본문은 그대로 (들여쓰기가 들어가지 않음)
  expect(await window.evaluate(() => document.activeElement?.closest(".monaco-editor") === null)).toBe(true);
  expect(await editor.locator(".view-lines").textContent()).toBe(before);

  await item.getByRole("button").click();
  await expect(item).toBeHidden();
});

// 편집기 기본 탐색 (코어 모듈만 불러와 빠져 있던 것): ⌃G 줄로 이동 · 보이지 않는 유니코드 강조 (Claude 편집 검토 — Trojan Source)
test("편집기: ⌃G로 줄로 이동하고, 폭 없는 공백 같은 보이지 않는 문자를 강조", async ({ app, window, projectDir }) => {
  const lines = Array.from({ length: 30 }, (_, index) => `export const v${index + 1} = ${index + 1};`);
  // 12번째 줄 이름 안에 폭 없는 공백 (눈에는 같은 글자)
  lines[11] = "export const ad\u200Bmin = true;";
  await writeFile(join(projectDir, "long.ts"), `${lines.join("\n")}\n`);
  await openProject(window);
  await window
    .getByRole("tree", { name: "파일" })
    .getByRole("treeitem", { name: /long\.ts/ })
    .dblclick();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("v1 = 1", { timeout: 15_000 });
  // 보이지 않는 문자 강조
  await expect(editor.locator(".unicode-highlight")).toHaveCount(1);

  // ⌃G → 줄 번호 입력 → 그 줄로
  await editor.locator(".view-lines").click();
  await window.keyboard.press("Control+G");
  const quick = window.locator(".quick-input-widget");
  await expect(quick).toBeVisible();
  await window.keyboard.type("20");
  await window.keyboard.press("Enter");
  await expect(editor.locator(".active-line-number")).toHaveText("20");

  // 팔레트의 "줄로 이동"도 같은 동작 (단축키를 몰라도 찾을 수 있게)
  await runMenuCommand(app, "palette.open");
  const search = window.locator("[data-component=CommandPalette]").getByRole("combobox", { name: "팔레트 검색" });
  await search.fill("> 줄로 이동");
  await search.press("Enter");
  await expect(quick).toBeVisible();
  await window.keyboard.type("5");
  await window.keyboard.press("Enter");
  await expect(editor.locator(".active-line-number")).toHaveText("5");
});

// 편집기: 주석의 URL은 ⌘클릭 링크로 인식(누르면 Main이 기본 브라우저로 — 테스트에서는 열지 않음), 긴 블록 안에서는 블록 머리가 위에 고정
test("편집기: 주석의 URL을 링크로 인식하고, 긴 함수 안에서는 함수 머리를 위에 고정", async ({ window, projectDir }) => {
  const body = Array.from({ length: 80 }, (_, index) => `  const step${index + 1} = ${index + 1};`);
  await writeFile(
    join(projectDir, "sticky.ts"),
    ["// 문서: https://example.com/guide", "export const outerTask = () => {", ...body, "};", ""].join("\n"),
  );
  await openProject(window);
  await window
    .getByRole("tree", { name: "파일" })
    .getByRole("treeitem", { name: /sticky\.ts/ })
    .dblclick();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("outerTask", { timeout: 15_000 });
  await expect(editor.locator(".detected-link")).toHaveCount(1);

  // 함수 안 깊은 줄로 → 함수 머리가 위에 고정
  await editor.locator(".view-lines").click();
  await window.keyboard.press("Control+G");
  await window.keyboard.type("60");
  await window.keyboard.press("Enter");
  await expect(editor.locator(".sticky-widget")).toContainText("export const outerTask");
});

// 2×2 빨간 PNG (투명 픽셀 하나)
const PNG_2X2 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAE0lEQVR4nGN46uH7nwEEQAwQBgA8KgdshUXOrAAAAABJRU5ErkJggg==",
  "base64",
);

// 이미지 미리보기 (ED-04): 바이너리 안내 대신 이미지 + 크기, 열린 프로젝트 밖 이미지는 프로토콜이 거부 (ARCH 4.4 경로 가드)
test("이미지 파일은 미리보기로 열리고, 프로젝트 밖 이미지는 제공하지 않음", async ({
  window,
  projectDir,
  userData,
}) => {
  await writeFile(join(projectDir, "logo.png"), PNG_2X2);
  await writeFile(join(userData, "outside.png"), PNG_2X2);
  await openProject(window);
  await window
    .getByRole("tree", { name: "파일" })
    .getByRole("treeitem", { name: /logo\.png/ })
    .click();
  const viewer = window.locator("[data-component=ImageViewer]");
  await expect(viewer).toBeVisible({ timeout: 15_000 });
  await expect(window.locator("[data-component=FileGuard]")).toHaveCount(0);
  await expect(viewer.locator("[data-component=ImageInfo]")).toHaveText(/^2 × 2 · PNG · \d{2,3}B$/);
  const image = viewer.getByRole("img", { name: "logo.png" });
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(2);

  // 같은 프로토콜로 프로젝트 밖 파일을 요청하면 실패 (임의 경로 읽기 없음)
  const outside = await window.evaluate(
    (path) =>
      new Promise<number>((resolve) => {
        const probe = new Image();
        probe.onload = () => resolve(probe.naturalWidth);
        probe.onerror = () => resolve(-1);
        probe.src = `ade-file://local${path.split("/").map(encodeURIComponent).join("/")}`;
      }),
    join(userData, "outside.png"),
  );
  expect(outside).toBe(-1);
});

// 목업 04-06: 확대 캡슐(− · 배율 메뉴 · +) · ⌥+스크롤 — 작은 아이콘·스크린숏의 세부를 볼 수 있게
test("이미지 미리보기 확대: 맞춤(작은 이미지는 100%) → +·메뉴·⌥+스크롤로 배율, 이미지 크기가 따라감", async ({
  window,
  projectDir,
}) => {
  await writeFile(join(projectDir, "logo.png"), PNG_2X2);
  await openProject(window);
  await window
    .getByRole("tree", { name: "파일" })
    .getByRole("treeitem", { name: /logo\.png/ })
    .click();
  const viewer = window.locator("[data-component=ImageViewer]");
  const zoom = viewer.getByRole("group", { name: "확대" });
  const image = viewer.getByRole("img", { name: "logo.png" });
  const width = async (): Promise<number> => Math.round((await image.boundingBox())?.width ?? 0);
  await expect(zoom.getByRole("button", { name: /배율 100% \(맞춤\)/ })).toBeVisible({ timeout: 15_000 });

  await zoom.getByRole("button", { name: "확대" }).click();
  await expect(zoom.getByRole("button", { name: /배율 125%/ })).toBeVisible();

  await zoom.getByRole("button", { name: /배율/ }).click();
  await window.getByRole("menuitem", { name: "400%" }).click();
  await expect.poll(width).toBe(8);

  // ⌥+스크롤 위로 → 한 단계 확대 (500%)
  const box = await viewer.boundingBox();
  await window.mouse.move((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2);
  await window.keyboard.down("Alt");
  await window.mouse.wheel(0, -100);
  await window.keyboard.up("Alt");
  await expect(zoom.getByRole("button", { name: /배율 500%/ })).toBeVisible();
  await expect.poll(width).toBe(10);

  // 메뉴 "맞춤" → 다시 100%
  await zoom.getByRole("button", { name: /배율/ }).click();
  await window.getByRole("menuitem", { name: "맞춤" }).click();
  await expect.poll(width).toBe(2);
});

// 탭 바 넘침 (목업 04): 활성 탭은 늘 보이게 자동 스크롤, 넘치면 끝 흐림 + 열린 탭 목록 버튼
test("탭이 넘치면 열린 탭 목록으로 고르고, 활성 탭은 늘 보이게 스크롤", async ({ app, window, projectDir }) => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 820));
  const names = Array.from({ length: 14 }, (_, index) => `tab-${String(index).padStart(2, "0")}.ts`);
  await Promise.all(names.map((name) => writeFile(join(projectDir, name), "export {};\n")));
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await names.reduce(async (previous, name) => {
    await previous;
    await tree.getByRole("treeitem", { name: new RegExp(`^${name.replace(".", "\\.")}`) }).dblclick();
    await expect(window.getByRole("tab", { name: new RegExp(name.replace(".", "\\.")) })).toBeVisible();
  }, Promise.resolve());

  const list = window.getByRole("tablist", { name: "열린 파일" });
  const button = window.getByRole("button", { name: "열린 탭 목록" });
  await expect(button).toBeVisible();
  // 마지막 탭이 활성이면 오른쪽 끝까지 스크롤돼 흐림 없음, 첫 탭을 고르면 왼쪽으로 스크롤되고 오른쪽이 흐려짐
  await button.click();
  await window.getByRole("menuitem", { name: "tab-00.ts" }).click();
  const first = window.getByRole("tab", { name: /tab-00\.ts/ });
  await expect(first).toHaveAttribute("aria-selected", "true");
  const [tabBox, listBox] = await Promise.all([first.boundingBox(), list.boundingBox()]);
  expect(
    tabBox && listBox && tabBox.x >= listBox.x - 1 && tabBox.x + tabBox.width <= listBox.x + listBox.width + 1,
  ).toBe(true);
  await expect(list).toHaveClass(/mask-fade-end/);
  // 넘쳐도 탭이 최소 폭으로 줄어 이름이 "tab-…"로 잘리지 않음 (가르는 부분이 사라졌음)
  const label = first.locator("span.truncate").first();
  expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

// 저장 실패 (목업 04): 토스트 대신 그 파일 위 배너에 원인 + 다시 시도, 변경(저장 안 됨 점)은 유지
test("저장에 실패하면 편집기 위 배너에 이유와 다시 시도, 고치면 다시 시도로 저장", async ({ window, projectDir }) => {
  const file = join(projectDir, "README.md");
  await openProject(window);
  await window
    .getByRole("tree", { name: "파일" })
    .getByRole("treeitem", { name: /README\.md/ })
    .dblclick();
  await window
    .locator("[data-component=MarkdownToolbar]")
    .getByRole("button", { name: "소스" })
    .click({ timeout: 15_000 });
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toBeVisible({ timeout: 15_000 });
  await chmod(file, 0o444);
  await editor.locator(".view-line").first().click();
  await window.keyboard.type("x");
  await window.keyboard.press("Meta+s");
  const banner = window.locator("[data-component=SaveErrorBanner]");
  await expect(banner).toContainText("README.md 파일을 저장하지 못했습니다.", { timeout: 10_000 });
  // 원인은 사람이 읽는 말 (Node 영어 문구·임시 폴더 절대 경로 없음)
  await expect(banner).toContainText("이 파일에 쓰기 권한이 없습니다 (EACCES).");
  // 실패는 오류·차단 아이콘 (DS 9.4 — 경고 삼각형이 아님)
  await expect(banner.locator("[data-icon]").first()).toHaveAttribute("data-icon", "blocked");
  await expect(banner).not.toContainText("permission denied");
  await expect(window.getByRole("tab", { name: /README\.md/ }).getByLabel("저장 안 됨")).toBeAttached();

  await chmod(file, 0o644);
  await banner.getByRole("button", { name: "다시 시도" }).click();
  await expect(banner).toHaveCount(0);
  await expect(window.getByRole("tab", { name: /README\.md/ }).getByLabel("저장 안 됨")).toHaveCount(0);
  expect(await readFile(file, "utf8")).toContain("x");
});

// 승인 대기 배너 (목업 06-01): 열린 파일을 Claude가 바꾸려고 기다리면 에디터 위에 무엇·어디 + 승인 카드로 이동
test("열린 파일의 편집이 승인 대기면 에디터 위 배너(바뀔 지금 줄), 채팅에서 보기는 승인 버튼으로, 결정하면 사라짐", async ({
  window,
  projectDir,
}) => {
  await writeFile(
    join(projectDir, "src", "form.tsx"),
    "export const Form = () => {\n  const a = 1;\n  return null;\n};\n",
  );
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /form\.tsx/ }).click();
  await expect(window.locator(".monaco-editor").first()).toContainText("return null", { timeout: 15_000 });
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("편집 승인 해줘");
  await input.press("Enter");
  const banner = window.locator("[data-component=PendingApprovalBanner]");
  await expect(banner).toContainText("Claude가 이 파일의 수정 승인을 기다리고 있습니다 · 3줄", { timeout: 10_000 });
  await window.locator(".monaco-editor").first().click();
  await banner.getByRole("button", { name: "채팅에서 보기" }).click();
  const allow = window.locator("[data-component=ApprovalDock]").getByRole("button", { name: /이번만 허용/ });
  await expect(allow).toBeFocused();
  await window.keyboard.press("Enter");
  await expect(banner).toHaveCount(0);
});

test("탭 바 빈 곳을 두 번 클릭하면 새 파일 탭 → ⌘S로 탐색기에서 고른 폴더 기준 저장 대화상자 → 그 파일 탭으로", async ({
  app,
  window,
  projectDir,
}) => {
  // 네이티브 저장 대화상자 대신: 받은 기본 경로를 기록하고 src/hello.md를 고름
  await app.evaluate(
    ({ dialog }, picked) => {
      dialog.showSaveDialog = (async (...args: unknown[]) => {
        const options = args.at(-1) as { defaultPath?: string };
        (globalThis as { saveDefault?: string }).saveDefault = options.defaultPath ?? "";
        return { canceled: false, filePath: picked };
      }) as typeof dialog.showSaveDialog;
    },
    join(projectDir, "src", "hello.md"),
  );
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /greet\.ts/ }).dblclick();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("hello", { timeout: 15_000 });

  const tabs = window.getByRole("tablist", { name: "열린 파일" });
  const box = must(await tabs.boundingBox(), "탭 바");
  await tabs.dblclick({ position: { x: box.width - 20, y: box.height / 2 } });
  const untitled = tabs.getByRole("tab", { name: /제목 없음-1/ });
  await expect(untitled).toHaveAttribute("aria-selected", "true");
  await expect(window.locator("[data-component=EditorPathBar]")).toContainText("저장하지 않은 새 파일");

  await window.locator(".monaco-editor").first().click();
  await window.keyboard.type("# 새 파일");
  await expect(untitled.getByLabel("저장 안 됨")).toBeVisible();
  await window.keyboard.press("Meta+s");
  const saved = tabs.getByRole("tab", { name: /hello\.md/ });
  await expect(saved).toHaveAttribute("aria-selected", "true");
  await expect(untitled).toHaveCount(0);
  expect(await readFile(join(projectDir, "src", "hello.md"), "utf8")).toBe("# 새 파일");
  // greet.ts를 고른 상태였으므로 그 폴더(src)에서 시작
  expect(await app.evaluate(() => (globalThis as { saveDefault?: string }).saveDefault)).toBe(
    join(projectDir, "src", "제목 없음-1"),
  );
  await expect(window.locator("[data-component=EditorPathBar]")).toHaveText("/src/hello.md");
});
