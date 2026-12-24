import { execFileSync } from "node:child_process";
import type { ElectronApplication, Page } from "@playwright/test";
import { expect, openProject, test } from "./fixtures/app.mts";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=e2e@t", "-c", "user.name=e2e", ...args], {
    cwd,
    encoding: "utf8",
  });

// 보호 브랜치 경고: main에서 첫 Edit 승인 → 새 브랜치 만들고 계속 (M4-07, GT-14)
test("main 브랜치에서 첫 Edit 승인 카드에 경고, 제안 이름으로 새 브랜치를 만들면 전환 후 승인", async ({
  window,
  projectDir,
}) => {
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");

  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");

  const notice = window.locator("[data-component=ProtectedBranchNotice]");
  await expect(notice).toContainText("main 브랜치에서 작업하려고 합니다.", { timeout: 10_000 });
  // 같은 승인 카드 안의 위험 안내 상자와 같은 여백 (MO — 전엔 가로 4·세로 2px라 글자가 가장자리에 붙었음)
  expect(await notice.evaluate((el) => [getComputedStyle(el).paddingTop, getComputedStyle(el).paddingLeft])).toEqual([
    "6px",
    "8px",
  ]);
  await notice.getByRole("button", { name: "새 브랜치 만들기…" }).click();
  const name = notice.getByRole("textbox", { name: "새 브랜치 이름" });
  await expect(name).toHaveValue("feat/로그인-폼-만들어줘");

  // 목업 14-15: 옮겨질 변경 안내와 실행될 명령, 슬러그만 선택돼 바로 덮어쓰면 접두어는 남음
  await expect(notice).toContainText("커밋하지 않은 변경은 새 브랜치로 함께 옮겨집니다.");
  await name.pressSequentially("login");
  await expect(name).toHaveValue("feat/login");
  await expect(notice.locator("[data-component=BranchCommandHint]")).toHaveText(
    "main에서 분기 · git switch -c feat/login",
  );

  // 잘못된 이름은 오류 문구, 고치면 전환 — 승인은 대신 하지 않고 [이번만 허용]에 포커스
  await name.fill("bad name..");
  await name.press("Enter");
  await expect(notice.getByRole("alert")).toContainText("브랜치 이름으로 쓸 수 없습니다");
  await name.fill("feat/login-form");
  await name.press("Enter");
  await expect(notice).toHaveText("feat/login-form 브랜치를 만들고 전환했습니다", { timeout: 5_000 });
  expect(git(projectDir, "branch", "--show-current").trim()).toBe("feat/login-form");
  const dock = window.locator("[data-component=ApprovalDock]");
  await expect(dock.locator("[data-status=allowed]")).toHaveCount(0);
  await expect(dock.getByRole("button", { name: /^이번만 허용/ })).toBeFocused();
  await window.keyboard.press("Enter");
  await expect(dock.locator("[data-status=allowed]").first()).toBeVisible({ timeout: 5_000 });
});

// UX-AUDIT C1: 브랜치 결정이 먼저 — 경고가 있는 동안 ⏎는 허용이 아니라 [새 브랜치 만들기…], 허용 버튼은 잠김
// [이대로 진행]을 고르면 경고가 한 줄로 남고 버튼이 "main에 이번만 허용"으로 열림
test("보호 브랜치: 브랜치를 정하기 전에는 허용할 수 없고, 이대로 진행하면 'main에 이번만 허용'", async ({
  window,
  projectDir,
}) => {
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");

  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");

  const dock = window.locator("[data-component=ApprovalDock]");
  const notice = dock.locator("[data-component=ProtectedBranchNotice]");
  await expect(notice).toContainText("수정을 허용하기 전에 어디서 작업할지 먼저 고르세요.", { timeout: 10_000 });
  const allow = dock.getByRole("button", { name: /이번만 허용/ });
  await expect(allow).toBeDisabled();
  await expect(dock.getByRole("button", { name: /이 대화에서 항상 허용/ })).toBeDisabled();
  // ⏎는 새 브랜치 이름 입력을 엶 (허용되지 않음)
  await expect(notice.getByRole("button", { name: "새 브랜치 만들기…" })).toBeFocused();
  await window.keyboard.press("Enter");
  await expect(notice.getByRole("textbox", { name: "새 브랜치 이름" })).toBeFocused();
  await expect(dock.locator("[data-status=allowed]")).toHaveCount(0);
  // ⌘⏎(항상 허용)도 결정 전에는 받지 않음
  // (카드에 직접 보냄: 포커스된 버튼이 ⏎를 클릭으로 받지 않게)
  await notice.getByRole("button", { name: "취소" }).click();
  await dock
    .locator("[data-component=ApprovalCard]")
    .first()
    .dispatchEvent("keydown", { key: "Enter", code: "Enter", metaKey: true, bubbles: true });
  await expect(dock.locator("[data-status=allowedSession]")).toHaveCount(0);
  await expect(allow).toBeDisabled();

  await notice.getByRole("button", { name: "이대로 진행" }).click();
  await expect(notice).toHaveText("보호 브랜치 main에서 그대로 진행합니다");
  await expect(dock.getByRole("button", { name: /^main에 이번만 허용/ })).toBeFocused();
  await window.keyboard.press("Enter");
  await expect(dock.locator("[data-status=allowed]").first()).toBeVisible({ timeout: 5_000 });
  expect(git(projectDir, "branch", "--show-current").trim()).toBe("main");
});

// 목업 14-15 ②: 이미 있는 이름은 입력 중 바로 원인과 할 일 — [기존 브랜치로 전환]
test("보호 브랜치 새 브랜치 이름이 이미 있으면 입력 중 안내, 기존 브랜치로 전환", async ({ window, projectDir }) => {
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  git(projectDir, "branch", "feat/login-form");

  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");
  const notice = window.locator("[data-component=ProtectedBranchNotice]");
  await notice.getByRole("button", { name: "새 브랜치 만들기…" }).click({ timeout: 10_000 });
  const name = notice.getByRole("textbox", { name: "새 브랜치 이름" });
  await name.fill("feat/login-form");

  const alert = notice.getByRole("alert");
  await expect(alert).toContainText(
    "feat/login-form 브랜치가 이미 있습니다. 다른 이름을 쓰거나 그 브랜치로 전환하세요.",
  );
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(notice.getByRole("button", { name: "만들고 전환" })).toBeDisabled();
  await alert.getByRole("button", { name: "기존 브랜치로 전환" }).click();
  await expect(notice).toHaveText("feat/login-form 브랜치로 전환했습니다", { timeout: 5_000 });
  expect(git(projectDir, "branch", "--show-current").trim()).toBe("feat/login-form");
});

// 앱 메뉴 "설정…" 클릭 (메뉴 accelerator는 합성 키로 발생하지 않음)
const openSettings = async (app: ElectronApplication): Promise<Page> => {
  const opened = app.waitForEvent("window");
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()
      ?.items.flatMap((menu) => menu.submenu?.items ?? [])
      .find((entry) => entry.label === "설정…")
      ?.click();
  });
  const settings = await opened;
  await settings.waitForLoadState("domcontentloaded");
  return settings;
};

// 목업 12-13: 보호 목록에 release/* 같은 패턴 — 맞는 브랜치에서 Claude가 고치려 하면 경고, 패턴이 덮는 이름은 따로 더하지 않음
test("보호 패턴: 설정에 release/*를 더하면 release/1.0에서 첫 Edit 승인 카드에 경고", async ({
  app,
  window,
  projectDir,
}) => {
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  git(projectDir, "checkout", "-q", "-b", "release/1.0");
  await openProject(window);

  const settings = await openSettings(app);
  // 보호 브랜치는 저장소 설정 (목업 12-15)
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "브랜치 · 리뷰" }).click();
  const list = settings.getByRole("list", { name: "보호 브랜치" });
  const input = settings.getByRole("textbox", { name: "보호할 브랜치 추가" });
  await input.fill("release/*");
  await input.press("Enter");
  await expect(list.getByRole("listitem").filter({ hasText: "release/*" })).toContainText("패턴");
  await input.fill("release/1.0");
  await input.press("Enter");
  await expect(settings.getByRole("alert")).toHaveText("이미 ‘release/*’로 보호 중입니다.");
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await settings.close();

  const message = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(message).toBeEnabled({ timeout: 10_000 });
  await message.fill("로그인 폼 만들어줘");
  await message.press("Enter");
  await expect(window.locator("[data-component=ProtectedBranchNotice]")).toContainText(
    "release/1.0 브랜치에서 작업하려고 합니다.",
    { timeout: 10_000 },
  );
});
