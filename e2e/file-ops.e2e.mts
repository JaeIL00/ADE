import { access, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, openProject, test } from "./fixtures/app.mts";

// 파일이 디스크에 있는지
const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

test("새 파일·폴더를 헤더 버튼으로 만들고 F2로 이름을 바꾼다 (FM-06)", async ({ window, projectDir }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  // 폴더 선택 후 새 파일: 그 폴더 안에 입력 행
  await tree.getByRole("treeitem", { name: /^src/ }).click();
  await window.getByRole("button", { name: "새 파일" }).click();
  await tree.getByRole("textbox", { name: "이름" }).fill("util/new.ts");
  await tree.getByRole("textbox", { name: "이름" }).press("Enter");
  await expect(tree.getByRole("treeitem", { name: /^new\.ts/ })).toBeVisible();
  expect(await readFile(join(projectDir, "src/util/new.ts"), "utf8")).toBe("");

  // 이미 있는 이름이면 입력 중 바로 알리고, ⏎로도 확정하지 않고 유지 (목업 03-07 C)
  await tree.getByRole("treeitem", { name: /^greet\.ts/ }).click();
  await window.getByRole("button", { name: "새 폴더" }).click();
  await tree.getByRole("textbox", { name: "이름" }).fill("util");
  await expect(tree.getByRole("alert")).toHaveText("‘util’ 폴더가 이 폴더에 이미 있습니다. 다른 이름을 입력하세요.");
  await tree.getByRole("textbox", { name: "이름" }).press("Enter");
  await expect(tree.getByRole("textbox", { name: "이름" })).toBeVisible();
  await tree.getByRole("textbox", { name: "이름" }).press("Escape");
  await expect(tree.getByRole("textbox", { name: "이름" })).toHaveCount(0);

  // F2 이름 변경: 확장자 앞까지 선택된 상태
  await tree.getByRole("treeitem", { name: /^greet\.ts/ }).click();
  await tree.press("F2");
  const input = tree.getByRole("textbox", { name: "이름" });
  expect(await input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 5]);
  await input.fill("hello.ts");
  await input.press("Enter");
  await expect(tree.getByRole("treeitem", { name: /^hello\.ts/ })).toBeVisible();
  expect(await exists(join(projectDir, "src/greet.ts"))).toBe(false);
  expect(await exists(join(projectDir, "src/hello.ts"))).toBe(true);
});

// 목업 03-07: 새 항목 입력의 키 안내, 대소문자만 다른 충돌, 숨김 이름 안내, 빈 이름 ⏎는 조용히 취소, 대소문자만 바꾸는 이름 변경은 허용
test("이름 입력 중 안내: 키 안내·대소문자 충돌·숨김 파일·빈 이름 취소", async ({ window, projectDir }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /^src/ }).click();
  await window.getByRole("button", { name: "새 파일" }).click();
  const input = tree.getByRole("textbox", { name: "이름" });
  const note = tree.locator("[data-component=NameInputNote]");
  await expect(note).toHaveText("⏎ 만들기 · Esc 취소 · /로 폴더 포함");
  await expect(note).toHaveAttribute("data-tone", "hint");

  // macOS 기본 볼륨은 대소문자를 구분하지 않음: Greet.ts는 greet.ts와 충돌, 실제 이름으로 알림
  await input.fill("Greet.ts");
  await expect(note).toHaveText("‘greet.ts’ 파일이 이 폴더에 이미 있습니다. 다른 이름을 입력하세요.");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await input.press("Enter");
  await expect(input).toBeVisible();
  // 디스크도 대소문자를 구분하지 않아 존재 확인 대신 실제 이름 목록으로
  expect(await readdir(join(projectDir, "src"))).not.toContain("Greet.ts");

  // 숨김 이름은 막지 않고 알리기만
  await input.fill(".env.local");
  await expect(note).toHaveText("숨김 파일로 만들어집니다.");
  await expect(note).toHaveAttribute("role", "status");
  await input.press("Enter");
  await expect(input).toHaveCount(0);
  expect(await exists(join(projectDir, "src/.env.local"))).toBe(true);

  // 빈 이름 ⏎는 오류 없이 취소
  await tree.getByRole("treeitem", { name: /^src/ }).click();
  await window.getByRole("button", { name: "새 파일" }).click();
  await tree.getByRole("textbox", { name: "이름" }).press("Enter");
  await expect(tree.getByRole("textbox", { name: "이름" })).toHaveCount(0);
  await expect(tree.getByRole("alert")).toHaveCount(0);

  // 대소문자만 바꾸는 이름 변경은 자기 자신이라 충돌 아님
  await tree.getByRole("treeitem", { name: /^greet\.ts/ }).click();
  await tree.press("F2");
  const rename = tree.getByRole("textbox", { name: "이름" });
  await rename.fill("Greet.ts");
  await expect(tree.locator("[data-component=NameInputNote]")).toHaveCount(0);
  await rename.press("Enter");
  await expect(tree.getByRole("treeitem", { name: /^Greet\.ts/ })).toBeVisible();
});

test("끌어 놓아 이동, 경로 복사, 휴지통 이동 확인 — 이 항목의 결과를 설명 (FM-06, 목업 03-08)", async ({
  app,
  window,
  projectDir,
}) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /^src/ }).click();
  // 펼친 폴더의 항목이 그려진 뒤에 끌기 시작 (그 전에 잡으면 행이 밀려 다른 행을 끌게 됨)
  await expect(tree.getByRole("treeitem", { name: /^greet\.ts/ })).toBeVisible();
  // README.md → src 폴더로 끌어 놓기
  await tree.getByRole("treeitem", { name: /^README\.md/ }).dragTo(tree.getByRole("treeitem", { name: /^src/ }));
  await expect.poll(() => exists(join(projectDir, "src/README.md"))).toBe(true);
  expect(await exists(join(projectDir, "README.md"))).toBe(false);

  // ⌥⌘C 경로 복사: 절대 경로가 클립보드로
  await tree.getByRole("treeitem", { name: /^greet\.ts/ }).click();
  await tree.press("Meta+Alt+KeyC");
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(join(projectDir, "src/greet.ts"));

  // ⌘⌫ 휴지통: 확인 대화상자는 취소가 기본 포커스 (클릭으로 연 미리보기 탭이 뜬 뒤)
  await expect(window.getByRole("tab", { name: /greet\.ts/ })).toBeVisible();
  await tree.getByRole("treeitem", { name: /^greet\.ts/ }).focus();
  await tree.press("Meta+Backspace");
  const dialog = window.getByRole("alertdialog");
  await expect(dialog).toContainText("greet.ts");
  // 목업 03-08: 이 항목에만 해당하는 결과 — 클릭으로 연 미리보기 탭이 닫힘
  await expect(dialog).toContainText("Finder의 휴지통에서 되살릴 수 있습니다. 열린 탭 1개는 닫힙니다.");
  await expect(dialog.getByRole("button", { name: "취소" })).toBeFocused();
  await dialog.getByRole("button", { name: "휴지통으로 이동" }).click();
  await expect(tree.getByRole("treeitem", { name: /^greet\.ts/ })).toHaveCount(0);
  expect(await exists(join(projectDir, "src/greet.ts"))).toBe(false);
  await expect(window.getByRole("tab", { name: /greet\.ts/ })).toHaveCount(0);

  // 폴더는 안의 파일도 함께라고 (취소)
  await tree.getByRole("treeitem", { name: /^src/ }).click();
  await tree.press("Meta+Backspace");
  await expect(dialog).toContainText("폴더 안의 파일도 함께 옮겨집니다. Finder의 휴지통에서 되살릴 수 있습니다.");
  await dialog.getByRole("button", { name: "취소" }).click();
  expect(await exists(join(projectDir, "src"))).toBe(true);
});

test("우클릭 네이티브 메뉴에서 고른 동작을 실행한다 (D3)", async ({ app, window, projectDir }) => {
  // 네이티브 메뉴는 Playwright로 누를 수 없어 popup을 가로채 항목을 기록하고 "새 폴더…"를 고름
  await app.evaluate(({ Menu }) => {
    const build = Menu.buildFromTemplate.bind(Menu);
    Menu.buildFromTemplate = (template) => {
      const menu = build(template);
      menu.popup = (options) => {
        (globalThis as { menuLabels?: unknown }).menuLabels = menu.items.map((item) => item.label || "-");
        menu.items.find((item) => item.label === "새 폴더…")?.click();
        options?.callback?.();
      };
      return menu;
    };
  });
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /^src/ }).click({ button: "right" });
  expect(await app.evaluate(() => (globalThis as { menuLabels?: unknown }).menuLabels)).toEqual([
    "새 파일…",
    "새 폴더…",
    "-",
    "Finder에서 보기",
    "터미널에서 열기",
    "경로 복사",
    "상대 경로 복사",
    "-",
    "채팅에 첨부",
    "-",
    "하위 모두 접기",
    "-",
    "이름 변경…",
    "휴지통으로 이동",
  ]);
  await tree.getByRole("textbox", { name: "이름" }).fill("components");
  await tree.getByRole("textbox", { name: "이름" }).press("Enter");
  await expect(tree.getByRole("treeitem", { name: /^components/ })).toBeVisible();
  expect(await exists(join(projectDir, "src/components"))).toBe(true);
});

// 목업 03-06b 폴더 전용 항목: "터미널에서 열기"는 그 폴더에서 새 셸(탭 이름 = 폴더), "하위 모두 접기"는 접을 것이 없으면 비활성
test("폴더 우클릭 '터미널에서 열기'는 그 폴더에서 새 셸을 연다", async ({ app, window, projectDir }) => {
  await app.evaluate(({ Menu }) => {
    const build = Menu.buildFromTemplate.bind(Menu);
    Menu.buildFromTemplate = (template) => {
      const menu = build(template);
      menu.popup = (options) => {
        (globalThis as { collapseEnabled?: unknown }).collapseEnabled = menu.items.find(
          (item) => item.label === "하위 모두 접기",
        )?.enabled;
        menu.items.find((item) => item.label === "터미널에서 열기")?.click();
        options?.callback?.();
      };
      return menu;
    };
  });
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /^src/ }).click({ button: "right" });
  // src 안에 펼친 폴더가 없으니 비활성 (숨기지 않음)
  expect(await app.evaluate(() => (globalThis as { collapseEnabled?: unknown }).collapseEnabled)).toBe(false);

  const tabs = window.getByRole("tablist", { name: "터미널" }).getByRole("tab");
  await expect(tabs).toHaveCount(1, { timeout: 10_000 });
  await expect(tabs.first()).toContainText("src");
  // 사용자가 연 셸: Claude가 실행한 명령 탭의 표시(✦)가 아니라 셸 아이콘
  await expect(tabs.first().locator("[data-icon]").first()).toHaveAttribute("data-icon", "terminalCommand");
  const terminal = window.locator("[data-component=TerminalPanel] .xterm").first();
  await terminal.click();
  await window.keyboard.type("pwd\n");
  // pwd 결과: 프로젝트 폴더 이름/src (프롬프트에는 "/src"가 없음)
  await expect(window.locator("[data-component=TerminalPanel] .xterm-rows").first()).toContainText(
    `${projectDir.split("/").at(-1) ?? "basic"}/src`,
    { timeout: 10_000 },
  );
});

// 목업 03-06b 다중 선택: ⌘클릭 더하기 · ⇧클릭 범위(열지 않음), 고른 것 중 하나를 우클릭하면 개수가 붙은 메뉴, 동작은 고른 것 모두에
test("⌘·⇧클릭으로 여러 파일을 고르고, 우클릭 메뉴로 한 번에 채팅에 첨부·휴지통 확인", async ({
  app,
  window,
  projectDir,
}) => {
  await writeFile(join(projectDir, "a.ts"), "export const a = 1;\n");
  await writeFile(join(projectDir, "b.ts"), "export const b = 2;\n");
  await app.evaluate(({ Menu }) => {
    const build = Menu.buildFromTemplate.bind(Menu);
    Menu.buildFromTemplate = (template) => {
      const menu = build(template);
      menu.popup = (options) => {
        const record = globalThis as { menuItems?: unknown };
        record.menuItems = menu.items.map((item) => `${item.label || "-"}${item.enabled ? "" : " (비활성)"}`);
        menu.items.find((item) => item.label.startsWith("채팅에 "))?.click();
        options?.callback?.();
      };
      return menu;
    };
  });
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await expect(tree).toHaveAttribute("aria-multiselectable", "true");
  const item = (name: RegExp) => tree.getByRole("treeitem", { name });
  const tabs = window.getByRole("tablist", { name: "열린 파일" }).getByRole("tab");
  await item(/^a\.ts/).click();
  await expect(tabs).toHaveCount(1, { timeout: 15_000 });

  // ⌘클릭: 더하기 (열지 않음) · 행 순서 src/ · a.ts · b.ts · package.json · README.md
  await item(/^b\.ts/).click({ modifiers: ["Meta"] });
  await expect(item(/^a\.ts/)).toHaveAttribute("aria-selected", "true");
  await expect(item(/^b\.ts/)).toHaveAttribute("aria-selected", "true");
  await expect(tabs).toHaveCount(1);
  // ⇧클릭: 기준(b.ts)부터 README.md까지
  await item(/^README\.md/).click({ modifiers: ["Shift"] });
  await expect(tree.locator("[role=treeitem][aria-selected=true]")).toHaveCount(3);
  await expect(item(/^a\.ts/)).toHaveAttribute("aria-selected", "false");
  await expect(tabs).toHaveCount(1);

  // 고른 것 중 하나를 우클릭: 고른 것 그대로, 개수가 붙은 메뉴 → 채팅에 3개 첨부
  await item(/^package\.json/).click({ button: "right" });
  expect(await app.evaluate(() => (globalThis as { menuItems?: unknown }).menuItems)).toEqual([
    "새 파일… (비활성)",
    "새 폴더… (비활성)",
    "-",
    "Finder에서 보기",
    "경로 3개 복사",
    "상대 경로 3개 복사",
    "-",
    "채팅에 3개 첨부",
    "-",
    "이름 변경… (비활성)",
    "3개 항목을 휴지통으로 이동",
  ]);
  await expect(tree.locator("[role=treeitem][aria-selected=true]")).toHaveCount(3);
  const cards = window
    .locator("[data-component=AttachmentTray] [data-component=AttachmentCard]")
    .filter({ hasNotText: "보고 있는 파일" });
  await expect(cards).toHaveCount(3);

  // ⌘⌫: 고른 것 모두를 한 번에 확인 (취소)
  await item(/^package\.json/).click({ modifiers: ["Meta"] });
  await item(/^package\.json/).click({ modifiers: ["Meta"] });
  await tree.press("Meta+Backspace");
  const dialog = window.getByRole("alertdialog");
  await expect(dialog).toContainText("3개 항목을 휴지통으로 옮길까요?");
  await dialog.getByRole("button", { name: "취소" }).click();
  expect(await exists(join(projectDir, "b.ts"))).toBe(true);
});

// NB: ⇧↓로 범위를 늘리고, 고른 것 중 하나를 끌면 모두 — 폴더에 놓으면 함께 이동, 대화에 놓으면 모두 첨부
test("⇧↓로 고른 여러 파일을 끌어 폴더로 함께 옮기고, 대화에 놓으면 모두 첨부", async ({ window, projectDir }) => {
  await writeFile(join(projectDir, "a.ts"), "export const a = 1;\n");
  await writeFile(join(projectDir, "b.ts"), "export const b = 2;\n");
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  const item = (name: RegExp) => tree.getByRole("treeitem", { name });
  await item(/^a\.ts/).click();
  await tree.press("Shift+ArrowDown");
  await expect(tree.locator("[role=treeitem][aria-selected=true]")).toHaveCount(2);
  await expect(item(/^b\.ts/)).toHaveAttribute("aria-selected", "true");

  // 고른 것 중 하나(b.ts)를 src에 놓으면 둘 다 옮겨짐, 토스트는 한 번
  await item(/^b\.ts/).dragTo(item(/^src/));
  // 둘은 함께(병렬로) 옮겨짐 — 둘 다 끝날 때까지
  await expect
    .poll(async () => [await exists(join(projectDir, "src", "a.ts")), await exists(join(projectDir, "src", "b.ts"))], {
      timeout: 10_000,
    })
    .toEqual([true, true]);
  await expect(window.locator("[data-component=ToastTitle]").filter({ hasText: "2개 항목 이동함 → src" })).toHaveCount(
    1,
  );

  // 옮긴 뒤에도 둘 다 고른 채 — 하나를 대화에 놓으면 둘 다 첨부
  await expect(item(/^a\.ts/)).toHaveAttribute("aria-selected", "true");
  await item(/^a\.ts/).dragTo(window.locator("[data-component=DropZone]"));
  const cards = window
    .locator("[data-component=AttachmentTray] [data-component=AttachmentCard]")
    .filter({ hasNotText: "보고 있는 파일" });
  await expect(cards).toHaveCount(2);
});

// VS Code·Xcode처럼: 옮긴 파일의 탭은 닫히거나 '삭제됨'이 되지 않고 새 경로를 따라감
test("열린 파일을 폴더로 끌면 탭이 새 경로로 남고, 저장 안 한 변경과 표시가 유지된다", async ({
  window,
  projectDir,
}) => {
  await writeFile(join(projectDir, "a.ts"), "export const a = 1;\n");
  await writeFile(join(projectDir, "b.ts"), "export const b = 2;\n");
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  const item = (name: RegExp) => tree.getByRole("treeitem", { name });
  const tabOf = (path: string) => window.locator(`[role=tab][title="${path}"]`);

  // a.ts는 고쳐서 저장 안 함, b.ts는 저장된 채로 열어 둠
  await item(/^a\.ts/).dblclick();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("export const a", { timeout: 15_000 });
  await editor.click();
  await window.keyboard.press("Meta+End");
  await window.keyboard.type("\n// moved");
  await expect(tabOf("a.ts").getByLabel("저장 안 됨")).toBeAttached();
  await item(/^b\.ts/).dblclick();
  await expect(tabOf("b.ts")).toHaveAttribute("aria-selected", "true");

  await item(/^b\.ts/).dragTo(item(/^src/));
  await expect.poll(() => exists(join(projectDir, "src", "b.ts"))).toBe(true);
  // 펼친 src에 옮긴 행이 그려진 뒤에 다음 끌기 (그 전에 잡으면 행이 밀려 다른 행을 끌게 됨)
  await expect(tree.locator('[data-path="src/b.ts"]')).toBeVisible();
  await expect(item(/^greet\.ts/)).toBeVisible();
  await item(/^a\.ts/).dragTo(item(/^src/));
  await expect.poll(() => exists(join(projectDir, "src", "a.ts"))).toBe(true);
  // 옛 경로 삭제 감시 이벤트(100ms 묶음)가 도착한 뒤에도
  await window.waitForTimeout(600);

  await expect(tabOf("src/b.ts")).toBeVisible();
  await expect(tabOf("src/a.ts")).toBeVisible();
  await expect(tabOf("a.ts")).toHaveCount(0);
  await expect(tabOf("b.ts")).toHaveCount(0);
  await expect(tabOf("src/a.ts").getByLabel("저장 안 됨")).toBeAttached();
  await expect(window.locator("[data-component=EditorBanner]")).toHaveCount(0);

  // 내용은 저장 안 한 변경 그대로, 저장하면 새 경로에 씀
  await tabOf("src/a.ts").click();
  await expect(editor).toContainText("// moved");
  await editor.click();
  await window.keyboard.press("Meta+s");
  await expect(tabOf("src/a.ts").getByLabel("저장 안 됨")).toHaveCount(0);
  expect(await readFile(join(projectDir, "src", "a.ts"), "utf8")).toContain("// moved");
  expect(await exists(join(projectDir, "a.ts"))).toBe(false);
});

test("이름 입력에서 한글 조합을 끝내는 Enter로는 확정하지 않고, 다음 Enter로 확정", async ({ window, projectDir }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await window.getByRole("button", { name: "새 파일" }).click();
  const name = tree.getByRole("textbox", { name: "이름" });
  await name.fill("메모");
  // "장"을 조합 중인 상태에서 Enter (macOS는 조합을 확정하는 Enter 뒤에 일반 Enter를 한 번 더 보냄)
  const cdp = await window.context().newCDPSession(window);
  await cdp.send("Input.imeSetComposition", { text: "장", selectionStart: 1, selectionEnd: 1 });
  await window.keyboard.press("Enter");
  await expect(name).toHaveValue("메모장");
  expect(await exists(join(projectDir, "메모장"))).toBe(false);
  // IME가 조합을 확정한 뒤 일반 Enter
  await cdp.send("Input.insertText", { text: "장" });
  await expect(name).toHaveValue("메모장");
  await window.keyboard.press("Enter");
  await expect(tree.getByRole("treeitem", { name: /^메모장/ })).toBeVisible();
  await expect.poll(() => exists(join(projectDir, "메모장"))).toBe(true);
});

// 채팅에 첨부 (FM-07, 목업 03 "채팅에 첨부 ⇧⌘L"): 우클릭 메뉴·⇧⌘L·트리에서 대화로 끌어 놓기 — 모두 @경로 칩 + 입력창 포커스
test("탐색기 파일을 대화에 첨부: 우클릭 메뉴, ⇧⌘L, 끌어 놓기", async ({ app, window }) => {
  await app.evaluate(({ Menu }) => {
    const build = Menu.buildFromTemplate.bind(Menu);
    Menu.buildFromTemplate = (template) => {
      const menu = build(template);
      menu.popup = (options) => {
        menu.items.find((item) => item.label === "채팅에 첨부")?.click();
        options?.callback?.();
      };
      return menu;
    };
  });
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  const tray = window.locator("[data-component=AttachmentTray]");
  // 첨부 카드만 (보고 있는 파일 칩 "보고 있는 파일 · 함께 보냄"은 첨부가 아님)
  const attached = (name: string) =>
    tray.locator("[data-component=AttachmentCard]").filter({ hasText: name }).filter({ hasNotText: "보고 있는 파일" });
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });

  await tree.getByRole("treeitem", { name: /^README\.md/ }).click({ button: "right" });
  await expect(attached("README.md")).toHaveCount(1);
  await expect(input).toBeFocused();

  await tree.getByRole("treeitem", { name: /^package\.json/ }).click();
  await tree.press("Meta+Shift+L");
  await expect(attached("package.json")).toHaveCount(1);

  await tree.getByRole("treeitem", { name: /^src/ }).click();
  await tree.getByRole("treeitem", { name: /greet\.ts/ }).dragTo(window.locator("[data-component=DropZone]"));
  await expect(attached("greet.ts")).toHaveCount(1);

  // 폴더도 @경로/ 참조로 (목업 03-09b — Claude가 직접 둘러봄), 칩은 폴더 아이콘
  await tree.getByRole("treeitem", { name: /^src/ }).click({ button: "right" });
  const folder = tray
    .locator("[data-component=AttachmentCard]")
    .filter({ hasText: /^src/ })
    .filter({ hasNotText: "보고 있는 파일" });
  await expect(folder).toHaveCount(1);
  await expect(folder.locator("img").first()).toHaveAttribute("src", /folder/);
  await expect(folder).toContainText("폴더 · 프로젝트 루트");
});

// 목업 03 드래그: 기본 스냅숏(사이드 패널 폭 전체 행) 대신 아이콘 + 이름 고스트, 원본 행은 흐리게 — 입력창에 놓으면 첨부되고 흐림이 풀림
test("탐색기에서 끌 때: 아이콘·이름 고스트, 원본 행 흐림, 입력창에 놓으면 첨부되고 흐림이 풀림", async ({ window }) => {
  await openProject(window);
  // 고스트로 쓴 요소를 기록 (그린 직후 지워져 화면에서는 볼 수 없음)
  // 문서 캡처 단계에서 그 끌기의 setDragImage를 감쌈 (앱 리스너보다 먼저)
  await window.evaluate(() => {
    const record: { component: string | undefined; text: string | null; x: number; y: number }[] = [];
    Object.assign(globalThis, { dragGhosts: record });
    document.addEventListener(
      "dragstart",
      (event) => {
        const transfer = event.dataTransfer;
        const original = transfer?.setDragImage.bind(transfer);
        transfer &&
          original &&
          (transfer.setDragImage = (element: Element, x: number, y: number) => {
            record.push({ component: (element as HTMLElement).dataset["component"], text: element.textContent, x, y });
            original(element, x, y);
          });
      },
      true,
    );
  });
  const tree = window.getByRole("tree", { name: "파일" });
  const row = tree.getByRole("treeitem", { name: /^README\.md/ });
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const rowBox = await row.boundingBox();
  const dropBox = await input.boundingBox();
  await window.mouse.move((rowBox?.x ?? 0) + 40, (rowBox?.y ?? 0) + 10);
  await window.mouse.down();
  await window.mouse.move((rowBox?.x ?? 0) + 60, (rowBox?.y ?? 0) + 30, { steps: 4 });
  await window.mouse.move((dropBox?.x ?? 0) + 40, (dropBox?.y ?? 0) + 10, { steps: 8 });
  // 끄는 동안 원본 행은 흐림
  await expect(row).toHaveAttribute("data-drag-source");
  // 놓기 안내는 불투명 캡슐 (반투명 오버레이 위 글자는 빈 대화 안내와 겹쳐 읽히지 않았음)
  const label = window.locator("[data-component=DropLabel]");
  await expect(label).toBeVisible();
  expect(await label.evaluate((node) => getComputedStyle(node).backgroundColor)).not.toMatch(
    /rgba\(0, 0, 0, 0\)|transparent/,
  );
  await window.mouse.up();

  const ghosts = await window.evaluate(
    () =>
      (globalThis as unknown as { dragGhosts: { component: string; text: string; x: number; y: number }[] }).dragGhosts,
  );
  expect(ghosts).toEqual([{ component: "DragGhost", text: "README.md", x: -12, y: -12 }]);
  await expect(
    window
      .locator("[data-component=AttachmentTray] [data-component=AttachmentCard]")
      .filter({ hasText: "README.md" })
      .filter({ hasNotText: "보고 있는 파일" }),
  ).toHaveCount(1);
  // 트리 밖에 놓아도 끄는 상태가 풀림
  await expect(row).not.toHaveAttribute("data-drag-source");
});

// 목업 03: 같은 파일을 다시 첨부하면 카드를 또 만들지 않고 기존 카드를 잠깐 강조 (예전에는 같은 @경로 카드가 쌓여 맥락만 차지)
test("같은 파일을 다시 첨부하면 카드는 하나, 기존 카드를 강조", async ({ window }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const cards = window
    .locator("[data-component=AttachmentTray] [data-component=AttachmentCard]")
    .filter({ hasText: "package.json" })
    .filter({ hasNotText: "보고 있는 파일" });

  await tree.getByRole("treeitem", { name: /^package\.json/ }).click();
  await tree.press("Meta+Shift+L");
  await expect(cards).toHaveCount(1);
  await expect(cards.locator("[data-attachment-flash]")).toHaveCount(0);

  // ⇧⌘L로 한 번 더, 이어서 끌어 놓기로 또 → 그래도 하나, 기존 카드 강조
  await tree.getByRole("treeitem", { name: /^package\.json/ }).click();
  await tree.press("Meta+Shift+L");
  await expect(cards.locator("[data-attachment-flash]")).toHaveCount(1);
  await tree.getByRole("treeitem", { name: /^package\.json/ }).dragTo(window.locator("[data-component=DropZone]"));
  await window.waitForTimeout(300);
  await expect(cards).toHaveCount(1);
});

// 보고 있는 파일 카드가 실제 보내기와 같은 판단을 따름: 같은 파일을 따로 첨부하면 카드 하나(예전엔 같은 경로 두 장), 스킬 명령이면 "보내지 않음"
test("보고 있는 파일 카드: 같은 파일을 첨부하면 숨고, 빼면 돌아오며, 스킬 명령에는 보내지 않는다고 알림", async ({
  window,
}) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await tree.getByRole("treeitem", { name: /^package\.json/ }).click();
  const active = window.locator("[data-component=ActiveFileCard]");
  // 기본은 제안 (UX-AUDIT C3): 눌러서 함께 보내기로
  await expect(active).toContainText("보고 있는 파일 · 눌러서 함께 보내기");
  await active.getByRole("button").click();
  await expect(active).toContainText("보고 있는 파일 · 함께 보냄");

  // 같은 파일을 따로 첨부 → 보고 있는 파일 카드는 숨고 package.json 카드는 하나
  await tree.press("Meta+Shift+L");
  const tray = window.locator("[data-component=AttachmentTray]");
  await expect(tray.locator("[data-component=AttachmentCard]").filter({ hasText: "package.json" })).toHaveCount(1);
  await expect(active).toHaveCount(0);

  // 첨부를 빼면 다시 보고 있는 파일 카드
  await window.getByRole("button", { name: "package.json 첨부 제거" }).click();
  await expect(active).toContainText("함께 보냄");

  // 스킬 명령(/)에는 붙지 않으므로 그렇게 알림
  await input.fill("/review");
  await expect(active).toContainText("명령에는 보내지 않음");
  await input.fill("");
  await expect(active).toContainText("함께 보냄");
});

// 목업 03-06: 우클릭한 행은 선택 + 메뉴가 열린 동안 외곽선 (닫으면 외곽선만 사라짐), 빈 곳이면 트리 전체
test("우클릭 메뉴가 열린 동안 대상 행에 외곽선, 닫으면 사라짐, 빈 곳은 트리 전체", async ({ app, window }) => {
  // 네이티브 메뉴를 열린 채로 두었다가 테스트가 닫음 (popup의 닫힘 콜백을 보관)
  await app.evaluate(({ Menu }) => {
    const build = Menu.buildFromTemplate.bind(Menu);
    Menu.buildFromTemplate = (template) => {
      const menu = build(template);
      menu.popup = (options) => {
        (globalThis as { closeMenu?: () => void }).closeMenu = () => options?.callback?.();
      };
      return menu;
    };
  });
  const closeMenu = () => app.evaluate(() => (globalThis as { closeMenu?: () => void }).closeMenu?.());
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  const readme = tree.getByRole("treeitem", { name: /^README\.md/ });
  await readme.click({ button: "right" });
  await expect(readme).toHaveAttribute("data-menu-target", "true");
  // 목업 03-06: 우클릭한 행은 선택되고, 메뉴가 열린 동안만 외곽선
  await expect(readme).toHaveAttribute("aria-selected", "true");
  await expect(readme).toHaveCSS("outline-style", "solid");
  await closeMenu();
  await expect(readme).not.toHaveAttribute("data-menu-target");
  await expect(readme).toHaveAttribute("aria-selected", "true");

  // 빈 곳: 메뉴 대상이 프로젝트 루트라 트리 전체
  const box = await tree.boundingBox();
  box && (await window.mouse.click(box.x + box.width / 2, box.y + box.height - 8, { button: "right" }));
  await expect(tree).toHaveAttribute("data-menu-target", "true");
  await closeMenu();
  await expect(tree).not.toHaveAttribute("data-menu-target");
});
