import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { ElectronApplication, Locator, Page } from "@playwright/test";
import { closeApp, expect, fillScreen, launchApp, openProject, runMenuCommand, test } from "./fixtures/app.mts";

// 작업 공간(git worktree) 병렬 세션 (설계 PARALLEL-WORKTREE-UX 16장 e2e ①~⑦·⑪~⑬, 13.1 B안: 렌더러 하나)
// 작업 공간마다 화면 틀 <div data-workspace-scope="id">가 한 페이지 안에 있고, 들어간 것만 data-entered로 보임

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=e2e@t", "-c", "user.name=e2e", ...args], {
    cwd,
    encoding: "utf8",
  });

const makeRepo = (projectDir: string): void => {
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
};

// 저장소 폴더 작업 공간 id
const MAIN = "main";

// 들어가 있는 작업 공간의 화면 틀 (창에 하나)
const entered = (window: Page): Locator => window.locator("[data-workspace-scope][data-entered]");

// 작업 공간 하나의 화면 틀 (숨겨져 있어도 마운트된 채)
const scopeFrame = (window: Page, id: string): Locator => window.locator(`[data-workspace-scope="${id}"]`);

// Main이 기억하는 작업 공간 상태 (레일·전환기와 같은 값)
type Snapshot = {
  readonly activeId: string;
  readonly overview: boolean;
  readonly items: readonly {
    readonly id: string;
    readonly name: string;
    readonly path: string;
    readonly color: number;
    readonly isPrimary: boolean;
    readonly archived: boolean;
    readonly firstPrompt: string | null;
    readonly note: string | null;
  }[];
  readonly runtime: Record<
    string,
    {
      readonly status: {
        readonly running: boolean;
        readonly pendingApprovals: number;
        readonly firstPrompt: string | null;
      };
    }
  >;
};

// Main e2e 훅 (src/main/index.mts)
type Spike = {
  readonly hub: {
    readonly snapshotOf: (windowId: number) => Snapshot;
    readonly enterBy: (windowId: number, how: string) => unknown;
    readonly refresh: (windowId: number) => Promise<void>;
  };
  readonly windows: { readonly windows: () => readonly { readonly webContents: { readonly id: number } }[] };
};

const snapshotOf = (app: ElectronApplication): Promise<Snapshot> =>
  app.evaluate(() => {
    const spike = (globalThis as unknown as { __adeWorkspaces: Spike }).__adeWorkspaces;
    return spike.hub.snapshotOf(spike.windows.windows()[0]?.webContents.id ?? 0);
  });

// ⌃Tab 한 번 (직전 작업 공간)
const enterPrevious = (app: ElectronApplication): Promise<void> =>
  app.evaluate(() => {
    const spike = (globalThis as unknown as { __adeWorkspaces: Spike }).__adeWorkspaces;
    spike.hub.enterBy(spike.windows.windows()[0]?.webContents.id ?? 0, "previous");
  });

// 밖에서 만든 worktree를 목록에 반영 (E4)
const refresh = (app: ElectronApplication): Promise<void> =>
  app.evaluate(async () => {
    const spike = (globalThis as unknown as { __adeWorkspaces: Spike }).__adeWorkspaces;
    await spike.hub.refresh(spike.windows.windows()[0]?.webContents.id ?? 0);
  });

// 창 크기 (그리드 배치 확인용)
const setWindowSize = (app: ElectronApplication, width: number, height: number): Promise<void> =>
  app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setSize(size.width, size.height), {
    width,
    height,
  });

const itemOf = async (app: ElectronApplication, id: string): Promise<Snapshot["items"][number] | undefined> =>
  (await snapshotOf(app)).items.find((item) => item.id === id);

const pendingApprovalsOf = async (app: ElectronApplication): Promise<number> =>
  Object.values((await snapshotOf(app)).runtime).reduce((sum, runtime) => sum + runtime.status.pendingApprovals, 0);

const runningCountOf = async (app: ElectronApplication): Promise<number> =>
  Object.values((await snapshotOf(app)).runtime).filter((runtime) => runtime.status.running).length;

/**
 * 열린 새 작업 공간 시트에 프롬프트를 넣고 만들기 → 만들자마자 들어감
 * @param prompt - 빈 문자열이면 프롬프트 없이 (빈 대화)
 * @returns 새 작업 공간 id
 */
const submitSheet = async (app: ElectronApplication, window: Page, prompt: string): Promise<string> => {
  const before = new Set((await snapshotOf(app)).items.map((item) => item.id));
  const sheet = window.locator("[data-component=NewWorkspaceSheet]");
  await expect(sheet).toBeVisible();
  prompt !== "" && (await sheet.getByRole("textbox").first().fill(prompt));
  await window.getByRole("button", { name: /만들고 시작/ }).click();
  // 지금 작업 공간이 새 id로 바뀔 때까지
  await expect.poll(async () => before.has((await snapshotOf(app)).activeId), { timeout: 20_000 }).toBe(false);
  const id = (await snapshotOf(app)).activeId;
  await expect(entered(window)).toHaveAttribute("data-workspace-scope", id);
  await scopeFrame(window, id).locator("[data-component=AppShell]").waitFor({ timeout: 30_000 });
  return id;
};

// 새 작업 공간 시트로 만들기 (⌥⌘N)
const createWorkspace = async (app: ElectronApplication, window: Page, prompt: string): Promise<string> => {
  await runMenuCommand(app, "workspace.new");
  return submitSheet(app, window, prompt);
};

// 화면 안 브리지 (evaluate 안에서: 테스트의 window 매개변수가 전역을 가리므로 globalThis로)
type AdeBridge = { readonly invoke: (command: string, input: unknown) => Promise<unknown> };

// 들어가 있는 작업 공간의 입력창으로 보내기
const send = async (window: Page, text: string): Promise<void> => {
  const input = entered(window).getByRole("textbox", { name: "메시지 입력" });
  await input.fill(text);
  await input.press("Enter");
};

// 그리드 칸 하나
// ⌃Tab을 누른 채 전환기 열기 (타이틀 바에 작업 공간 선택란이 없어 전환기는 ⌃Tab으로만)
const holdSwitcher = async (window: Page): Promise<Locator> => {
  await window.keyboard.down("Control");
  await window.keyboard.press("Tab");
  const switcher = window.locator("[data-component=WorkspaceSwitcher]");
  await expect(switcher).toBeVisible();
  return switcher;
};

// 고른 행을 지금 작업 공간으로 되돌린 뒤 ⌃를 뗌 (다른 작업 공간에 들어가지 않게)
const releaseSwitcher = async (window: Page): Promise<void> => {
  await window.keyboard.press("Shift+Tab");
  await window.keyboard.up("Control");
};

const gridCell = (window: Page, id: string): Locator =>
  entered(window).locator(`[data-component=WorkspaceGridCell][data-workspace="${id}"]`);

test("⑦ 작업 공간이 하나면 지금 화면과 같음 (레일·맥락 선·상태 바 요약 없음)", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  await openProject(window);
  const frame = entered(window);
  await expect(frame).toHaveAttribute("data-workspace-scope", MAIN);
  await expect(frame.locator("[data-component=AppShell]")).toBeVisible();
  await expect(window.locator("[data-component=WorkspaceRail]")).toHaveCount(0);
  await expect(frame.locator("[data-component=ContextLine]")).toHaveCount(0);
  await expect(frame.locator("[data-component=WorkspaceStatusItem]")).toHaveCount(0);
  // 범위 머리는 없어도 탐색기 브랜치 캡슐은 보임 (브랜치 전환은 탐색기에서만)
  await expect(frame.locator("[data-component=ScopeHead]")).toHaveCount(0);
  await expect(frame.locator("[data-component=ExplorerPanel] [data-component=BranchCapsule]")).toBeVisible();
  await expect(frame.locator("[data-component=TitleBar] [data-component=BranchCapsule]")).toHaveCount(0);
});

test("① 시트로 만들기 → 바로 들어가 첫 프롬프트 전송 · 레일 등장 · ⑪ 층 2가 그 작업 공간 것", async ({
  app,
  window,
  projectDir,
}) => {
  test.setTimeout(90_000);
  makeRepo(projectDir);
  await openProject(window);
  const id = await createWorkspace(app, window, "Fix login token expiry");
  const frame = scopeFrame(window, id);
  // 첫 프롬프트가 그 작업 공간의 Claude에게
  await expect(frame.getByText("받은 메시지: Fix login token expiry").first()).toBeVisible({ timeout: 20_000 });
  // 범위 신호: 레일 활성 · 맥락 색 선 · 캡슐 · 범위 머리 · 입력 받는 쪽 칩
  await expect(window.locator("[data-component=WorkspaceRail] [role=tab][aria-selected=true]")).toHaveAttribute(
    "data-workspace",
    id,
  );
  await expect(frame.locator("[data-component=ContextLine]")).toBeVisible();
  // 타이틀 바에는 작업 공간 선택란 없음 (작업 공간 사이는 레일·⌃Tab), 브랜치는 탐색기 범위 머리의 캡슐
  await expect(frame.locator("[data-component=WorkspaceCapsule]")).toHaveCount(0);
  await expect(frame.locator("[data-component=ExplorerPanel] [data-component=BranchCapsule]")).toContainText(
    "claude/fix-login-token-expiry",
  );
  await expect(frame.locator("[data-component=ComposerTargetChip]")).toContainText("fix-login-token-expiry");
  // 저장소 폴더 작업 공간 이름은 지금 브랜치 (메인 체크아웃 개념 없음)
  const snapshot = await snapshotOf(app);
  expect(snapshot.items.map((item) => item.name)).toEqual(["main", "fix-login-token-expiry"]);
  expect(git(projectDir, "branch", "--list", "claude/fix-login-token-expiry").trim()).toContain(
    "claude/fix-login-token-expiry",
  );
  await frame.getByRole("button", { name: "새 대화" }).waitFor();
  await expect(frame.locator("[data-component=ScopeHead]").first()).toContainText("fix-login-token-expiry");
});

test("⑪ 겹쳐 그리지 않음: 들어간 화면 틀 하나만 보이고 탐색기·검색·Git·터미널이 그 작업 공간 폴더 · ⑫ ⌃Tab 두 번 → 같은 탭·초안", async ({
  app,
  window,
  projectDir,
}) => {
  test.setTimeout(150_000);
  makeRepo(projectDir);
  // 저장소 폴더에만 있는 파일 (커밋하지 않아 worktree에는 없음)
  await writeFile(join(projectDir, "main-only.md"), "shared-marker in main\n");
  await openProject(window);
  await expect(
    entered(window)
      .getByRole("tree", { name: "파일" })
      .getByRole("treeitem", { name: /main-only\.md/ }),
  ).toBeVisible({ timeout: 10_000 });
  const id = await createWorkspace(app, window, "no overlay");
  const path = (await itemOf(app, id))?.path ?? "";
  expect(path).not.toBe("");
  // worktree에만 있는 파일
  await writeFile(join(path, "wt-only.md"), "shared-marker in worktree\n");

  // 창에 렌더러 하나 · 들어간 틀 하나 · 저장소 폴더 틀은 숨김
  expect(app.windows()).toHaveLength(1);
  await expect(window.locator("[data-workspace-scope][data-entered]")).toHaveCount(1);
  await expect(entered(window)).toHaveAttribute("data-workspace-scope", id);
  await expect(scopeFrame(window, MAIN)).toBeHidden();
  const frame = scopeFrame(window, id);

  // 탐색기: worktree 파일만
  const tree = frame.getByRole("tree", { name: "파일" });
  await expect(tree.getByRole("treeitem", { name: /README\.md/ })).toBeVisible({ timeout: 10_000 });
  await expect(tree.getByRole("treeitem", { name: /wt-only\.md/ })).toBeVisible({ timeout: 10_000 });
  await expect(tree.getByRole("treeitem", { name: /main-only\.md/ })).toHaveCount(0);
  // 탭 하나 열어 둠 (⌃Tab 왕복 뒤 그대로인지)
  await tree.getByRole("treeitem", { name: /README\.md/ }).click();
  await expect(frame.getByRole("tab", { name: /README\.md/ })).toBeVisible({ timeout: 10_000 });

  // 검색: worktree 파일에서만 찾음
  await frame.getByRole("button", { name: "코드 검색" }).click();
  await frame.getByLabel("검색어").fill("shared-marker");
  const results = frame.getByRole("tree", { name: "검색 결과" });
  await expect(results.getByRole("treeitem", { name: /wt-only\.md/ })).toBeVisible({ timeout: 10_000 });
  await expect(results.getByRole("treeitem", { name: /main-only\.md/ })).toHaveCount(0);

  // Git: worktree의 변경만
  await frame.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
  const gitPanel = frame.locator("[data-component=GitPanel]");
  await expect(gitPanel).toContainText("wt-only.md", { timeout: 10_000 });
  await expect(gitPanel).not.toContainText("main-only.md");

  // 터미널: 작업 폴더가 worktree
  await frame.getByRole("button", { name: "하단 패널" }).click();
  const terminal = frame.locator("[data-component=TerminalPanel] .xterm").first();
  await expect(terminal).toBeVisible({ timeout: 10_000 });
  await terminal.click();
  await window.keyboard.type("pwd\n");
  await expect(frame.locator("[data-component=TerminalPanel] .xterm-rows").first()).toContainText(basename(path), {
    timeout: 10_000,
  });

  // 보내지 않은 초안
  const input = frame.getByRole("textbox", { name: "메시지 입력" });
  await input.fill("보내지 않은 초안");

  // ⌃Tab → 저장소 폴더 작업 공간 (worktree 틀은 숨김)
  await enterPrevious(app);
  await expect.poll(async () => (await snapshotOf(app)).activeId).toBe(MAIN);
  await expect(entered(window)).toHaveAttribute("data-workspace-scope", MAIN);
  await expect(frame).toBeHidden();
  await expect(window.locator("[data-workspace-scope][data-entered]")).toHaveCount(1);
  await expect(
    entered(window)
      .getByRole("tree", { name: "파일" })
      .getByRole("treeitem", { name: /main-only\.md/ }),
  ).toBeVisible();

  // ⌃Tab 한 번 더 → 원래 작업 공간 · 원래 탭 · 패널 · 초안 그대로
  await enterPrevious(app);
  await expect.poll(async () => (await snapshotOf(app)).activeId).toBe(id);
  await expect(entered(window)).toHaveAttribute("data-workspace-scope", id);
  await expect(frame.getByRole("tab", { name: /README\.md/ })).toBeVisible();
  await expect(gitPanel).toBeVisible();
  await expect(terminal).toBeVisible();
  await expect(input).toHaveValue("보내지 않은 초안");
});

test("② 두 작업 공간이 동시에 응답 · ⑫ ⌃Tab(직전)으로 오가도 둘 다 계속", async ({ app, window, projectDir }) => {
  test.setTimeout(90_000);
  makeRepo(projectDir);
  await openProject(window);
  await send(window, "긴 응답");
  const id = await createWorkspace(app, window, "readme english");
  await expect(scopeFrame(window, id).getByText("받은 메시지: readme english").first()).toBeVisible({
    timeout: 20_000,
  });
  await send(window, "긴 응답");
  await expect.poll(() => runningCountOf(app), { timeout: 15_000 }).toBe(2);
  // 레일은 층 1: 창에 하나, 작업 공간 틀 밖 (들어가도 같은 요소)
  const rail = window.locator("[data-component=WorkspaceRail]");
  await expect(rail).toHaveCount(1);
  await expect(window.locator("[data-workspace-scope] [data-component=WorkspaceRail]")).toHaveCount(0);
  await rail.evaluate((element) => element.setAttribute("data-probe", ""));
  // 직전 작업 공간 (저장소 폴더) ↔ 지금
  await enterPrevious(app);
  await expect.poll(async () => (await snapshotOf(app)).activeId).toBe(MAIN);
  await expect(rail).toHaveAttribute("data-probe", "");
  // 들어간 틀의 레일 자리에 붙음
  const slot = await entered(window).locator("[data-rail-slot]").boundingBox();
  const box = await rail.boundingBox();
  expect(box && slot && [box.x, box.y, box.height]).toEqual(slot && [slot.x, slot.y, slot.height]);
  // 들어가도 레일은 다시 밀려 나오지 않음 (숨김이 풀리면 CSS 애니메이션이 재시작되던 문제)
  // getAnimations()는 끝난 애니메이션을 세지 않아 시점에 따라 놓침: 계산된 값으로 확인
  expect(await rail.evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
  // 보이지 않아도 둘 다 응답 중 (아무것도 멈추지 않음)
  expect(await runningCountOf(app)).toBe(2);
  await expect(entered(window).locator("[data-component=WorkspaceStatusItem]")).toContainText("응답 중 2");
});

test("③ 뒤에서 승인 요청 → 상태 바·캡슐 숫자 → ⌥⌘A로 들어가 허용", async ({ app, window, projectDir }) => {
  test.setTimeout(90_000);
  makeRepo(projectDir);
  await openProject(window);
  const id = await createWorkspace(app, window, "token refresh");
  const frame = scopeFrame(window, id);
  await expect(frame.getByText("받은 메시지: token refresh").first()).toBeVisible({ timeout: 20_000 });
  await send(window, "위험 명령 승인");
  await expect(frame.locator("[data-component=ApprovalCard]").first()).toBeVisible({ timeout: 15_000 });
  // 저장소 폴더 작업 공간으로 돌아오면 다른 작업 공간의 주의가 보임
  await runMenuCommand(app, "workspace.goto1");
  await expect.poll(async () => (await snapshotOf(app)).activeId).toBe(MAIN);
  const main = entered(window);
  await expect(main.locator("[data-component=WorkspaceStatusItem]")).toContainText("승인 1");
  await expect(window.locator("[data-component=WorkspaceRail] [data-state=approval]")).toBeVisible();
  // ⌥⌘A: 승인 대기 작업 공간으로
  await runMenuCommand(app, "workspace.nextAttention");
  await expect.poll(async () => (await snapshotOf(app)).activeId).toBe(id);
  await frame.locator("[data-component=ApprovalCard]").first().getByRole("button", { name: /허용/ }).first().click();
  await expect.poll(() => pendingApprovalsOf(app)).toBe(0);
});

test("④ 보관 → 그리드의 보관됨 → 다시 열고 들어가기 · ⑤ 삭제는 확인", async ({ app, window, projectDir }) => {
  test.setTimeout(90_000);
  makeRepo(projectDir);
  await openProject(window);
  const id = await createWorkspace(app, window, "archive me");
  await expect(scopeFrame(window, id).getByText("받은 메시지: archive me").first()).toBeVisible({ timeout: 20_000 });
  // 잃는 것이 없으면 묻지 않고 보관 → 직전 작업 공간으로
  await window.evaluate(
    (target) =>
      (globalThis as unknown as { ade: AdeBridge }).ade.invoke("workspaces.archive", { id: target, force: false }),
    id,
  );
  await expect.poll(async () => (await snapshotOf(app)).activeId).toBe(MAIN);
  await expect.poll(async () => (await itemOf(app, id))?.archived).toBe(true);
  await expect(window.locator("[data-component=WorkspaceRail]")).toHaveCount(0);
  // 보관하면 그 화면 틀도 내림
  await expect(scopeFrame(window, id)).toHaveCount(0);
  // 그리드 머리의 보관됨에서 다시 열기
  await runMenuCommand(app, "view.workspaces");
  const grid = entered(window).locator("[data-component=WorkspacesGrid]");
  await expect(grid).toBeVisible();
  await grid.locator("[data-component=GridArchived]").click();
  await window.getByRole("button", { name: "다시 열고 들어가기" }).click();
  await expect.poll(async () => (await snapshotOf(app)).activeId, { timeout: 15_000 }).toBe(id);
  await scopeFrame(window, id).locator("[data-component=AppShell]").waitFor({ timeout: 20_000 });
  await expect(entered(window)).toHaveAttribute("data-workspace-scope", id);
  // 삭제는 항상 확인 (잃는 것을 말함) — 팔레트 "작업 공간: 삭제"
  await window.evaluate(() =>
    (globalThis as unknown as { ade: AdeBridge }).ade.invoke("menu.run", { command: "workspace.remove" }),
  );
  const dialog = window.getByRole("alertdialog");
  await expect(dialog).toContainText("archive-me 작업 공간을 삭제할까요?");
  await expect(dialog).toContainText("대화 기록은 보관됨 목록에 남습니다.");
  await dialog.getByRole("button", { name: "삭제" }).click();
  await expect.poll(async () => (await snapshotOf(app)).activeId, { timeout: 15_000 }).toBe(MAIN);
  // 폴더·브랜치를 지우고, 대화 기록은 보관됨 목록에 (삭제함 표시)
  await expect
    .poll(() => git(projectDir, "branch", "--list", "claude/archive-me").trim(), { timeout: 15_000 })
    .toBe("");
  await expect.poll(async () => (await itemOf(app, id))?.archived).toBe(true);
});

test("⑥ 다시 열면 레일과 마지막 작업 공간을 복원", async ({ app, window, projectDir, userData }, testInfo) => {
  test.setTimeout(120_000);
  makeRepo(projectDir);
  await openProject(window);
  const id = await createWorkspace(app, window, "restore me");
  await expect(scopeFrame(window, id).getByText("받은 메시지: restore me").first()).toBeVisible({ timeout: 20_000 });
  // 마지막 작업 공간 기록이 저장될 때까지
  await expect
    .poll(async () =>
      Object.values(
        (
          JSON.parse(await readFile(join(userData, "workspaces.json"), "utf8").catch(() => "{}")) as {
            lastActive?: Record<string, string>;
          }
        ).lastActive ?? {},
      ),
    )
    .toContain(id);
  await closeApp(app, testInfo);
  const again = await launchApp(userData, testInfo.outputPath("main-2.log"));
  try {
    const first = await again.firstWindow();
    // 복원하면 화면 틀이 둘이 되므로 fixture의 openProject(AppShell 하나 기대) 대신 직접
    await first.locator("[data-component=RecentProjectRow] button").first().click();
    await expect.poll(async () => (await snapshotOf(again)).activeId, { timeout: 20_000 }).toBe(id);
    await scopeFrame(first, id).locator("[data-component=AppShell]").waitFor({ timeout: 30_000 });
    await expect(entered(first)).toHaveAttribute("data-workspace-scope", id);
    expect((await snapshotOf(again)).items.map((item) => item.name)).toEqual(["main", "restore-me"]);
    await expect(first.locator("[data-component=WorkspaceRail]")).toBeVisible();
  } finally {
    await closeApp(again, testInfo);
  }
});

test("⑬ ⌘P에 다른 작업 공간에만 있는 파일 → '다른 곳에 있음' + [들어가서 열기]", async ({
  app,
  window,
  projectDir,
}) => {
  test.setTimeout(90_000);
  makeRepo(projectDir);
  await openProject(window);
  const id = await createWorkspace(app, window, "elsewhere file");
  await expect(scopeFrame(window, id).getByText("받은 메시지: elsewhere file").first()).toBeVisible({
    timeout: 20_000,
  });
  // 그 작업 공간에만 커밋된 파일
  const path = (await itemOf(app, id))?.path ?? "";
  expect(path).not.toBe("");
  await writeFile(join(path, "only-here.ts"), "export const here = 1;\n");
  git(path, "add", ".");
  git(path, "commit", "-qm", "only here");
  await runMenuCommand(app, "workspace.goto1");
  await expect.poll(async () => (await snapshotOf(app)).activeId).toBe(MAIN);
  await runMenuCommand(app, "file.quickOpen");
  await window.getByRole("combobox").fill("@only-here");
  const elsewhere = window.locator("[data-component=ElsewhereFiles]");
  await expect(elsewhere).toContainText("only-here.ts", { timeout: 10_000 });
  await elsewhere.getByRole("button", { name: "들어가서 열기" }).click();
  await expect.poll(async () => (await snapshotOf(app)).activeId).toBe(id);
  await expect(scopeFrame(window, id).getByRole("tab", { name: /only-here\.ts/ })).toBeVisible({ timeout: 10_000 });
});

test("작업 공간이 하나일 때도 타이틀 바 [작업 공간] 버튼으로 시작 → 만들면 레일 등장", async ({
  app,
  window,
  projectDir,
}, testInfo) => {
  test.setTimeout(90_000);
  makeRepo(projectDir);
  await fillScreen(app);
  await openProject(window);
  const button = entered(window).locator("[data-component=NewWorkspaceButton]");
  await expect(button).toBeVisible();
  await window.screenshot({ path: testInfo.outputPath("01-single.png") });
  await button.click();
  const sheet = window.locator("[data-component=NewWorkspaceSheet]");
  await expect(sheet).toBeVisible();
  await sheet.getByRole("textbox").first().fill("Fix login token expiry");
  await window.screenshot({ path: testInfo.outputPath("02-sheet.png") });
  const id = await submitSheet(app, window, "Fix login token expiry");
  const frame = scopeFrame(window, id);
  await expect(frame.getByText("받은 메시지: Fix login token expiry").first()).toBeVisible({ timeout: 20_000 });
  await expect(window.locator("[data-component=WorkspaceRail]")).toBeVisible();
  await window.screenshot({ path: testInfo.outputPath("03-entered.png") });
});

test("모든 작업 공간 그리드: 칸 2개가 영역을 꽉 채우고 두 칸 모두 실시간 대화", async ({
  app,
  window,
  projectDir,
}, testInfo) => {
  test.setTimeout(120_000);
  makeRepo(projectDir);
  // 2칸이 가로로 나란히 들어가는 크기 (칸 최소 420×320)
  await setWindowSize(app, 1280, 800);
  await openProject(window);
  await send(window, "긴 응답");
  const id = await createWorkspace(app, window, "grid stream");
  await expect(scopeFrame(window, id).getByText("받은 메시지: grid stream").first()).toBeVisible({ timeout: 20_000 });
  await send(window, "긴 응답");
  await expect.poll(() => runningCountOf(app), { timeout: 15_000 }).toBe(2);

  // ⌃⌘W (메뉴 명령)
  await runMenuCommand(app, "view.workspaces");
  await expect.poll(async () => (await snapshotOf(app)).overview).toBe(true);
  const grid = entered(window).locator("[data-component=WorkspacesGrid]");
  await expect(grid).toBeVisible();
  const area = grid.locator("[data-component=WorkspacesGridArea]");
  await expect(area).toHaveAttribute("data-cols", "2");
  expect(await area.getAttribute("data-scroll")).toBeNull();
  const cells = area.locator("[data-component=WorkspaceGridCell]");
  await expect(cells).toHaveCount(2);
  // 칸이 영역을 꽉 채움: 두 칸 너비 + 간격 = 영역 너비, 칸 높이 = 영역 높이
  const box = await area.boundingBox();
  const boxes = await cells.evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    }),
  );
  expect(box).not.toBeNull();
  const total = boxes.reduce((sum, cell) => sum + cell.width, 0) + 12;
  expect(Math.abs(total - (box?.width ?? 0))).toBeLessThan(3);
  boxes.forEach((cell) => expect(Math.abs(cell.height - (box?.height ?? 0))).toBeLessThan(3));

  // 두 칸 모두 응답 중 · 실시간 대화가 그 칸에 (입력창 없음)
  await Promise.all(
    [MAIN, id].map(async (workspace) => {
      const cell = gridCell(window, workspace);
      await expect(cell).toHaveAttribute("data-state", "running");
      const chat = cell.locator("[data-component=ChatCell]");
      await expect(chat).toContainText("긴 응답을 스트리밍합니다", { timeout: 15_000 });
      await expect(chat).toContainText("문단 40.", { timeout: 15_000 });
      await expect(cell.getByRole("textbox", { name: "메시지 입력" })).toHaveCount(0);
    }),
  );
  expect(await runningCountOf(app)).toBe(2);
  await window.screenshot({ path: testInfo.outputPath("grid-2.png") });

  // 칸 머리를 누르면 그 작업 공간에 들어가고 그리드는 닫힘
  await gridCell(window, id).locator("[data-component=WorkspaceCellHead]").click();
  await expect.poll(async () => (await snapshotOf(app)).activeId).toBe(id);
  await expect.poll(async () => (await snapshotOf(app)).overview).toBe(false);
  await expect(entered(window).locator("[data-component=WorkspacesGrid]")).toHaveCount(0);
});

test("그리드 칸에서 뒤 작업 공간의 승인을 바로 허용 → 들어가지 않고 응답이 이어짐", async ({
  app,
  window,
  projectDir,
}) => {
  test.setTimeout(120_000);
  makeRepo(projectDir);
  await openProject(window);
  const id = await createWorkspace(app, window, "approve in grid");
  const frame = scopeFrame(window, id);
  await expect(frame.getByText("받은 메시지: approve in grid").first()).toBeVisible({ timeout: 20_000 });
  await send(window, "위험 명령 승인");
  await expect(frame.locator("[data-component=ApprovalCard]").first()).toBeVisible({ timeout: 15_000 });
  // 저장소 폴더 작업 공간으로 나와서 그리드 열기 (승인 대기는 뒤 작업 공간)
  await runMenuCommand(app, "workspace.goto1");
  await expect.poll(async () => (await snapshotOf(app)).activeId).toBe(MAIN);
  await expect.poll(() => pendingApprovalsOf(app)).toBe(1);
  await runMenuCommand(app, "view.workspaces");
  const cell = gridCell(window, id);
  await expect(cell).toHaveAttribute("data-state", "approval");
  const dock = cell.locator("[data-component=ApprovalDock]");
  await expect(dock).toBeVisible({ timeout: 10_000 });
  await dock.getByRole("button", { name: /이번만 허용/ }).click();
  // 승인 대기가 풀리고 응답이 끝까지 (들어가지 않음)
  await expect.poll(() => pendingApprovalsOf(app), { timeout: 10_000 }).toBe(0);
  await expect.poll(async () => (await snapshotOf(app)).runtime[id]?.status.running, { timeout: 10_000 }).toBe(false);
  await expect(dock).toHaveCount(0);
  expect((await snapshotOf(app)).activeId).toBe(MAIN);
  await expect(entered(window).locator("[data-component=WorkspacesGrid]")).toBeVisible();
});

test("그리드: 칸이 최소 크기(420×320)로 다 들어가지 않으면 세로 스크롤 (칸 높이 ≥ 320)", async ({
  app,
  window,
  projectDir,
  userData,
}) => {
  test.setTimeout(120_000);
  makeRepo(projectDir);
  // 앱 밖에서 만든 worktree 3개 (E4) → 작업 공간 4개
  ["a", "b", "c"].forEach((name) =>
    git(projectDir, "worktree", "add", "-q", "-b", `claude/${name}`, join(userData, "external", name)),
  );
  // 창 최소 크기: 2열 × 2줄이 세로로 들어가지 않음
  await setWindowSize(app, 1024, 640);
  await openProject(window);
  await expect
    .poll(
      async () => {
        await refresh(app);
        return (await snapshotOf(app)).items.filter((item) => !item.archived).length;
      },
      { timeout: 20_000 },
    )
    .toBe(4);
  await runMenuCommand(app, "view.workspaces");
  const area = entered(window).locator("[data-component=WorkspacesGridArea]");
  await expect(area).toBeVisible();
  await expect(area).toHaveAttribute("data-scroll", "");
  const cells = area.locator("[data-component=WorkspaceGridCell]");
  await expect(cells).toHaveCount(4);
  const heights = await cells.evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().height),
  );
  heights.forEach((height) => expect(height).toBeGreaterThanOrEqual(320));
  // 실제로 넘쳐서 스크롤됨
  expect(await area.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
});

test("첫 요청: 프롬프트 없이 만든 작업 공간은 '아직 요청 없음' → 첫 메시지를 보내면 레일 카드·전환기·캡슐에 · 저장소 폴더 작업 공간도", async ({
  app,
  window,
  projectDir,
}) => {
  test.setTimeout(120_000);
  makeRepo(projectDir);
  await openProject(window);
  // 저장소 폴더 작업 공간의 첫 메시지 (작업 공간이 하나일 때 보냄)
  await send(window, "메인 첫 요청");
  await expect(entered(window).getByText("받은 메시지: 메인 첫 요청").first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await itemOf(app, MAIN))?.firstPrompt, { timeout: 15_000 }).toBe("메인 첫 요청");

  // 프롬프트 없이 만들기 → 빈 대화
  const id = await createWorkspace(app, window, "");
  expect((await itemOf(app, id))?.firstPrompt ?? null).toBeNull();
  const frame = scopeFrame(window, id);
  const tab = window.locator(`[data-component=WorkspaceRail] [role=tab][data-workspace="${id}"]`);
  const card = window.locator("[data-component=WorkspaceHoverCard]");
  await tab.hover();
  await expect(card.locator("[data-component=WorkspaceFirstPrompt]")).toContainText("아직 요청 없음");
  await window.mouse.move(700, 450);
  await expect(card).toHaveCount(0);

  // 첫 메시지 → 첫 요청으로 기록 (Agent Host 상태 → Main이 저장)
  await send(window, "워크트리 첫 요청");
  await expect(frame.getByText("받은 메시지: 워크트리 첫 요청").first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await itemOf(app, id))?.firstPrompt, { timeout: 15_000 }).toBe("워크트리 첫 요청");
  // 두 번째 메시지는 첫 요청을 바꾸지 않음
  await send(window, "두 번째 메시지");
  await expect(frame.getByText("받은 메시지: 두 번째 메시지").first()).toBeVisible({ timeout: 20_000 });
  expect((await itemOf(app, id))?.firstPrompt).toBe("워크트리 첫 요청");

  // 레일 hover 카드
  await tab.hover();
  await expect(card.locator("[data-component=WorkspaceFirstPrompt]")).toContainText("워크트리 첫 요청");
  await window.mouse.move(700, 450);
  await expect(card).toHaveCount(0);
  await window.locator(`[data-component=WorkspaceRail] [role=tab][data-workspace="${MAIN}"]`).hover();
  await expect(card.locator("[data-component=WorkspaceFirstPrompt]")).toContainText("메인 첫 요청");
  await window.mouse.move(700, 450);
  await expect(card).toHaveCount(0);

  // 전환기(⌃Tab 누른 채) 2줄째: 두 작업 공간 모두
  const switcher = await holdSwitcher(window);
  const prompts = switcher.locator("[data-component=SwitcherFirstPrompt]");
  await expect(prompts).toHaveCount(2);
  await expect(prompts).toContainText(["워크트리 첫 요청", "메인 첫 요청"]);
  await releaseSwitcher(window);
  await expect(switcher).toHaveCount(0);

  // 그리드 칸 머리
  await runMenuCommand(app, "view.workspaces");
  await expect(gridCell(window, id).locator("[data-component=WorkspaceCellHead]")).toContainText("워크트리 첫 요청");
  await expect(gridCell(window, MAIN).locator("[data-component=WorkspaceCellHead]")).toContainText("메인 첫 요청");
});

test("'메인 체크아웃' 문구 없음: 저장소 폴더 작업 공간도 브랜치 이름·정체성 색 (레일 카드·전환기·그리드)", async ({
  app,
  window,
  projectDir,
}) => {
  test.setTimeout(90_000);
  makeRepo(projectDir);
  await openProject(window);
  const id = await createWorkspace(app, window, "no main checkout");
  const frame = scopeFrame(window, id);
  await expect(frame.getByText("받은 메시지: no main checkout").first()).toBeVisible({ timeout: 20_000 });
  const main = await itemOf(app, MAIN);
  // 저장소 폴더 작업 공간: 이름 = 지금 브랜치, 정체성 색 1번부터
  expect(main?.name).toBe("main");
  expect(main?.color).toBe(1);
  expect((await itemOf(app, id))?.color).not.toBe(1);
  const noMainCheckout = (): Promise<void> => expect(window.getByText("메인 체크아웃")).toHaveCount(0);
  await noMainCheckout();

  // 레일 hover 카드 (저장소 폴더 작업 공간)
  const card = window.locator("[data-component=WorkspaceHoverCard]");
  await window.locator(`[data-component=WorkspaceRail] [role=tab][data-workspace="${MAIN}"]`).hover();
  await expect(card.locator("[data-component=WorkspaceSummary]")).toContainText("main");
  await noMainCheckout();
  await window.mouse.move(700, 450);
  await expect(card).toHaveCount(0);

  // 전환기 (⌃Tab 누른 채)
  const switcher = await holdSwitcher(window);
  await expect(switcher.getByRole("option")).toHaveCount(2);
  await expect(switcher).toContainText("main");
  await noMainCheckout();
  await releaseSwitcher(window);
  await expect(switcher).toHaveCount(0);

  // 그리드
  await runMenuCommand(app, "view.workspaces");
  await expect(entered(window).locator("[data-component=WorkspacesGrid]")).toBeVisible();
  await expect(gridCell(window, MAIN).locator("[data-component=WorkspaceCellHead]")).toContainText("main");
  await noMainCheckout();
});

test("작업 공간 안에서 브랜치를 바꾸면 작업 공간 이름(레일·범위 머리)도 그 브랜치로", async ({
  app,
  window,
  projectDir,
}) => {
  test.setTimeout(90_000);
  makeRepo(projectDir);
  git(projectDir, "branch", "feat/renamed-work");
  await openProject(window);
  const id = await createWorkspace(app, window, "");
  const frame = scopeFrame(window, id);
  const capsule = frame.locator("[data-component=ExplorerPanel] [data-component=BranchCapsule]");
  await expect(capsule).toContainText("claude/", { timeout: 10_000 });
  await capsule.click();
  await window
    .getByRole("listbox", { name: "브랜치 목록" })
    .getByRole("option", { name: /feat\/renamed-work/ })
    .click();
  await expect(capsule).toContainText("feat/renamed-work", { timeout: 10_000 });
  await window.keyboard.press("Escape");
  // 이름은 브랜치 끝 부분 (레일·범위 머리가 같은 값)
  await expect.poll(async () => (await itemOf(app, id))?.name, { timeout: 10_000 }).toBe("renamed-work");
  await expect(frame.locator("[data-component=ScopeHead]").first()).toContainText("renamed-work");
});

test("작업 공간 폴더에서 CLI로 git switch하면 브랜치 캡슐과 작업 공간 이름도 그 브랜치로 (워크트리 git 폴더 감시)", async ({
  app,
  window,
  projectDir,
}) => {
  test.setTimeout(90_000);
  makeRepo(projectDir);
  await openProject(window);
  const id = await createWorkspace(app, window, "");
  const frame = scopeFrame(window, id);
  const capsule = frame.locator("[data-component=ExplorerPanel] [data-component=BranchCapsule]");
  await expect(capsule).toContainText("claude/", { timeout: 10_000 });
  const path = (await itemOf(app, id))?.path ?? "";
  expect(path).not.toBe("");
  // 앱 메뉴가 아니라 터미널·에이전트가 바꾼 것처럼 git CLI로 (워처가 워크트리 gitdir HEAD를 봐야 반영)
  git(path, "switch", "-q", "-c", "feat/cli-switched");
  await expect(capsule).toContainText("feat/cli-switched", { timeout: 10_000 });
  await expect.poll(async () => (await itemOf(app, id))?.name, { timeout: 10_000 }).toBe("cli-switched");
  await expect(frame.locator("[data-component=ScopeHead]").first()).toContainText("cli-switched");
});

// 네이티브 우클릭 메뉴는 Playwright로 누를 수 없어 popup을 가로채 globalThis.menuPick 이름의 항목을 고름
const pickNativeMenu = (app: ElectronApplication): Promise<void> =>
  app.evaluate(({ Menu }) => {
    const build = Menu.buildFromTemplate.bind(Menu);
    Menu.buildFromTemplate = (template) => {
      const menu = build(template);
      menu.popup = (options) => {
        const pick = (globalThis as { menuPick?: string }).menuPick;
        menu.items.find((item) => item.label === pick)?.click();
        options?.callback?.();
      };
      return menu;
    };
  });

const setMenuPick = (app: ElectronApplication, label: string): Promise<void> =>
  app.evaluate((_electron, pick) => {
    (globalThis as { menuPick?: string }).menuPick = pick;
  }, label);

test("메모: 레일 우클릭 → 메모 남기기 → 아이콘에 메모 표시 · hover 카드·전환기·그리드에 내용 → 지우기", async ({
  app,
  window,
  projectDir,
}) => {
  test.setTimeout(90_000);
  makeRepo(projectDir);
  await pickNativeMenu(app);
  await openProject(window);
  const id = await createWorkspace(app, window, "");
  const tab = window.locator(`[data-component=WorkspaceRail] [role=tab][data-workspace="${id}"]`);
  await expect(tab.locator("[data-component=WorkspaceNoteBadge]")).toHaveCount(0);

  await setMenuPick(app, "메모 남기기…");
  await tab.click({ button: "right" });
  const sheet = window.getByRole("dialog", { name: /메모$/ });
  await sheet.getByRole("textbox", { name: "메모" }).fill("  API 확정 전까지 보류 — 커밋 있음  ");
  await sheet.getByRole("button", { name: "저장" }).click();
  await expect
    .poll(async () => (await itemOf(app, id))?.note, { timeout: 10_000 })
    .toBe("API 확정 전까지 보류 — 커밋 있음");
  await expect(tab.locator("[data-component=WorkspaceNoteBadge]")).toBeVisible();
  await expect(tab).toHaveAttribute("aria-label", /메모: API 확정 전까지 보류/);
  // 다른 작업 공간은 메모 없음
  await expect(
    window.locator(
      `[data-component=WorkspaceRail] [role=tab][data-workspace="${MAIN}"] [data-component=WorkspaceNoteBadge]`,
    ),
  ).toHaveCount(0);

  // hover 카드에 내용
  const card = window.locator("[data-component=WorkspaceHoverCard]");
  await tab.hover();
  await expect(card.locator("[data-component=WorkspaceNote]")).toContainText("API 확정 전까지 보류 — 커밋 있음");
  await window.mouse.move(700, 450);
  await expect(card).toHaveCount(0);

  // 전환기·그리드
  const switcher = await holdSwitcher(window);
  await expect(switcher.getByText("메모: API 확정 전까지 보류 — 커밋 있음")).toHaveCount(1);
  await releaseSwitcher(window);
  await runMenuCommand(app, "view.workspaces");
  await expect(gridCell(window, id).locator("[data-component=WorkspaceCellNote]")).toContainText(
    "API 확정 전까지 보류",
  );
  await runMenuCommand(app, "view.workspaces");

  // 메모 고치기 → 지우기
  await setMenuPick(app, "메모 고치기…");
  await tab.click({ button: "right" });
  await expect(sheet.getByRole("textbox", { name: "메모" })).toHaveValue("API 확정 전까지 보류 — 커밋 있음");
  await sheet.getByRole("button", { name: "메모 지우기" }).click();
  await expect.poll(async () => (await itemOf(app, id))?.note ?? null, { timeout: 10_000 }).toBeNull();
  await expect(tab.locator("[data-component=WorkspaceNoteBadge]")).toHaveCount(0);
});

// 레일 항목 가운데로 마우스를 끌어 놓음 (포인터 끌기: 누름 → 몇 번 움직임 → 뗌)
const dragRail = async (window: Page, from: Locator, to: Locator, edge: "top" | "bottom"): Promise<void> => {
  const source = await from.boundingBox();
  const target = await to.boundingBox();
  expect(source && target).toBeTruthy();
  const start = { x: (source?.x ?? 0) + (source?.width ?? 0) / 2, y: (source?.y ?? 0) + (source?.height ?? 0) / 2 };
  const endY = (target?.y ?? 0) + (edge === "top" ? 4 : (target?.height ?? 0) - 4);
  await window.mouse.move(start.x, start.y);
  await window.mouse.down();
  await window.mouse.move(start.x, start.y + (endY > start.y ? 8 : -8), { steps: 2 });
  await window.mouse.move(start.x, endY, { steps: 6 });
  await window.mouse.up();
};

test("레일 끌어 놓기: 워크트리끼리 순서를 바꾸고(맨 아래도) 저장소 폴더 작업 공간은 맨 위 고정", async ({
  app,
  window,
  projectDir,
}) => {
  test.setTimeout(120_000);
  makeRepo(projectDir);
  await openProject(window);
  const first = await createWorkspace(app, window, "");
  const second = await createWorkspace(app, window, "");
  const rail = window.locator("[data-component=WorkspaceRail]");
  const tabOf = (id: string): Locator => rail.locator(`[role=tab][data-workspace="${id}"]`);
  const order = async (): Promise<readonly string[]> =>
    (await snapshotOf(app)).items.filter((item) => !item.archived).map((item) => item.id);
  expect(await order()).toEqual([MAIN, first, second]);
  // 저장소 폴더 작업 공간은 끌 수 없음
  await expect(tabOf(MAIN)).not.toHaveAttribute("data-sortable-id", /.+/);

  // 두 번째를 첫 번째 위로 → 저장소 폴더 아래 첫 자리
  await dragRail(window, tabOf(second), tabOf(first), "top");
  await expect.poll(order, { timeout: 10_000 }).toEqual([MAIN, second, first]);
  // 끌기가 끝나도 놓은 자리의 작업 공간에 들어가지 않음 (지금 작업 공간 그대로)
  expect((await snapshotOf(app)).activeId).toBe(second);

  // 맨 아래로 (마지막 항목 아래 자리)
  await dragRail(window, tabOf(second), tabOf(first), "bottom");
  await expect.poll(order, { timeout: 10_000 }).toEqual([MAIN, first, second]);

  // 저장소 폴더 위로 끌어도 그 아래까지만
  await dragRail(window, tabOf(second), tabOf(MAIN), "top");
  await expect.poll(order, { timeout: 10_000 }).toEqual([MAIN, second, first]);
  await expect(rail.locator("[role=tab]").first()).toHaveAttribute("data-workspace", MAIN);
});
