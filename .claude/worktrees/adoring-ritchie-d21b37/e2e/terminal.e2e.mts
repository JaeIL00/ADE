import { execFileSync } from "node:child_process";
import { chmod, mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, fillScreen, launchApp, openProject, runMenuCommand, test } from "./fixtures/app.mts";

// 값이 없으면 테스트 실패
const fail = (message: string): never => {
  throw new Error(message);
};
const must = <T,>(value: T | null | undefined, message: string): T => value ?? fail(message);

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=e2e@t", "-c", "user.name=e2e", ...args], {
    cwd,
    encoding: "utf8",
  });

test("⌃`로 터미널을 열고 echo 결과를 본다, 작업 폴더는 프로젝트 루트 (TM-01·04)", async ({ window, projectDir }) => {
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const terminal = window.locator("[data-component=TerminalPanel] .xterm").first();
  await expect(terminal).toBeVisible({ timeout: 10_000 });
  await terminal.click();
  await window.keyboard.type("echo ok-from-ade; pwd\n");
  const screen = window.locator("[data-component=TerminalPanel] .xterm-rows").first();
  await expect(screen).toContainText("ok-from-ade", { timeout: 10_000 });
  await expect(screen).toContainText(projectDir.split("/").at(-1) ?? "basic");
});

test("터미널 탭을 추가하고 닫는다 (TM-03)", async ({ window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const tabs = window.getByRole("tablist", { name: "터미널" }).getByRole("tab");
  await expect(tabs).toHaveCount(1, { timeout: 10_000 });
  await window.getByRole("button", { name: "새 터미널" }).click();
  await expect(tabs).toHaveCount(2);
  await tabs.nth(1).hover();
  await tabs.nth(1).getByRole("button", { name: /닫기/ }).click();
  await expect(tabs).toHaveCount(1);
});

// 토스트 목록이 바뀔 때마다 오류 콜백이 새로 만들어져 "터미널이 없으면 하나 연다"가 다시 실행되던 문제 (감사 11번)
test("마지막 터미널 탭을 닫은 뒤 토스트가 떠도 터미널이 다시 열리지 않는다", async ({ window, projectDir }) => {
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => 'hi';\n");
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const tabs = window.getByRole("tablist", { name: "터미널" }).getByRole("tab");
  await expect(tabs).toHaveCount(1, { timeout: 10_000 });
  await tabs.first().hover();
  await tabs.first().getByRole("button", { name: /닫기/ }).click();
  await expect(tabs).toHaveCount(0);

  // 커밋 완료 토스트를 띄움
  await window.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
  await expect(window.getByRole("list", { name: "Changes" }).getByText("greet.ts")).toBeVisible({ timeout: 5_000 });
  await window.getByRole("button", { name: "모두 stage" }).click();
  // Staged 목록이 갱신돼 커밋이 가능해진 뒤 ⌘⏎
  await expect(window.getByRole("list", { name: "Staged" }).getByText("greet.ts")).toBeVisible();
  const message = window.getByRole("textbox", { name: "커밋 메시지" });
  await message.fill("[feat] 인사 변경");
  await message.press("Meta+Enter");
  const toast = window.getByText(/커밋함 · [0-9a-f]{7}/);
  await expect(toast).toBeVisible({ timeout: 10_000 });
  // 토스트가 뜰 때와 사라질 때 모두 목록이 바뀜
  await expect(toast).toBeHidden({ timeout: 10_000 });
  await expect(tabs).toHaveCount(0);
});

test("앱 전역 키(⇧⌘⏎ 대화 집중)는 셸로 보내지 않음: 입력 중인 명령이 실행되지 않고 앱 메뉴가 받음", async ({
  window,
}) => {
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const terminal = window.locator("[data-component=TerminalPanel] .xterm").first();
  await expect(terminal).toBeVisible({ timeout: 10_000 });
  await terminal.click();
  const screen = window.locator("[data-component=TerminalPanel] .xterm-rows").first();
  // 셸이 프롬프트를 그린 뒤에 입력 (먼저 치면 프롬프트가 그려지며 입력 줄이 다시 그려짐)
  await window.keyboard.type("echo shell-ready\n");
  await expect(screen).toContainText(/shell-ready[\s\S]*shell-ready/, { timeout: 10_000 });
  const runs = async (): Promise<number> => ((await screen.textContent()) ?? "").split("not-yet-run").length - 1;
  await window.keyboard.type("echo not-yet-run");
  await expect.poll(runs).toBe(1);
  await window.evaluate(() => {
    const store = window as unknown as { enter?: KeyboardEvent };
    document.addEventListener("keydown", (event) => void (event.code === "Enter" && (store.enter = event)), true);
  });
  await window.keyboard.press("Shift+Meta+Enter");
  await window.waitForTimeout(500);
  // 실행됐다면 입력 줄 말고 출력 줄에도 한 번 더 나옴
  expect(await runs()).toBe(1);
  expect(await window.evaluate(() => (window as unknown as { enter?: KeyboardEvent }).enter?.defaultPrevented)).toBe(
    false,
  );
  await window.keyboard.press("Enter");
  await expect.poll(runs).toBeGreaterThanOrEqual(2);
});

test("⌘W는 터미널에 포커스가 있으면 활성 터미널 탭만 닫음", async ({ app, window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const tabs = window.getByRole("tablist", { name: "터미널" }).getByRole("tab");
  await expect(tabs).toHaveCount(1, { timeout: 10_000 });
  await window.getByRole("button", { name: "새 터미널" }).click();
  await expect(tabs).toHaveCount(2);
  await window.locator("[data-component=TerminalPanel] .xterm").last().click();
  await runMenuCommand(app, "file.closeTab");
  await expect(tabs).toHaveCount(1);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
});

// TM-05 (목업 09): Claude가 실행한 명령을 사용자가 터미널에서 다시 돌려 봄 — 새 탭 "claude: 명령"에서 바로 실행
test("Bash 카드의 '터미널에서 다시 실행'은 새 터미널 탭을 열어 그 명령을 실행한다 (TM-05)", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("긴 명령");
  await input.press("Enter");
  const card = window.locator("[data-component=ToolCard]").filter({ hasText: "npm run build" });
  await expect(card.getByText("build line 20")).toBeVisible({ timeout: 10_000 });
  // 뒤따르는 스트리밍이 자동 스크롤로 카드를 포인터 밑에서 빼지 않게 턴 끝까지 기다림
  await expect(window.getByText("정리 60.")).toBeVisible({ timeout: 15_000 });

  // 평소엔 숨어 있다가 카드에 마우스를 올리면 보임 (대화를 읽을 때 버튼이 시선을 끌지 않게)
  const actions = card.locator("[data-component=CommandActions]");
  // 숨어 있을 때 자리를 차지하지 않음 (상태 표시가 머리 줄 끝에 붙어 있게)
  await expect(actions).toHaveCSS("opacity", "0");
  expect((await actions.boundingBox())?.width).toBe(0);
  await card.hover();
  await expect(actions).toHaveCSS("opacity", "1");
  expect((await actions.boundingBox())?.width).toBeGreaterThan(100);
  await expect(actions.getByRole("button", { name: "명령 복사" })).toBeVisible();
  await actions.getByRole("button", { name: "터미널에서 다시 실행" }).click();

  // 터미널이 닫혀 있었으면 열고, 빈 셸을 따로 만들지 않고 그 명령의 탭 하나만
  const tabs = window.getByRole("tablist", { name: "터미널" }).getByRole("tab");
  await expect(tabs).toHaveCount(1, { timeout: 10_000 });
  await expect(tabs.first()).toContainText("claude: npm run build");
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  const screen = window.locator("[data-component=TerminalPanel] .xterm-rows").first();
  await expect(screen).toContainText("npm run build", { timeout: 10_000 });

  // 터미널이 이미 열려 있으면 새 탭을 하나 더 (기존 셸의 작업을 덮지 않음)
  await card.hover();
  await actions.getByRole("button", { name: "터미널에서 다시 실행" }).click();
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");

  // 목업 09-06: 다시 실행한 카드 아래 "…탭에서 실행" 링크 — 누르면 그 탭(가장 최근)으로
  const link = card.locator("[data-component=RerunLink]");
  await expect(link).toContainText(/claude: npm run build 탭에서 실행/);
  await tabs.first().click();
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  await link.click();
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  // 탭을 모두 닫으면 링크도 사라짐 (갈 곳이 없는 링크를 남기지 않음)
  // 명령이 아직 돌고 있으면 닫기 확인이 뜨므로 그때는 "종료"
  const close = async (index: number): Promise<void> => {
    const count = await tabs.count();
    await tabs.nth(index).getByRole("button", { name: /닫기/ }).click();
    await window
      .getByRole("button", { name: "종료", exact: true })
      .click({ timeout: 1_500 })
      .catch(() => undefined);
    await expect(tabs).toHaveCount(count - 1);
  };
  await close(1);
  await close(0);
  await expect(link).toHaveCount(0);
});

// TM-06 (목업 09-07): 터미널 출력을 끌어 선택 → 떠 있는 "채팅에 첨부"·⌘L → 입력창에 터미널 출력 카드
test("터미널에서 선택한 출력을 채팅에 첨부한다: 떠 있는 버튼, ⌘L, Esc로 해제 (TM-06)", async ({ app, window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const terminal = window.locator("[data-component=TerminalPanel] .xterm").first();
  await expect(terminal).toBeVisible({ timeout: 10_000 });
  await terminal.click();
  await window.keyboard.type("printf 'alpha-out\\nbeta-out\\n'\n");
  const rows = window.locator("[data-component=TerminalPanel] .xterm-rows > div");
  const first = rows.filter({ hasText: /^alpha-out\s*$/ });
  const last = rows.filter({ hasText: /^beta-out\s*$/ });
  await expect(last).toBeVisible({ timeout: 10_000 });

  // 두 줄을 끌어 선택 (둘째 줄은 글자 끝 근처까지 — 선택된 줄은 글자가 조각나 다시 그려지므로 행 상자로 셈)
  const select = async (): Promise<void> => {
    const from = must(await first.boundingBox(), "첫 줄 없음");
    const to = must(await last.boundingBox(), "둘째 줄 없음");
    await window.mouse.move(from.x + 1, from.y + from.height / 2);
    await window.mouse.down();
    await window.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 5 });
    await window.mouse.up();
  };
  const float = window.locator("[data-component=SelectionActions]");
  await select();
  await expect(float).toBeVisible();
  await expect(float).toContainText("채팅에 첨부");
  // 선택 끝 줄 바로 아래 (멀리 떨어져 있지 않음)
  const end = await last.boundingBox();
  const button = await float.boundingBox();
  expect(button && end ? button.y - (end.y + end.height) : -1).toBeGreaterThanOrEqual(0);
  expect(button && end ? button.y - (end.y + end.height) : 99).toBeLessThan(24);

  await float.click();
  const cards = window.locator("[data-component=Composer] [data-component=AttachmentCard][data-kind=pasted]");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("터미널 출력 · 2줄");
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toBeFocused();
  await expect(float).toHaveCount(0);

  // ⌘L(앱 메뉴 "채팅 입력창 포커스"): 터미널에 포커스·선택이 있으면 첨부하고 입력창으로
  // 같은 출력은 한 번만 붙으므로 먼저 뺌
  await cards.first().hover();
  await cards
    .first()
    .getByRole("button", { name: /빼기|제거/ })
    .click();
  await expect(cards).toHaveCount(0);
  await terminal.click();
  await select();
  await expect(float).toBeVisible();
  await runMenuCommand(app, "chat.focusComposer");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("터미널 출력 · 2줄");
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toBeFocused();

  // Esc: 선택 해제 → 버튼도 사라짐
  await terminal.click();
  await select();
  await expect(float).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(float).toHaveCount(0);
});

// 목업 09-03: 어느 탭에서 무엇이 도는지 보이고, 실행 중인 탭은 실수로 닫히지 않음 (dev 서버를 끄지 않게)
test("실행 중인 프로세스가 탭 이름·점으로 보이고, 닫으면 확인을 거친다", async ({ window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const terminal = window.locator("[data-component=TerminalPanel] .xterm").first();
  await expect(terminal).toBeVisible({ timeout: 10_000 });
  const tabs = window.getByRole("tablist", { name: "터미널" }).getByRole("tab");
  const running = tabs.first().locator("[data-component=TerminalRunning]");
  // 닫기 버튼은 hover 없이도 보임
  await expect(tabs.first().getByRole("button", { name: /닫기/ })).toBeVisible();
  await terminal.click();
  const screen = window.locator("[data-component=TerminalPanel] .xterm-rows").first();
  await window.keyboard.type("echo ready\n");
  await expect(screen).toContainText(/ready[\s\S]*ready/, { timeout: 10_000 });
  await expect(running).toHaveCount(0);

  await window.keyboard.type("sleep 30\n");
  await expect(running).toBeVisible({ timeout: 5_000 });
  await expect(tabs.first()).toContainText("sleep");

  // 닫기 → 확인 (기본 포커스 취소) → 취소하면 그대로
  await tabs.first().getByRole("button", { name: /닫기/ }).click();
  const dialog = window.getByRole("alertdialog");
  await expect(dialog).toContainText("‘sleep’ 프로세스가 실행 중입니다");
  await expect(dialog.getByRole("button", { name: "취소" })).toBeFocused();
  await dialog.getByRole("button", { name: "취소" }).click();
  await expect(tabs).toHaveCount(1);

  // 끝나면 점이 사라지고 이름이 셸로, 닫기는 바로
  await terminal.click();
  await window.keyboard.press("Control+c");
  await expect(running).toHaveCount(0, { timeout: 5_000 });
  await expect(tabs.first()).toContainText("zsh 1");
  await tabs.first().getByRole("button", { name: /닫기/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(tabs).toHaveCount(0);
});

// 목업 09-03 탭 우클릭 메뉴: 네이티브 메뉴는 Playwright로 누를 수 없어 popup을 가로채 항목을 기록하고 지정한 항목을 고름
test("터미널 탭 우클릭 메뉴(출력 지우기·이름 변경·탭 복제)와 두 번 클릭 이름 변경", async ({ app, window }) => {
  await app.evaluate(({ Menu }) => {
    const build = Menu.buildFromTemplate.bind(Menu);
    Menu.buildFromTemplate = (template) => {
      const menu = build(template);
      menu.popup = (options) => {
        const store = globalThis as { menuLabels?: unknown; menuEnabled?: unknown; menuChoice?: string };
        store.menuLabels = menu.items.map((item) => item.label || "-");
        store.menuEnabled = menu.items.filter((item) => item.label).map((item) => item.enabled);
        menu.items.find((item) => item.label === store.menuChoice)?.click();
        options?.callback?.();
      };
      return menu;
    };
  });
  const choose = (label: string): Promise<void> =>
    app.evaluate((_electron, choice) => void ((globalThis as { menuChoice?: string }).menuChoice = choice), label);
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const terminal = window.locator("[data-component=TerminalPanel] .xterm").first();
  await expect(terminal).toBeVisible({ timeout: 10_000 });
  const tabs = window.getByRole("tablist", { name: "터미널" }).getByRole("tab");
  const screen = window.locator("[data-component=TerminalPanel] .xterm-rows").first();
  await terminal.click();
  await window.keyboard.type("echo clear-me-please\n");
  await expect(screen).toContainText(/clear-me-please[\s\S]*clear-me-please/, { timeout: 10_000 });

  // 항목 구성 · 실행 중이 아니면 프로세스 종료는 비활성 → 출력 지우기
  await choose("출력 지우기");
  await tabs.first().click({ button: "right" });
  expect(await app.evaluate(() => (globalThis as { menuLabels?: unknown }).menuLabels)).toEqual([
    "이름 변경…",
    "탭 복제",
    "-",
    "출력 지우기",
    "-",
    "프로세스 종료",
    "터미널 종료",
  ]);
  expect(await app.evaluate(() => (globalThis as { menuEnabled?: unknown }).menuEnabled)).toEqual([
    true,
    true,
    true,
    false,
    true,
  ]);
  await expect(screen).not.toContainText("clear-me-please");

  // 두 번 클릭 → 이름 입력 (전체 선택) → ⏎
  await tabs.first().dblclick();
  const name = window.getByRole("textbox", { name: "터미널 이름" });
  await expect(name).toBeFocused();
  await window.keyboard.type("dev 서버");
  await window.keyboard.press("Enter");
  await expect(tabs.first()).toContainText("dev 서버");
  await expect(name).toHaveCount(0);

  // 메뉴 "이름 변경…" → 비우고 ⏎ → 자동 이름으로
  await choose("이름 변경…");
  await tabs.first().click({ button: "right" });
  await expect(name).toBeFocused();
  await window.keyboard.press("Backspace");
  await window.keyboard.press("Enter");
  await expect(tabs.first()).toContainText("zsh 1");

  // Esc는 취소
  await tabs.first().dblclick();
  await window.keyboard.type("버릴 이름");
  await window.keyboard.press("Escape");
  await expect(tabs.first()).toContainText("zsh 1");

  // 탭 복제 → 새 터미널
  await choose("탭 복제");
  await tabs.first().click({ button: "right" });
  await expect(tabs).toHaveCount(2);
});

// 목업 09 TerminalError: 셸을 못 띄우면 빈 패널 + 잠깐 토스트 대신 그 자리에 원인·다시 시도 (예전엔 다시 열어도 재시도하지 않아 막다른 길)
test("터미널 시작 실패: 빈 자리에 원인과 다시 시도, 고친 뒤 다시 시도하면 셸이 뜬다", async ({
  window,
  projectDir,
}) => {
  await openProject(window);
  // 작업 폴더를 잠시 옮겨 셸 시작 실패를 만듦
  await rename(projectDir, `${projectDir}-moved`);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const failure = window.locator("[data-component=TerminalError]");
  await expect(failure).toBeVisible({ timeout: 10_000 });
  await expect(failure).toContainText("터미널을 시작하지 못했습니다");
  await expect(failure).toContainText("작업 폴더");
  await failure.getByRole("button", { name: "자세히" }).click();
  await expect(failure).toContainText("FILE_NOT_FOUND");
  // 긴 경로가 좁은 패널을 가로로 넘치지 않음 (본문은 폴더 이름만, 자세히는 줄바꿈)
  expect(await failure.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);

  // 폴더를 되돌리고 다시 시도 → 셸
  await rename(`${projectDir}-moved`, projectDir);
  await failure.getByRole("button", { name: "다시 시도" }).click();
  await expect(window.locator("[data-component=TerminalPanel] .xterm").first()).toBeVisible({ timeout: 10_000 });
  await expect(failure).toHaveCount(0);
});

// 목업 09: 출력의 "파일 경로:줄:열"은 ⌘클릭으로 편집기 그 줄, 주소는 브라우저 — 올라가면 안내, 그냥 클릭은 아무 일도 없음
test("터미널 출력의 파일 경로:줄은 ⌘클릭으로 편집기에서 열고, 주소는 안내만 (그냥 클릭은 무시)", async ({ window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const terminal = window.locator("[data-component=TerminalPanel] .xterm").first();
  await expect(terminal).toBeVisible({ timeout: 10_000 });
  await terminal.click();
  await window.keyboard.type("printf ' FAIL src/greet.ts:1:14\\n Local: http://localhost:5173/\\n'\n");
  const rows = window.locator("[data-component=TerminalPanel] .xterm-rows > div");
  await expect(rows.filter({ hasText: /^ FAIL src\/greet\.ts:1:14\s*$/ })).toBeVisible({ timeout: 10_000 });

  // 화면에서 글자 위치 (DOM 렌더러의 글자 노드를 Range로 잼)
  const pointOf = (pattern: string): Promise<{ readonly x: number; readonly y: number }> =>
    window.evaluate((text) => {
      const rowsBox = document.querySelector("[data-component=TerminalPanel] .xterm-rows");
      const walker = document.createTreeWalker(rowsBox ?? document.body, NodeFilter.SHOW_TEXT);
      const nodes = Array.from({ length: 400 }, () => walker.nextNode()).filter((node): node is Text => node !== null);
      const node = nodes.filter((item) => item.data.includes(text)).at(-1);
      const range = document.createRange();
      const start = node?.data.indexOf(text) ?? 0;
      node && range.setStart(node, start + 2);
      node && range.setEnd(node, start + 3);
      const box = range.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    }, pattern);

  const file = await pointOf("src/greet.ts:1:14");
  await window.mouse.move(file.x, file.y);
  const panel = window.locator("[data-component=TerminalPanel]");
  await expect(panel.locator('[title="⌘클릭으로 편집기에서 열기"]')).toHaveCount(1);
  // 그냥 클릭은 열지 않음 (선택·커서 이동 같은 터미널 동작과 겹치지 않게)
  await window.mouse.click(file.x, file.y);
  await expect(window.getByRole("tab", { name: /greet\.ts/ })).toHaveCount(0);
  await window.keyboard.down("Meta");
  await window.mouse.click(file.x, file.y);
  await window.keyboard.up("Meta");
  await expect(window.getByRole("tab", { name: /greet\.ts/ })).toHaveAttribute("aria-selected", "true");
  await expect(window.locator(".monaco-editor .active-line-number").first()).toHaveText("1", { timeout: 15_000 });

  // 주소: 안내만 확인 (실제 브라우저를 열지 않음)
  const url = await pointOf("http://localhost:5173/");
  await window.mouse.move(url.x, url.y);
  await expect(panel.locator('[title="⌘클릭으로 브라우저에서 열기"]')).toHaveCount(1);
});

// 목업 09-08: 셸이 비정상 종료하면 탭에 danger 점 · 본문 끝 기록 줄 · danger 안내 바(마지막 출력 채팅에 첨부 · 다시 시작),
// 정상 종료(exit 0)는 담담한 안내만 (점·첨부 없음)
test("셸이 비정상 종료하면 탭 점·기록 줄·첨부할 수 있는 안내, 정상 종료는 담담히", async ({ window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const panel = window.locator("[data-component=TerminalPanel]");
  const terminal = panel.locator(".xterm").first();
  await expect(terminal).toBeVisible({ timeout: 10_000 });
  await terminal.click();
  await window.keyboard.type("echo boom-before-exit; exit 3\n");
  const bar = panel.locator("[data-component=TerminalExitBar]");
  await expect(bar).toContainText("비정상 종료 · exit 3", { timeout: 10_000 });
  await expect(bar).toHaveAttribute("data-failed", "true");
  await expect(window.locator("[data-component=TerminalExited]")).toHaveCount(1);
  await expect(panel.locator(".xterm-rows")).toContainText(/\[셸\s*종\s*료 · exit 3 · \d\d:\d\d:\d\d\]/);

  await bar.getByRole("button", { name: "채팅에 첨부" }).click();
  const card = window.locator("[data-component=Composer] [data-component=AttachmentCard]");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("터미널 출력");
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toBeFocused();

  await bar.getByRole("button", { name: "다시 시작" }).click();
  await expect(bar).toHaveCount(0);
  await expect(window.locator("[data-component=TerminalExited]")).toHaveCount(0);
  const fresh = panel.locator(".xterm").first();
  await fresh.click();
  await window.keyboard.type("exit\n");
  await expect(bar).toHaveText(/셸이 종료되었습니다\s*다시 시작/, { timeout: 10_000 });
  await expect(bar).not.toHaveAttribute("data-failed", "true");
  await expect(bar.getByRole("button", { name: "채팅에 첨부" })).toHaveCount(0);
  await expect(window.locator("[data-component=TerminalExited]")).toHaveCount(0);
});

// 목업 09-08: 출력에서 알려진 원인(포트 충돌 등)을 찾으면 안내에 한 줄로 — 무엇을 고칠지 출력을 다시 읽지 않아도
test("비정상 종료 안내에 알려진 원인 요약 (EADDRINUSE → 이미 사용 중인 포트)", async ({ window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const panel = window.locator("[data-component=TerminalPanel]");
  const terminal = panel.locator(".xterm").first();
  await expect(terminal).toBeVisible({ timeout: 10_000 });
  await terminal.click();
  // 셸을 이 명령으로 바꿔 끝나면 탭의 셸도 종료 (dev 서버가 포트 충돌로 죽은 것처럼)
  await window.keyboard.type(
    "exec sh -c 'echo \"Error: listen EADDRINUSE: address already in use :::3000\"; exit 1'\n",
  );
  const bar = panel.locator("[data-component=TerminalExitBar]");
  await expect(bar).toContainText("비정상 종료 · exit 1", { timeout: 10_000 });
  await expect(bar.locator("[data-component=TerminalExitCause]")).toHaveText("이미 사용 중인 포트: 3000");
});

// 목업 09-10: 키 입력이 어디로 가는지 — 터미널에 포커스가 있으면 지금 탭 --accent-subtle · 채운 커서,
// 입력창으로 옮기면 탭 --bg-selected-inactive · 속 빈 커서 (명령을 대화에 잘못 치지 않게)
test("터미널 포커스가 탭 배경과 커서로 보인다 (입력창으로 옮기면 비활성 모양)", async ({ window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const panel = window.locator("[data-component=TerminalPanel]");
  const terminal = panel.locator(".xterm").first();
  await expect(terminal).toBeVisible({ timeout: 10_000 });
  await terminal.click();
  const tab = window.getByRole("tab", { name: /zsh|bash|sh/ }).first();
  await expect(tab).toHaveAttribute("data-focused", "true");
  // 테스트 창은 키 창이 아닐 수 있어 비활성 창 규칙(액센트 → 회색)을 끔 — 실제 사용은 키 창
  await window.evaluate(() => document.documentElement.removeAttribute("data-window-focus"));
  const background = (): Promise<string> => tab.evaluate((el) => getComputedStyle(el).backgroundColor);
  const focusedBg = await background();

  await window.getByRole("textbox", { name: "메시지 입력" }).click();
  await expect(tab).not.toHaveAttribute("data-focused", "true");
  await expect.poll(background).not.toBe(focusedBg);
  // 비포커스 커서는 속 빈 블록 (xterm cursorInactiveStyle: outline)
  await expect(panel.locator(".xterm-cursor-outline")).toHaveCount(1);

  await terminal.click();
  await expect(tab).toHaveAttribute("data-focused", "true");
});

// 로그인 셸 초기화가 느린 환경 (nvm·oh-my-zsh 등): 1.5초 뒤에야 셸이 뜨는 가짜 SHELL
const slowShell = test.extend({
  app: async ({ userData }, use, testInfo) => {
    const dir = join(userData, "slow-shell");
    await mkdir(dir, { recursive: true });
    const script = join(dir, "slow.sh");
    await writeFile(script, '#!/bin/sh\nsleep 1.5\nexec /bin/sh "$@"\n');
    await chmod(script, 0o755);
    const app = await launchApp(userData, testInfo.outputPath("main.log"), { SHELL: script });
    await use(app);
    await app.close();
  },
});

// 목업 09-02: 첫 출력이 0.4초 넘게 없으면 가운데 "셸 시작 중…" — 빈 검은 화면이 멈춘 것처럼 보이지 않게, 첫 출력이 오면 사라짐
slowShell("셸 첫 출력이 늦으면 '셸 시작 중…'을 보이고, 출력이 오면 거둔다", async ({ window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const starting = window.locator("[data-component=TerminalPanel] [data-component=ShellStarting]");
  await expect(starting).toHaveText("셸 시작 중…", { timeout: 5_000 });
  await expect(starting).toHaveAttribute("role", "status");
  await expect(starting).toHaveCount(0, { timeout: 10_000 });
  // 셸이 뜬 뒤엔 그대로 쓸 수 있음
  const terminal = window.locator("[data-component=TerminalPanel] .xterm").first();
  await terminal.click();
  await window.keyboard.type("echo slow-ready\n");
  await expect(window.locator("[data-component=TerminalPanel] .xterm-rows").first()).toContainText("slow-ready", {
    timeout: 10_000,
  });
});

// 로그인 초기화(-l, -ilc)에서만 body를 실행하고 나머지(폴백 셸)는 /bin/sh로 넘기는 가짜 SHELL
const brokenLoginShell = (name: string, body: string) =>
  test.extend({
    app: async ({ userData }, use, testInfo) => {
      const dir = join(userData, name);
      await mkdir(dir, { recursive: true });
      const script = join(dir, "broken-login.sh");
      await writeFile(
        script,
        `#!/bin/sh\ncase " $* " in\n  *" -l "*|*" -ilc "*) ${body} ;;\nesac\nexec /bin/sh "$@"\n`,
      );
      await chmod(script, 0o755);
      const app = await launchApp(userData, testInfo.outputPath("main.log"), { SHELL: script });
      await use(app);
      await app.close();
    },
  });

const FALLBACK_PATH = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

const failingLogin = brokenLoginShell(
  "failing-login",
  'echo "$HOME/.zprofile:12: command not found: brew" >&2; exit 1',
);

// 목업 09-09 ②: 셸은 뜨지만 로그인 초기화가 실패 → 최소 PATH 셸로 다시 띄우고 탭 바 아래 warning 배너, 터미널은 그대로 쓸 수 있음
failingLogin(
  "로그인 초기화가 실패하면 기본 PATH 셸로 시작하고 경고 배너를 보인다, 다시 시작하면 다시 확인한다",
  async ({ app, window }, testInfo) => {
    await openProject(window);
    await window.getByRole("button", { name: "하단 패널" }).click();
    const banner = window.locator("[data-component=TerminalPanel] [data-component=LoginFallbackBanner]");
    await expect(banner).toContainText("로그인 초기화가 실패해(exit 1) 기본 PATH로 시작했습니다.", { timeout: 10_000 });
    await expect(banner).toContainText("~/.profile의 오류를 확인한 뒤 다시 시작하세요.");
    await expect(banner).toHaveAttribute("role", "status");
    // 셸이 끝난 것이 아님: 종료 안내·비정상 종료 점 없음
    await expect(window.locator("[data-component=TerminalExitBar]")).toHaveCount(0);
    await expect(window.locator("[data-component=TerminalExited]")).toHaveCount(0);
    // 막지 않음: 입력이 폴백 셸로 가고 PATH는 최소 PATH
    const terminal = window.locator("[data-component=TerminalPanel] .xterm").first();
    await terminal.click();
    await window.keyboard.type('echo "path=$PATH"\n');
    const screen = window.locator("[data-component=TerminalPanel] .xterm-rows").first();
    await expect(screen).toContainText(`path=${FALLBACK_PATH}`, { timeout: 10_000 });
    // Claude의 Bash와 다를 수 있다는 안내는 툴팁
    await fillScreen(app);
    await banner.getByText("로그인 초기화가 실패해").hover();
    // 읽기 프로그램용 숨김 글 + 떠 있는 툴팁 (숨김 글만으로 통과하지 않게 둘 다)
    await expect(window.getByText(/Claude의 Bash 결과와 다를 수 있습니다/)).toHaveCount(2);
    await window.screenshot({ path: testInfo.outputPath("login-fallback-exit.png") });
    // 다시 시작: 새 로그인 셸로 다시 확인 (rc가 그대로라 다시 폴백)
    await banner.getByRole("button", { name: "다시 시작" }).click();
    await expect(window.getByRole("tablist", { name: "터미널" }).getByRole("tab")).toHaveCount(1);
    await expect(banner).toContainText("기본 PATH로 시작했습니다.", { timeout: 10_000 });
  },
);

const hangingLogin = brokenLoginShell("hanging-login", "sleep 30; exit 0");

// 목업 09-09 ②: 초기화가 5초 안에 끝나지 않으면 멈춘 로그인 셸을 끄고 폴백 (그동안은 "셸 시작 중…")
hangingLogin(
  "로그인 초기화가 5초 안에 끝나지 않으면 기본 PATH 셸로 시작하고 경고 배너를 보인다",
  async ({ app, window }, testInfo) => {
    test.setTimeout(60_000);
    await openProject(window);
    await window.getByRole("button", { name: "하단 패널" }).click();
    const starting = window.locator("[data-component=TerminalPanel] [data-component=ShellStarting]");
    await expect(starting).toHaveText("셸 시작 중…", { timeout: 10_000 });
    const banner = window.locator("[data-component=TerminalPanel] [data-component=LoginFallbackBanner]");
    await expect(banner).toContainText("로그인 초기화가 5초 안에 끝나지 않아 기본 PATH로 시작했습니다.", {
      timeout: 15_000,
    });
    await expect(banner).toContainText("~/.profile에서 오래 걸리는 명령을 확인한 뒤 다시 시작하세요.");
    await expect(window.locator("[data-component=TerminalExitBar]")).toHaveCount(0);
    const terminal = window.locator("[data-component=TerminalPanel] .xterm").first();
    await terminal.click();
    await window.keyboard.type("echo hang-ready\n");
    await expect(window.locator("[data-component=TerminalPanel] .xterm-rows").first()).toContainText("hang-ready", {
      timeout: 10_000,
    });
    await fillScreen(app);
    await window.screenshot({ path: testInfo.outputPath("login-fallback-timeout.png") });
  },
);
