import { execFileSync } from "node:child_process";
import { expect, openProject, runMenuCommand, test } from "./fixtures/app.mts";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=e2e@t", "-c", "user.name=e2e", ...args], {
    cwd,
    encoding: "utf8",
  });

// 브랜치 캡슐 (GT-09, 목업 08): 브랜치 전환은 탐색기 범위 머리에서만 — 타이틀 바에는 없음. 새 브랜치 만들기·검색으로 전환
test("탐색기 브랜치 캡슐: 누르면 브랜치 메뉴, 새 브랜치를 만들고 검색으로 다시 전환 · 타이틀 바에는 없음", async ({
  window,
  projectDir,
}) => {
  git(projectDir, "init", "-b", "feat/capsule");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-m", "init");
  await openProject(window);
  const capsule = window.locator("[data-component=ExplorerPanel] [data-component=BranchCapsule]");
  await expect(capsule).toContainText("feat/capsule", { timeout: 10_000 });
  await expect(window.locator("[data-component=TitleBar] [data-component=BranchCapsule]")).toHaveCount(0);
  await capsule.click();
  const list = window.getByRole("listbox", { name: "브랜치 목록" });
  await expect(list.getByRole("option", { name: /feat\/capsule/ })).toHaveAttribute("aria-current", "true");
  await expect(window.getByRole("searchbox", { name: "브랜치 검색" })).toBeFocused();

  await window.getByRole("button", { name: "새 브랜치 만들기…" }).click();
  const name = window.getByRole("textbox", { name: "새 브랜치 이름" });
  await name.fill("feat/menu");
  await name.press("Enter");
  await expect(capsule).toContainText("feat/menu", { timeout: 10_000 });
  expect(git(projectDir, "rev-parse", "--abbrev-ref", "HEAD").trim()).toBe("feat/menu");

  // 퍼지 검색("fcap" → feat/capsule) + ⏎로 전환
  await capsule.click();
  const search = window.getByRole("searchbox", { name: "브랜치 검색" });
  await search.fill("fcap");
  await expect(list.getByRole("option")).toHaveCount(1);
  // 왜 맞았는지 일치 글자를 굵게 (목업 08-15) — "f" + "cap"
  await expect(list.getByRole("option").locator("mark[data-match]")).toHaveText(["f", "cap"]);
  await search.press("Enter");
  await expect(capsule).toContainText("feat/capsule", { timeout: 10_000 });
});

// 비 Git 폴더에서는 캡슐 없음
test("탐색기 브랜치 캡슐: Git 저장소가 아니면 숨김", async ({ window }) => {
  await openProject(window);
  await expect(window.locator("[data-component=ExplorerPanel]")).toBeVisible();
  await expect(window.locator("[data-component=BranchCapsule]")).toHaveCount(0);
});

// 대화 헤더 (DS 10.1, 디자인 개선 P1-4): 새 대화는 "새 대화", 보내면 첫 프롬프트가 제목
test("대화 헤더: 새 대화 → 첫 프롬프트 제목", async ({ window }) => {
  await openProject(window);
  const header = window.locator("[data-component=ChatHeader]");
  await expect(header).toContainText("새 대화");
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("헤더 제목 확인\n둘째 줄");
  await input.press("Enter");
  await expect(header.getByRole("heading")).toHaveText("헤더 제목 확인", { timeout: 10_000 });
});

// 검색 필드는 왼쪽 내용(프로젝트·브랜치 길이)과 무관하게 창 가운데, 팔레트도 같은 중심에서 열림 (DS 10.1)
test("타이틀 바 검색 필드: 긴 브랜치에도 창 가운데, 팔레트와 같은 중심", async ({ window, projectDir }) => {
  git(projectDir, "init", "-b", "feat/a-very-long-branch-name-for-centering");
  await openProject(window);
  const field = window.getByRole("button", { name: /파일, 명령, 대화 검색/ });
  await expect(window.locator("[data-component=NewWorkspaceButton]")).toBeVisible({ timeout: 10_000 });
  const width = await window.evaluate(() => globalThis.innerWidth);
  const box = await field.boundingBox();
  expect(Math.abs((box?.x ?? 0) + (box?.width ?? 0) / 2 - width / 2)).toBeLessThanOrEqual(1);
  await field.click();
  const dialog = await window.getByRole("dialog").boundingBox();
  expect(Math.abs((dialog?.x ?? 0) + (dialog?.width ?? 0) / 2 - width / 2)).toBeLessThanOrEqual(1);
});

// 실제 전체 화면은 새 Space로 옮겨 사용자 화면을 바꾸므로 Main 이벤트만 흉내냄
test("전체 화면이면 타이틀 바가 신호등 자리(80px)를 비우지 않고, 보기 메뉴에 전체 화면", async ({ app, window }) => {
  await openProject(window);
  const left = window.locator("[data-component=TitleBar] > div").first();
  const paddingLeft = () => left.evaluate((el) => getComputedStyle(el).paddingLeft);
  await expect.poll(paddingLeft).toBe("80px");
  const emit = (fullScreen: boolean) =>
    app.evaluate(({ BrowserWindow }, value) => {
      BrowserWindow.getAllWindows()[0]?.webContents.send("main-event", {
        type: "window.fullScreenChanged",
        fullScreen: value,
      });
    }, fullScreen);
  await emit(true);
  await expect.poll(paddingLeft).toBe("12px");
  await emit(false);
  await expect.poll(paddingLeft).toBe("80px");
  const roles = await app.evaluate(({ Menu }) =>
    (Menu.getApplicationMenu()?.items ?? []).flatMap((item) => item.submenu?.items.map((sub) => sub.role ?? "") ?? []),
  );
  expect(roles.map((role) => role.toLowerCase())).toContain("togglefullscreen");
});

test("메뉴: 입력·창이 더 필요한 항목은 말줄임표 (HIG)", async ({ app, window }) => {
  await openProject(window);
  const labels = () =>
    app.evaluate(({ Menu }) =>
      ["app.settings", "workspace.openFolder", "palette.open", "chat.new"].map(
        (id) => Menu.getApplicationMenu()?.getMenuItemById(id)?.label ?? "",
      ),
    );
  await expect.poll(labels).toEqual(["설정…", "폴더 열기…", "명령 팔레트…", "새 대화"]);
});

test("보기 메뉴: 패널·간결히 보기는 체크 표시로 상태를 보이고 이름은 명사 (HIG)", async ({ app, window }) => {
  await openProject(window);
  const menuState = () =>
    app.evaluate(({ Menu }) =>
      ["view.toggleSide", "view.toggleReview", "view.toggleTerminal", "chat.compactView"].map((id) => {
        const item = Menu.getApplicationMenu()?.getMenuItemById(id);
        return `${item?.label}:${item?.type}:${item?.checked}`;
      }),
    );
  // 기본 레이아웃: 사이드 패널만 열림
  await expect
    .poll(menuState)
    .toEqual([
      "사이드 패널:checkbox:true",
      "검토 패널:checkbox:false",
      "하단 패널:checkbox:false",
      "간결히 보기:checkbox:false",
    ]);
  await window.getByRole("button", { name: "사이드 패널", exact: true }).click();
  await runMenuCommand(app, "view.toggleReview");
  await expect
    .poll(menuState)
    .toEqual([
      "사이드 패널:checkbox:false",
      "검토 패널:checkbox:true",
      "하단 패널:checkbox:false",
      "간결히 보기:checkbox:false",
    ]);
});

test("보기 > 확대·축소·실제 크기: 모든 창 배율, 신호등은 커진 타이틀 바 가운데로, 설정에 저장", async ({
  app,
  window,
}) => {
  await openProject(window);
  const state = () =>
    app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      return { zoom: win?.webContents.getZoomFactor(), y: win?.getWindowButtonPosition()?.y };
    });
  await expect.poll(state).toEqual({ zoom: 1, y: 13 });
  await runMenuCommand(app, "view.zoomIn");
  await expect.poll(state).toEqual({ zoom: 1.1, y: 15 });
  await runMenuCommand(app, "view.zoomIn");
  await expect.poll(state).toEqual({ zoom: 1.25, y: 19 });
  // 90% 아래로는 줄지 않음
  await runMenuCommand(app, "view.zoomReset");
  await runMenuCommand(app, "view.zoomOut");
  await runMenuCommand(app, "view.zoomOut");
  await expect.poll(state).toEqual({ zoom: 0.9, y: 11 });
  await runMenuCommand(app, "view.zoomReset");
  await expect.poll(state).toEqual({ zoom: 1, y: 13 });
  // 연달아 눌러도 단계를 건너뛰지 않음 (저장이 끝나기 전 다음 명령)
  await Promise.all([1, 2, 3].map(() => runMenuCommand(app, "view.zoomIn")));
  await expect.poll(state).toEqual({ zoom: 1.5, y: 24 });
  await runMenuCommand(app, "view.zoomReset");
  await expect.poll(state).toEqual({ zoom: 1, y: 13 });
});
