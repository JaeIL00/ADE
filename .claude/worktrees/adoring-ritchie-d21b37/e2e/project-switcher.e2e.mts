import { execFileSync } from "node:child_process";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test as base, expect, openProject } from "./fixtures/app.mts";

// 최근 목록: basic(가장 최근) · other · 사라진 폴더
const test = base.extend({
  userData: async ({ projectDir }, use) => {
    const other = join(dirname(projectDir), "other");
    await cp(projectDir, other, { recursive: true });
    const dir = await mkdtemp(join(tmpdir(), "ade-e2e-data-"));
    const now = Date.now();
    const recentProjects = [
      { root: projectDir, openedAt: now },
      { root: other, openedAt: now - 60_000 },
      { root: join(dirname(projectDir), "gone"), openedAt: now - 120_000 },
    ];
    await writeFile(join(dir, "config.json"), JSON.stringify({ recentProjects }));
    await use(dir);
    await rm(dir, { recursive: true, force: true });
  },
});

// 프로젝트 스위처 (UX 7): 타이틀 바 이름 → 최근 프로젝트로 전환, 진행 중이면 확인
test("타이틀 바 프로젝트 이름으로 최근 프로젝트 전환, 없는 폴더는 비활성", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("안녕");
  await input.press("Enter");
  await expect(window.locator("[data-component=Markdown]").last()).toHaveText("받은 메시지: 안녕", { timeout: 10_000 });
  const trigger = window.getByRole("button", { name: /^프로젝트: basic/ });
  await trigger.click();
  const switcher = window.locator("[data-component=ProjectSwitcher]");
  // 지금 프로젝트 경로도 최근 목록·시작 화면처럼 앞을 줄임 (끝쪽 폴더가 남게): 줄이는 방향 rtl
  await expect(switcher.locator("[dir=rtl]").first()).toHaveText(/\/basic$/);
  await expect(switcher.getByRole("button", { name: /gone/ })).toBeDisabled();
  await switcher.getByRole("textbox", { name: "프로젝트 검색" }).fill("oth");
  await expect(switcher.getByRole("button", { name: /gone/ })).toHaveCount(0);
  await switcher.getByRole("button", { name: /^other \// }).click();
  await expect(window.getByRole("button", { name: /^프로젝트: other/ })).toBeVisible({ timeout: 15_000 });
  // 탐색기 머리글은 기능 이름, 프로젝트 이름은 툴팁으로 (DS 4.2)
  await expect(window.locator("[data-component=ExplorerPanel] header [title]")).toHaveAttribute("title", "other");
  // 이전 프로젝트 대화는 남지 않음
  await expect(window.locator("[data-component=EmptyChat]")).toBeVisible();
});

test("응답 중에 전환하면 확인(기본은 새 창에서 열기), 취소하면 그대로, ⏎면 새 창으로 열고 이 창의 응답은 계속", async ({
  app,
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("긴 응답 보여줘");
  await input.press("Enter");
  await expect(window.getByRole("button", { name: "중단" })).toBeVisible({ timeout: 10_000 });

  await window.getByRole("button", { name: /^프로젝트: basic/ }).click();
  await window
    .locator("[data-component=ProjectSwitcher]")
    .getByRole("button", { name: /^other \// })
    .click();
  const dialog = window.getByRole("alertdialog", { name: "진행 중인 작업이 있습니다" });
  await expect(dialog).toContainText("Claude가 응답 중입니다");
  // 결과는 실제로 잃는 것만 (저장 안 한 파일이 없으면 "변경이 사라진다"고 쓰지 않음)
  await expect(dialog).toContainText("전환하면 응답이 중단됩니다.");
  await expect(dialog).not.toContainText("저장하지 않은 변경");
  // 잃는 것이 없는 "새 창에서 열기"가 기본(⏎), 파괴 동작 "중단하고 전환"은 왼쪽 (UX 리서치 7.3)
  await expect(dialog.getByRole("button", { name: "새 창에서 열기" })).toBeFocused();
  await expect(dialog.getByRole("button", { name: "중단하고 전환" })).toBeVisible();
  await dialog.getByRole("button", { name: "취소" }).click();
  await expect(dialog).toBeHidden();
  await expect(window.getByRole("button", { name: /^프로젝트: basic/ })).toBeVisible();

  // 다시 골라 ⏎ (기본 버튼): 새 창이 열리고 이 창은 그대로 응답 중
  await window.getByRole("button", { name: /^프로젝트: basic/ }).click();
  await window
    .locator("[data-component=ProjectSwitcher]")
    .getByRole("button", { name: /^other \// })
    .click();
  await expect(dialog.getByRole("button", { name: "새 창에서 열기" })).toBeFocused();
  const opened = app.waitForEvent("window");
  await window.keyboard.press("Enter");
  await opened;
  await expect(window.getByRole("button", { name: /^프로젝트: basic/ })).toBeVisible();
  await expect(window.getByRole("button", { name: "중단" })).toBeVisible();
});

test("최근 프로젝트 우클릭: 새 창에서 열기 · Finder에서 보기 · 경로 복사 · 목록에서 제거 (UX 리서치 7.3)", async ({
  app,
  window,
  projectDir,
}) => {
  // 네이티브 메뉴는 누를 수 없어 popup을 가로채 항목을 기록하고 "경로 복사"를 고름
  await app.evaluate(({ Menu }) => {
    const build = Menu.buildFromTemplate.bind(Menu);
    Menu.buildFromTemplate = (template) => {
      const menu = build(template);
      menu.popup = (options) => {
        (globalThis as { menuLabels?: unknown }).menuLabels = menu.items.map(
          (item) => `${item.label || "-"}${item.enabled ? "" : "(끔)"}`,
        );
        menu.items.find((item) => item.label === "경로 복사")?.click();
        options?.callback?.();
      };
      return menu;
    };
  });
  await openProject(window);
  await window.getByRole("button", { name: /^프로젝트: basic/ }).click();
  const switcher = window.locator("[data-component=ProjectSwitcher]");
  await switcher.getByRole("button", { name: /^other \// }).click({ button: "right" });
  await expect
    .poll(() => app.evaluate(() => (globalThis as { menuLabels?: unknown }).menuLabels))
    .toEqual(["새 창에서 열기", "-", "Finder에서 보기", "경로 복사", "-", "목록에서 제거"]);
  const other = join(dirname(projectDir), "other");
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(other);
  // 결과가 안 보이는 동작이라 탐색기 "경로 복사"처럼 토스트로 알림
  await expect(window.getByText("경로 복사함")).toBeVisible();
});

// 목업 01-02: 최근 행 hover에 × (폴더는 건드리지 않음) → 확인 없이 제거 + "목록에서 제거했습니다 · 되돌리기"는 원래 자리로
test("시작 화면 최근 행: hover ×로 제거, 토스트 되돌리기는 원래 순서 자리로", async ({ window }) => {
  const rows = window.locator("[data-component=RecentProjectRow]");
  await expect(rows).toHaveCount(3, { timeout: 10_000 });
  const other = rows.filter({ hasText: "other" });
  // 평소에는 숨김, hover 때 드러남
  const remove = other.getByRole("button", { name: "other 목록에서 제거" });
  await expect(remove).toHaveCSS("opacity", "0");
  await other.hover();
  await expect(remove).toHaveCSS("opacity", "1");
  await remove.click();
  await expect(rows).toHaveCount(2);
  const toast = window.locator("[data-component=Toast]").filter({ hasText: "목록에서 제거했습니다" });
  await expect(toast).toContainText("other");
  await toast.getByRole("button", { name: "되돌리기" }).click();
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText("other");
});

// 목업 01-02: 최근 행은 키보드로 — ↑↓로 열 수 있는 행 사이 이동(없는 폴더는 건너뜀), hover·포커스 때 시각 자리에 ⌘숫자, ⌘2로 두 번째를 바로 열기
test("시작 화면 최근 행: ↑↓로 이동하고 없는 폴더는 건너뜀, 시각 자리에 ⌘숫자, ⌘2로 바로 열기", async ({ window }) => {
  const rows = window.locator("[data-component=RecentProjectRow]");
  await expect(rows).toHaveCount(3, { timeout: 10_000 });
  await expect(window.getByRole("button", { name: /폴더 열기/ })).toBeEnabled({ timeout: 10_000 });
  const openButton = (index: number) => rows.nth(index).locator("button[data-recent-open]");

  // 평소엔 마지막 사용 시각, 포커스하면 그 자리에 키캡
  await expect(rows.nth(0).locator("[data-component=RecentShortcut]")).toBeHidden();
  await openButton(0).focus();
  await expect(rows.nth(0).locator("[data-component=RecentShortcut]")).toHaveText("⌘1");
  await expect(openButton(0)).toHaveAttribute("aria-keyshortcuts", "Meta+1");
  // ↓: 다음 행, 사라진 폴더(gone)는 건너뛰고 끝에서 멈춤, Home·↑로 처음
  await window.keyboard.press("ArrowDown");
  await expect(openButton(1)).toBeFocused();
  await expect(rows.nth(1).locator("[data-component=RecentShortcut]")).toHaveText("⌘2");
  // 키캡은 caption-2(11px) — 클래스 병합에서 빠져 행 글자 크기로 커지지 않게
  await expect(rows.nth(1).locator("kbd")).toHaveCSS("font-size", "11px");
  await window.keyboard.press("ArrowDown");
  await expect(openButton(1)).toBeFocused();
  await window.keyboard.press("Home");
  await expect(openButton(0)).toBeFocused();
  // 사라진 폴더에는 키캡 없음
  await expect(rows.nth(2).locator("[data-component=RecentShortcut]")).toHaveCount(0);

  // ⌘2: 두 번째 프로젝트(other)를 바로 엶
  await window.keyboard.press("Meta+2");
  await expect(window.getByRole("button", { name: /^프로젝트: other/ })).toBeVisible({ timeout: 10_000 });
});

// 목업 01-01: 시작 화면 어디에 폴더를 놓아도 열림 — 끄는 동안 창 전체 액센트 표시
test("시작 화면에 폴더를 끌어다 놓으면 액센트 표시, 놓으면 그 프로젝트가 열림", async ({ window, projectDir }) => {
  const welcome = window.locator("[data-component=WelcomeScreen]");
  await expect(welcome).toBeVisible({ timeout: 10_000 });
  await expect(window.getByText("또는 폴더를 이 창에 끌어다 놓기")).toBeVisible();
  // 연결되기 전에는 놓을 수 없으므로 열기 버튼이 켜질 때까지
  await expect(window.getByRole("button", { name: /폴더 열기/ })).toBeEnabled({ timeout: 10_000 });
  const drag = (type: "dragover" | "drop", root: string) =>
    welcome.evaluate(
      (element, args) => {
        const data = new DataTransfer();
        data.setData("text/uri-list", `file://${encodeURI(args.root)}`);
        element.dispatchEvent(new DragEvent(args.type, { dataTransfer: data, bubbles: true, cancelable: true }));
      },
      { type, root },
    );
  await drag("dragover", projectDir);
  await expect(welcome).toHaveAttribute("data-dropping", "true");
  // 끌어 오는 동안 창은 비활성(Finder가 앞)이어도 받는 곳 표시는 활성 액센트
  await window.evaluate(() => document.documentElement.setAttribute("data-window-focus", "blur"));
  const accent = await window.evaluate(() => {
    const element = document.createElement("div");
    element.style.background = "var(--accent-subtle-active)";
    document.body.append(element);
    const color = getComputedStyle(element).backgroundColor;
    element.remove();
    return color;
  });
  await expect(welcome).toHaveCSS("background-color", accent);
  await drag("drop", projectDir);
  await expect(window.locator("[data-component=ChatPanel]")).toBeVisible({ timeout: 10_000 });
});

// 목업 01-02: 최근 행에 지금 브랜치 (어느 작업을 하던 곳인지 열기 전에), 저장소가 아니면 그렇다고
test("시작 화면 최근 행: Git 저장소면 지금 브랜치, 아니면 'Git 저장소 아님'", async ({ window, projectDir }) => {
  const other = join(dirname(projectDir), "other");
  execFileSync("git", ["init", "-q", "-b", "feat/greet"], { cwd: other });
  await window.reload();
  const rows = window.locator("[data-component=RecentProjectRow]");
  await expect(rows).toHaveCount(3, { timeout: 10_000 });
  await expect(rows.filter({ hasText: "other" }).locator("[data-component=RecentBranch]")).toHaveText("feat/greet");
  await expect(rows.filter({ hasText: "basic" }).locator("[data-component=RecentBranch]")).toHaveText(
    "Git 저장소 아님",
  );
  // 사라진 폴더는 브랜치를 말하지 않음
  await expect(rows.filter({ hasText: "gone" }).locator("[data-component=RecentBranch]")).toHaveCount(0);
});

// ML (감사 캡처): 시작 화면을 띄워 둔 채 터미널에서 git init·브랜치 전환을 하고 돌아오면 — 다시 불러오지 않아도 창 포커스로 갱신
test("시작 화면 최근 행: 창으로 돌아오면 브랜치를 다시 읽음 (git init·브랜치 전환)", async ({ window, projectDir }) => {
  const rows = window.locator("[data-component=RecentProjectRow]");
  const basic = rows.filter({ hasText: "basic" }).locator("[data-component=RecentBranch]");
  await expect(basic).toHaveText("Git 저장소 아님", { timeout: 10_000 });

  execFileSync("git", ["init", "-q", "-b", "dev"], { cwd: projectDir });
  await window.evaluate(() => globalThis.dispatchEvent(new Event("focus")));
  await expect(basic).toHaveText("dev");

  execFileSync("git", ["checkout", "-q", "-b", "feat/next"], { cwd: projectDir });
  await window.evaluate(() => globalThis.dispatchEvent(new Event("focus")));
  await expect(basic).toHaveText("feat/next");
});
