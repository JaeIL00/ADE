import { execFileSync } from "node:child_process";
import { chmod, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { type Page } from "@playwright/test";
import { expect, openProject, runMenuCommand, test } from "./fixtures/app.mts";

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

// fixture 프로젝트를 bare 원격이 있는 저장소로 (첫 커밋·푸시 완료)
const makeRepo = (projectDir: string): string => {
  const remote = `${projectDir}-remote.git`;
  git(join(projectDir, ".."), "init", "-q", "--bare", "-b", "main", remote);
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  git(projectDir, "remote", "add", "origin", remote);
  git(projectDir, "push", "-q", "-u", "origin", "main");
  return remote;
};

const openGitPanel = async (window: Page): Promise<void> => {
  await openProject(window);
  await window.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
  await expect(window.locator("[data-component=GitPanel]")).toBeVisible();
};

test("변경 확인부터 푸시까지 클릭 3회 이내 (G2): 모두 stage → 분할 메뉴 → 커밋 & 푸시", async ({
  window,
  projectDir,
}) => {
  const remote = makeRepo(projectDir);
  await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => 'hi';\n");
  await openGitPanel(window);
  const changes = window.getByRole("list", { name: "Changes" });
  await expect(changes.getByText("greet.ts")).toBeVisible({ timeout: 5_000 });

  await window.getByRole("button", { name: "모두 stage" }).click(); // 1
  await expect(window.getByRole("list", { name: "Staged" }).getByText("greet.ts")).toBeVisible();
  await window.getByRole("textbox", { name: "커밋 메시지" }).fill("[feat] 인사 변경");
  await window.getByRole("button", { name: "커밋 방식 선택" }).click(); // 2
  await window.getByRole("menuitem", { name: "커밋 & 푸시" }).click(); // 3

  await expect(
    window.locator("[data-component=Toast]").filter({ hasText: /커밋하고 푸시함 · [0-9a-f]{7}/ }),
  ).toBeVisible({ timeout: 10_000 });
  expect(git(remote, "log", "-1", "--format=%s").trim()).toBe("[feat] 인사 변경");
  // 이미 푸시했으면 토스트에 푸시 바로가기 없음
  await expect(window.locator("[data-component=Toast]").getByRole("button", { name: "푸시" })).toHaveCount(0);
});

// staged가 없으면 Changes를 모두 stage하고 바로 커밋 (VS Code smart commit)
test("stage 없이 커밋 메시지만 쓰고 ⌘⏎ → Changes 전부 커밋", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => 'smart';\n");
  await openGitPanel(window);
  await expect(window.getByRole("list", { name: "Changes" }).getByText("greet.ts")).toBeVisible({ timeout: 5_000 });

  const input = window.getByRole("textbox", { name: "커밋 메시지" });
  await input.fill("[feat] 바로 커밋");
  await input.press("ControlOrMeta+Enter");

  await expect(window.locator("[data-component=Toast]").filter({ hasText: /커밋함 · [0-9a-f]{7}/ })).toBeVisible({
    timeout: 10_000,
  });
  expect(git(projectDir, "log", "-1", "--format=%s").trim()).toBe("[feat] 바로 커밋");
  expect(git(projectDir, "status", "--porcelain").trim()).toBe("");
});

// 목업 08-06: 커밋 메뉴 "메시지 생성 설정…"은 설정 › 커밋 메시지로 바로 — 이미 열려 있으면 그 항목으로 옮김
test("커밋 메뉴 '메시지 생성 설정…'은 설정 › 저장소 › 커밋으로 바로 열고, 열려 있으면 그 항목으로", async ({
  app,
  window,
  projectDir,
}) => {
  makeRepo(projectDir);
  await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => 'yo';\n");
  await openGitPanel(window);
  await window.getByRole("button", { name: "모두 stage" }).click({ timeout: 5_000 });
  await window.getByRole("textbox", { name: "커밋 메시지" }).fill("[feat] 설정 바로가기");
  const opened = app.waitForEvent("window");
  await window.getByRole("button", { name: "커밋 방식 선택" }).click();
  await window.getByRole("menuitem", { name: "메시지 생성 설정…" }).click();
  const settings = await opened;
  // 규칙·Co-Authored-By는 저장소 설정 (목업 12-15)
  const header = settings.locator("[data-component=SettingsWindow] header h1");
  await expect(header).toHaveText("커밋");
  await expect(settings.locator("[data-component=SettingsScopeTarget]")).toHaveText("basic · 모든 브랜치");
  await expect(
    settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "커밋" }),
  ).toHaveAttribute("aria-current", "page");

  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "일반" }).click();
  await expect(header).toHaveText("일반");
  await window.getByRole("button", { name: "커밋 방식 선택" }).click();
  await window.getByRole("menuitem", { name: "메시지 생성 설정…" }).click();
  await expect(header).toHaveText("커밋");
});

// ⌘K로 Git 동작 (VS Code·GitHub Desktop 관례): Git 패널을 열고 버튼과 같은 길로 — 모두 stage · 푸시
test("⌘K 팔레트에서 변경 사항 모두 stage·푸시 (Git 패널을 열고 버튼과 같은 길)", async ({
  app,
  window,
  projectDir,
}) => {
  const remote = makeRepo(projectDir);
  await writeFile(join(projectDir, "palette.ts"), "export const fromPalette = true;\n");
  await openProject(window);
  const palette = window.locator("[data-component=CommandPalette]");
  const search = palette.getByRole("combobox", { name: "팔레트 검색" });

  await runMenuCommand(app, "palette.open");
  await search.fill("> 모두 stage");
  await search.press("Enter");
  await expect(window.locator("[data-component=GitPanel]")).toBeVisible();
  await expect(window.getByRole("list", { name: "Staged" }).getByText("palette.ts")).toBeVisible({ timeout: 10_000 });

  git(projectDir, "commit", "-qm", "[feat] 팔레트에서");
  await runMenuCommand(app, "palette.open");
  await search.fill("> 푸시");
  await search.press("Enter");
  // 토스트는 어디로 갔는지까지 (목업 08-09)
  await expect(window.getByText("푸시함 · origin/main", { exact: true })).toBeVisible({ timeout: 10_000 });
  expect(git(remote, "log", "-1", "--format=%s").trim()).toBe("[feat] 팔레트에서");
  // 이미 열린 Git 패널은 닫지 않음 (사이드 활동 버튼은 다시 누르면 닫히는 토글)
  await expect(window.locator("[data-component=GitPanel]")).toBeVisible();
});

// 목업 08-07: 커밋만 하면 토스트 "커밋함 · a1b2c3d"에 [푸시] 바로가기 — 다음 할 일을 그 자리에서
test("커밋만 하면 토스트의 [푸시]로 바로 푸시", async ({ window, projectDir }) => {
  const remote = makeRepo(projectDir);
  await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => 'hello';\n");
  await openGitPanel(window);
  await window.getByRole("button", { name: "모두 stage" }).click({ timeout: 5_000 });
  await expect(window.getByRole("list", { name: "Staged" }).getByText("greet.ts")).toBeVisible();
  const message = window.getByRole("textbox", { name: "커밋 메시지" });
  await message.fill("[feat] 인사 바꿈");
  await message.press("Meta+Enter");
  const toast = window.locator("[data-component=Toast]").filter({ hasText: /커밋함 · [0-9a-f]{7}/ });
  await expect(toast).toBeVisible({ timeout: 10_000 });
  // 끝난 동작은 완료 아이콘 (목업 13-08 "커밋함 · a1b2c3d" circle-check)
  await expect(toast.locator("[data-icon]").first()).toHaveAttribute("data-icon", "resultSuccess");
  // 올릴 커밋이 남은 변경 없음은 빈 상태가 아니라 한 줄 (다음 할 일 = 푸시가 주인공)
  await expect(
    window.locator("[data-component=GitPanel]").getByRole("status").filter({ hasText: "커밋할 변경 사항이 없습니다." }),
  ).toBeVisible();
  await expect(window.locator("[data-component=GitClean]")).toHaveCount(0);
  // UX-AUDIT G2: 토스트가 사라져도 패널에 결과 한 줄 (커밋만 했으면 아직 원격에 없다는 것까지)
  const result = window.locator("[data-component=CommitResult]");
  await expect(result).toHaveText(/^커밋함 · [0-9a-f]{7} · 아직 푸시하지 않음$/);
  await toast.getByRole("button", { name: "푸시" }).click();
  await expect(window.locator("[data-component=GitClean]")).toBeVisible({ timeout: 10_000 });
  await expect(result).toHaveText(/^커밋하고 푸시함 · [0-9a-f]{7} · origin\/main에 올림$/);
  const pushed = window.locator("[data-component=Toast]").filter({ hasText: "푸시함" });
  await expect(pushed).toBeVisible({ timeout: 10_000 });
  // 어디로 갔는지 (목업 08-09 "푸시함 · origin/feat/login-form")
  await expect(pushed.locator("[data-component=ToastTitle]")).toHaveText("푸시함 · origin/main");
  await expect(pushed.locator("[data-icon]").first()).toHaveAttribute("data-icon", "resultSuccess");
  expect(git(remote, "log", "-1", "--format=%s").trim()).toBe("[feat] 인사 바꿈");
});

test("⌘⏎로 커밋, 원격에 없는 브랜치는 브랜치 게시로 바로 푸시 (GT-06·07)", async ({ window, projectDir }) => {
  const remote = makeRepo(projectDir);
  git(projectDir, "switch", "-q", "-c", "feat/e2e");
  await writeFile(join(projectDir, "new.ts"), "export {};\n");
  await openGitPanel(window);
  await expect(window.getByRole("list", { name: "Changes" }).getByText("new.ts")).toBeVisible({ timeout: 5_000 });
  await window.getByRole("list", { name: "Changes" }).getByText("new.ts").hover();
  await window.getByRole("button", { name: "new.ts stage" }).click();
  // Staged 목록이 갱신돼 커밋이 가능해진 뒤 ⌘⏎
  await expect(window.getByRole("list", { name: "Staged" }).getByText("new.ts")).toBeVisible();
  const input = window.getByRole("textbox", { name: "커밋 메시지" });
  await input.fill("[feat] 새 파일");
  // ⇧⌘⏎(대화 집중)로는 커밋하지 않음
  await input.press("Shift+Meta+Enter");
  await window.waitForTimeout(300);
  await expect(window.locator("[data-component=Toast]").filter({ hasText: /커밋함 · [0-9a-f]{7}/ })).toHaveCount(0);
  await input.press("Meta+Enter");
  await expect(window.locator("[data-component=Toast]").filter({ hasText: /커밋함 · [0-9a-f]{7}/ })).toBeVisible({
    timeout: 10_000,
  });

  // "브랜치 게시"는 바로 게시 (같은 뜻을 확인 시트로 다시 묻지 않음)
  await window.getByRole("button", { name: "브랜치 게시" }).click();
  await expect(window.locator("[data-component=Toast]").filter({ hasText: "푸시함" })).toBeVisible({ timeout: 10_000 });
  await expect(window.getByRole("dialog", { name: /게시할까요/ })).toHaveCount(0);
  expect(git(remote, "log", "-1", "--format=%s", "feat/e2e").trim()).toBe("[feat] 새 파일");
});

// 커밋 & 푸시가 원격에 없는 브랜치를 만나면 게시 확인 (버튼과 같은 말 "브랜치 게시")
test("원격에 없는 브랜치에서 커밋 & 푸시하면 브랜치 게시를 확인한 뒤 푸시", async ({ window, projectDir }) => {
  const remote = makeRepo(projectDir);
  git(projectDir, "switch", "-q", "-c", "feat/publish");
  await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => 'hey';\n");
  await openGitPanel(window);
  await expect(window.getByRole("list", { name: "Changes" }).getByText("greet.ts")).toBeVisible({ timeout: 5_000 });
  await window.getByRole("button", { name: "모두 stage" }).click();
  await expect(window.getByRole("list", { name: "Staged" }).getByText("greet.ts")).toBeVisible();
  await window.getByRole("textbox", { name: "커밋 메시지" }).fill("[feat] 게시");
  await window.getByRole("button", { name: "커밋 방식 선택" }).click();
  await window.getByRole("menuitem", { name: "커밋 & 푸시" }).click();
  const sheet = window.getByRole("dialog", { name: "브랜치를 게시할까요?" });
  await expect(sheet).toContainText("아직 원격에 없습니다", { timeout: 10_000 });
  await sheet.getByRole("button", { name: "브랜치 게시" }).click();
  await expect(window.locator("[data-component=Toast]").filter({ hasText: "푸시함" })).toBeVisible({ timeout: 10_000 });
  expect(git(remote, "log", "-1", "--format=%s", "feat/publish").trim()).toBe("[feat] 게시");
});

// 목업 08-10: 원격 이름이 origin이 아니어도 게시 — 시트는 실제 원격·브랜치·그대로 실행할 명령을 보임
test("원격 이름이 origin이 아니면: 게시 시트가 그 원격과 실행할 명령을 보이고, 그 원격으로 게시", async ({
  window,
  projectDir,
}) => {
  const remote = makeRepo(projectDir);
  git(projectDir, "remote", "rename", "origin", "github");
  git(projectDir, "switch", "-q", "-c", "feat/named");
  await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => 'named';\n");
  await openGitPanel(window);
  await expect(window.getByRole("list", { name: "Changes" }).getByText("greet.ts")).toBeVisible({ timeout: 5_000 });
  await window.getByRole("button", { name: "모두 stage" }).click();
  await expect(window.getByRole("list", { name: "Staged" }).getByText("greet.ts")).toBeVisible();
  await window.getByRole("textbox", { name: "커밋 메시지" }).fill("[feat] 이름 있는 원격");
  await window.getByRole("button", { name: "커밋 방식 선택" }).click();
  await window.getByRole("menuitem", { name: "커밋 & 푸시" }).click();

  const sheet = window.getByRole("dialog", { name: "브랜치를 게시할까요?" });
  await expect(sheet).toContainText(
    "feat/named 브랜치가 아직 원격에 없습니다. github/feat/named에 upstream을 설정하고 푸시합니다.",
    { timeout: 10_000 },
  );
  // 시트가 할 일을 묻는 동안 다시 실패할 [푸시] 토스트를 겹쳐 띄우지 않음
  await expect(window.locator("[data-component=Toast]").getByRole("button", { name: "푸시" })).toHaveCount(0);
  const target = sheet.locator("[data-component=PublishTarget] dd");
  await expect(target).toHaveText([`github${remote}`, "feat/named", "git push --set-upstream github feat/named"]);
  await sheet.getByRole("button", { name: "브랜치 게시" }).click();
  await expect(window.locator("[data-component=Toast]").filter({ hasText: "푸시함" })).toBeVisible({ timeout: 10_000 });
  expect(git(projectDir, "rev-parse", "--abbrev-ref", "feat/named@{upstream}").trim()).toBe("github/feat/named");
  expect(git(remote, "log", "-1", "--format=%s", "feat/named").trim()).toBe("[feat] 이름 있는 원격");
});

test("변경 취소는 확인 대화상자, 기본 포커스는 취소 (GT-04, R3)", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  const file = join(projectDir, "src", "greet.ts");
  const original = await readFile(file, "utf8");
  await writeFile(file, "changed\n");
  await openGitPanel(window);
  const changes = window.getByRole("list", { name: "Changes" });
  await expect(changes.getByText("greet.ts")).toBeVisible({ timeout: 5_000 });
  await changes.getByText("greet.ts").hover();
  await window.getByRole("button", { name: "greet.ts 변경 취소" }).click();
  const dialog = window.getByRole("alertdialog", { name: /변경 사항 1개를 되돌릴까요/ });
  await expect(dialog.getByRole("button", { name: "취소", exact: true })).toBeFocused();
  await dialog.getByRole("button", { name: "되돌리기" }).click();
  await expect(changes.getByText("greet.ts")).toHaveCount(0, { timeout: 5_000 });
  expect(await readFile(file, "utf8")).toBe(original);
});

test("Staged 변경 취소는 인덱스·작업 트리를 HEAD로, 새 파일은 삭제", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  const file = join(projectDir, "src", "greet.ts");
  const original = await readFile(file, "utf8");
  await writeFile(file, "changed\n");
  await writeFile(join(projectDir, "added.ts"), "new\n");
  git(projectDir, "add", ".");
  await openGitPanel(window);
  const staged = window.getByRole("list", { name: "Staged" });
  await expect(staged.getByText("added.ts")).toBeVisible({ timeout: 5_000 });
  await window.getByRole("button", { name: "모두 변경 취소" }).click();
  const dialog = window.getByRole("alertdialog", { name: /변경 사항 2개를 되돌릴까요/ });
  await dialog.getByRole("button", { name: "되돌리기" }).click();
  await expect(window.getByText("변경 사항 없음")).toBeVisible({ timeout: 5_000 });
  expect(await readFile(file, "utf8")).toBe(original);
  expect(existsSync(join(projectDir, "added.ts"))).toBe(false);
});

test("Git 저장소가 아니면 초기화 안내, 초기화하면 변경 목록 (GT-12)", async ({ window, projectDir }) => {
  await openGitPanel(window);
  await expect(window.getByText("Git 저장소가 아닙니다")).toBeVisible();
  await window.getByRole("button", { name: "저장소 초기화" }).click();
  await expect(window.getByRole("list", { name: "Changes" }).getByText("greet.ts")).toBeVisible({ timeout: 5_000 });

  // .gitignore가 없으면 만들자고 제안 (목업 08-13 — node_modules가 통째로 커밋되지 않게), 만들면 새 파일로 Changes에
  const suggestion = window.locator("[data-component=GitignoreSuggestion]");
  await expect(suggestion).toContainText(".gitignore를 만들까요?", { timeout: 5_000 });
  await suggestion.getByRole("button", { name: "만들기" }).click();
  await expect(suggestion).toHaveCount(0);
  expect(await readFile(join(projectDir, ".gitignore"), "utf8")).toContain("node_modules/");
  await expect(window.getByRole("list", { name: "Changes" }).getByText(".gitignore")).toBeVisible({ timeout: 5_000 });
});

test("변경 행을 누르면 diff 탭 (수정·staged·삭제), 좌우/인라인 전환 (GT-03)", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => 'changed';\n");
  await writeFile(join(projectDir, "added.ts"), "export const added = 1;\n");
  git(projectDir, "add", "added.ts");
  await rm(join(projectDir, "README.md"));
  await openGitPanel(window);
  const changes = window.getByRole("list", { name: "Changes" });
  await expect(changes.getByText("greet.ts")).toBeVisible({ timeout: 5_000 });

  // 수정: 인덱스 ↔ 작업 트리
  await changes.getByText("greet.ts").click();
  await expect(window.getByRole("tab", { name: /greet\.ts \(변경\)/ })).toBeVisible();
  const diff = window.locator("[data-component=MonacoDiffEditor]");
  await expect(diff.getByText("stage ↔ 작업 트리")).toBeVisible();
  // 검토 패널이 좁으면(900px 미만) 좌우는 양쪽이 잘려 기본은 인라인, 도구 막대도 실제 방식("인라인")을 표시
  expect(await diff.evaluate((node) => node.getBoundingClientRect().width)).toBeLessThan(900);
  await expect(diff.locator(".monaco-diff-editor")).not.toHaveClass(/side-by-side/, { timeout: 10_000 });
  await expect(diff.getByRole("button", { name: "인라인" })).toHaveAttribute("data-pressed", "");
  await expect(diff.locator(".modified-in-monaco-diff-editor")).toContainText("changed");
  // 직접 고르면 너비와 상관없이 그대로
  await diff.getByRole("button", { name: "좌우" }).click();
  await expect(diff.locator(".monaco-diff-editor")).toHaveClass(/side-by-side/);
  await diff.getByRole("button", { name: "인라인" }).click();
  await expect(diff.locator(".monaco-diff-editor")).not.toHaveClass(/side-by-side/);

  // staged 추가: HEAD ↔ 인덱스
  await window.getByRole("list", { name: "Staged" }).getByText("added.ts").click();
  await expect(window.getByRole("tab", { name: /added\.ts \(staged\)/ })).toBeVisible();
  await expect(diff.getByText("HEAD ↔ stage")).toBeVisible();
  await expect(diff.locator(".modified-in-monaco-diff-editor")).toContainText("added = 1", { timeout: 10_000 });

  // 삭제: 파일 열기 없음
  await changes.getByText("README.md").click();
  await expect(diff.getByText("stage ↔ 삭제됨")).toBeVisible();
  await expect(diff.getByRole("button", { name: "파일 열기" })).toHaveCount(0);

  // 수정 diff에서 파일 열기 → 편집 탭
  await window.getByRole("tab", { name: /greet\.ts \(변경\)/ }).click();
  await diff.getByRole("button", { name: "파일 열기" }).click();
  await expect(window.getByRole("tab").filter({ hasText: "greet.ts", hasNotText: "(변경)" })).toBeVisible();
});

// 목업 08: 검토 → stage가 diff 탭 안에서 끝남 (Git 패널로 옮겨 가 같은 파일을 다시 찾지 않음)
test("diff 탭에서 다음 변경으로 이동하고, 파일 stage·stage 취소하면 같은 자리에서 비교 기준이 바뀐다", async ({
  window,
  projectDir,
}) => {
  const lines = Array.from({ length: 40 }, (_, index) => `export const v${index + 1} = ${index + 1};`);
  await writeFile(join(projectDir, "src", "long.ts"), `${lines.join("\n")}\n`);
  makeRepo(projectDir);
  await writeFile(
    join(projectDir, "src", "long.ts"),
    `${lines.map((line, index) => (index === 29 ? "export const v30 = 300;" : line)).join("\n")}\n`,
  );
  await openGitPanel(window);
  const changes = window.getByRole("list", { name: "Changes" });
  await changes.getByText("long.ts").click({ timeout: 5_000 });
  const tabs = window.getByRole("tablist", { name: "열린 파일" }).getByRole("tab");
  await expect(tabs).toHaveCount(1);
  await expect(tabs.first()).toContainText("long.ts (변경)");
  const diff = window.locator("[data-component=MonacoDiffEditor]");
  await expect(diff.locator(".modified-in-monaco-diff-editor")).toContainText("export const v1", { timeout: 10_000 });

  // 다음 변경: 바뀐 줄(30)로 커서가 감 — Monaco가 diff 계산을 끝내기 전에 누르면 이동할 곳이 없어(부하가 클 때) 될 때까지 다시 누름
  await expect(async () => {
    await diff.getByRole("button", { name: "다음 변경" }).click();
    await expect(diff.locator(".modified-in-monaco-diff-editor .active-line-number")).toHaveText("30", {
      timeout: 1_000,
    });
  }).toPass({ timeout: 10_000 });

  // 파일 stage → Staged로, 탭은 하나 그대로 "HEAD ↔ stage"로
  await diff.getByRole("button", { name: "파일 stage" }).click();
  await expect(window.getByRole("list", { name: "Staged" }).getByText("long.ts")).toBeVisible();
  await expect(tabs).toHaveCount(1);
  await expect(tabs.first()).toContainText("long.ts (staged)");
  await expect(diff.getByText("HEAD ↔ stage")).toBeVisible();
  await expect(diff.locator(".modified-in-monaco-diff-editor")).toContainText("300", { timeout: 10_000 });

  // stage 취소 → 다시 작업 트리 비교
  await diff.getByRole("button", { name: "stage 취소" }).click();
  await expect(changes.getByText("long.ts")).toBeVisible();
  await expect(tabs).toHaveCount(1);
  await expect(tabs.first()).toContainText("long.ts (변경)");
  await expect(diff.getByRole("button", { name: "파일 stage" })).toBeVisible();
});

// 목업 04-10 변경 이동 캡슐: ↑ · "2 / 4" · ↓ — 몇 개 중 어디인지, 변경 밖이면 "– / N"
test("diff 도구 막대의 변경 이동 캡슐이 전체 변경 수와 지금 위치를 보여 준다", async ({ window, projectDir }) => {
  const lines = Array.from({ length: 40 }, (_, index) => `export const v${index + 1} = ${index + 1};`);
  await writeFile(join(projectDir, "src", "long.ts"), `${lines.join("\n")}\n`);
  makeRepo(projectDir);
  const changed = new Set([9, 24, 34]);
  await writeFile(
    join(projectDir, "src", "long.ts"),
    `${lines.map((line, index) => (changed.has(index) ? `${line} // 바뀜` : line)).join("\n")}\n`,
  );
  await openGitPanel(window);
  await window.getByRole("list", { name: "Changes" }).getByText("long.ts").click({ timeout: 5_000 });
  const diff = window.locator("[data-component=MonacoDiffEditor]");
  const navigator = diff.locator("[data-component=DiffNavigator]");
  const count = navigator.getByRole("status");
  // 계산이 끝나면 전체 3개, 커서(1줄)는 변경 밖
  await expect(count).toHaveText("– / 3", { timeout: 10_000 });
  await expect(count).toHaveAccessibleName("변경 3개");
  const activeLine = diff.locator(".modified-in-monaco-diff-editor .active-line-number");

  await navigator.getByRole("button", { name: "다음 변경" }).click();
  await expect(activeLine).toHaveText("10");
  await expect(count).toHaveText("1 / 3");
  await expect(count).toHaveAccessibleName("변경 3개 중 1번째");
  await navigator.getByRole("button", { name: "다음 변경" }).click();
  await expect(count).toHaveText("2 / 3");
  await navigator.getByRole("button", { name: "다음 변경" }).click();
  await expect(activeLine).toHaveText("35");
  await expect(count).toHaveText("3 / 3");
  await navigator.getByRole("button", { name: "이전 변경" }).click();
  await expect(count).toHaveText("2 / 3");
});

// 목업 08 hunk 머리 (GT-15): diff 탭에서 Claude의 여러 변경 중 일부만 stage·되돌리기
test("diff 탭 hunk에 마우스를 올리면 '이 변경 stage'·'되돌리기', 이 hunk만 처리된다", async ({
  window,
  projectDir,
}) => {
  const lines = Array.from({ length: 40 }, (_, index) => `export const v${index + 1} = ${index + 1};`);
  const file = join(projectDir, "src", "long.ts");
  await writeFile(file, `${lines.join("\n")}\n`);
  makeRepo(projectDir);
  const edited = lines.map((line, index) =>
    index === 4 ? "export const v5 = 500;" : index === 29 ? "export const v30 = 300;" : line,
  );
  await writeFile(file, `${edited.join("\n")}\n`);
  await openGitPanel(window);
  const changes = window.getByRole("list", { name: "Changes" });
  await changes.getByText("long.ts").click({ timeout: 5_000 });
  const diff = window.locator("[data-component=MonacoDiffEditor]");
  const modified = diff.locator(".modified-in-monaco-diff-editor");
  await expect(modified).toContainText("v30 = 300", { timeout: 10_000 });
  const actions = diff.locator("[data-component=DiffHunkActions]");
  await expect(actions).toHaveCount(0);

  // 키보드 길: 다음 변경으로 커서가 hunk에 들어가면 알약이 뜸
  await diff.getByRole("button", { name: "다음 변경" }).click();
  await expect(actions).toBeVisible();

  // 30번 줄 hunk에 마우스 → hunk 맨 위(인라인은 지운 줄 위)에 탭처럼 붙은 알약 → 이 hunk만 stage
  const line30 = modified.locator(".view-line").filter({ hasText: "v30 = 300" });
  await line30.hover();
  const lineBox = must(await line30.boundingBox(), "30번 줄 없음");
  const pillBox = must(await actions.boundingBox(), "알약 없음");
  // 지운 줄(20px) 바로 위: 알약 아래 끝 = 추가 줄 위 끝 − 지운 줄 한 줄
  expect(Math.abs(pillBox.y + pillBox.height - (lineBox.y - lineBox.height))).toBeLessThan(3);
  // 알약으로 비스듬히 옮겨 가도(문맥 줄을 지나도) 사라지지 않음
  await window.mouse.move(lineBox.x + 100, lineBox.y - lineBox.height - 10, { steps: 2 });
  await window.mouse.move(pillBox.x + pillBox.width / 2, pillBox.y + pillBox.height / 2, { steps: 3 });
  await expect(actions).toBeVisible();
  await actions.getByRole("button", { name: "이 변경 stage" }).click();
  await expect
    .poll(() => git(projectDir, "diff", "--cached"), { timeout: 5_000 })
    .toContain("+export const v30 = 300;");
  expect(git(projectDir, "diff", "--cached")).not.toContain("v5 = 500");
  // 부분 stage: 파일이 Staged·Changes 양쪽에
  await expect(window.getByRole("list", { name: "Staged" }).getByText("long.ts")).toBeVisible();
  await expect(changes.getByText("long.ts")).toBeVisible();

  // 5번 줄 hunk 되돌리기 (R3 확인)
  await modified.locator(".view-line").filter({ hasText: "v5 = 500" }).hover();
  await actions.getByRole("button", { name: "되돌리기" }).click();
  await window.getByRole("alertdialog").getByRole("button", { name: "되돌리기" }).click();
  await expect.poll(async () => readFile(file, "utf8"), { timeout: 5_000 }).toContain("export const v5 = 5;\n");
  expect(await readFile(file, "utf8")).toContain("export const v30 = 300;");
});

test("에디터 거터에 변경 표시, 클릭하면 이전 내용 펼침 (GT-13)", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  const file = join(projectDir, "src", "greet.ts");
  await writeFile(file, "export const greet = () => 'changed';\nexport const extra = 1;\n");
  await openProject(window);
  await window.getByRole("treeitem", { name: /src/ }).click();
  await window.getByRole("treeitem", { name: /greet\.ts/ }).click();
  const editor = window.locator("[data-component=EditorArea] .monaco-editor").first();
  // 1줄 → 2줄 교체는 한 hunk (수정 2줄)
  const marks = editor.locator(".bg-git-modified");
  await expect(marks).toHaveCount(2, { timeout: 10_000 });
  const modified = marks.first();

  await modified.click();
  const peek = editor.locator("[data-component=HunkPeek]");
  await expect(peek).toContainText("hello, ${name}");
  await modified.click();
  await expect(peek).toHaveCount(0);

  // 저장·외부 변경으로 인덱스와 같아지면 표시 사라짐
  git(projectDir, "add", "src/greet.ts");
  await expect(marks).toHaveCount(0, { timeout: 10_000 });
});

test("충돌 파일은 Merge Changes에, AI로 충돌 해결을 누르면 새 대화로 요청", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  const file = join(projectDir, "src", "greet.ts");
  git(projectDir, "switch", "-q", "-c", "feat/other");
  await writeFile(file, "export const greet = () => 'theirs';\n");
  git(projectDir, "commit", "-qam", "theirs");
  git(projectDir, "switch", "-q", "main");
  await writeFile(file, "export const greet = () => 'ours';\n");
  git(projectDir, "commit", "-qam", "ours");
  // 충돌로 끝나는 merge (종료 코드 1)
  expect(() => git(projectDir, "merge", "-q", "feat/other")).toThrow();

  await openGitPanel(window);
  const panel = window.locator("[data-component=GitPanel]");
  await expect(panel.getByText("Merge Changes (1)")).toBeVisible({ timeout: 10_000 });
  // 빈 섹션은 머리글도 숨김
  await expect(panel.getByText(/^Changes \(/)).toHaveCount(0);
  await expect(panel.getByRole("list", { name: "Merge Changes" })).toContainText("greet.ts");

  await panel.getByRole("button", { name: "AI로 충돌 해결" }).click();
  await expect(window.getByText("Git 병합 충돌이 난 파일 1개를 해결해 주세요.").first()).toBeVisible({
    timeout: 10_000,
  });
  await expect(window.getByText("src/greet.ts").first()).toBeVisible();

  // 해결됨으로 stage하면 Staged로 이동
  await writeFile(file, "export const greet = () => 'merged';\n");
  await panel.getByRole("button", { name: "모두 해결됨으로 stage" }).click();
  await expect(panel.getByText("Merge Changes (1)")).toHaveCount(0, { timeout: 10_000 });
  await expect(panel.getByText("Staged (1)")).toBeVisible();
});

test("pull: 원격의 새 커밋을 fast-forward로 받음 (GT-08)", async ({ window, projectDir }) => {
  const remote = makeRepo(projectDir);
  const other = `${projectDir}-other`;
  git(join(projectDir, ".."), "clone", "-q", remote, other);
  await writeFile(join(other, "pulled.txt"), "from remote\n");
  git(other, "add", ".");
  git(other, "commit", "-qm", "remote change");
  git(other, "push", "-q");

  await openGitPanel(window);
  const panel = window.locator("[data-component=GitPanel]");
  await panel.getByRole("button", { name: "풀", exact: true }).click();
  await expect(window.getByText("원격 변경을 받음")).toBeVisible({ timeout: 10_000 });
  expect(await readFile(join(projectDir, "pulled.txt"), "utf8")).toBe("from remote\n");
});

test("상태 바에 커서 줄의 마지막 커밋 작성자: 저장 전 변경 중에는 숨기고, 새 줄은 '커밋 전'", async ({
  window,
  projectDir,
}) => {
  makeRepo(projectDir);
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /greet\.ts/ }).click();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("hello", { timeout: 15_000 });
  const blame = window.locator("[data-component=BlameStatusItem]");
  await expect(blame).toHaveText("e2e", { timeout: 5_000 });

  await editor.click();
  await window.keyboard.press("Meta+End");
  await window.keyboard.type("\n// edited");
  await expect(blame).toHaveCount(0);

  await window.keyboard.press("Meta+s");
  await expect(blame).toHaveText("커밋 전", { timeout: 5_000 });
  await window.keyboard.press("Meta+ArrowUp");
  await expect(blame).toHaveText("e2e");
});

test("변경사항 트리 보기: 폴더 행으로 묶고 폴더 단위 stage (백로그 1)", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => 'tree';\n");
  await writeFile(join(projectDir, "README.md"), "# tree\n");
  await openGitPanel(window);
  const changes = window.getByRole("list", { name: "Changes" });
  await expect(changes.getByText("greet.ts")).toBeVisible({ timeout: 5_000 });

  await window.getByRole("button", { name: "트리로 보기" }).click();
  const dir = changes.locator("[data-component=GitDirRow]").filter({ hasText: "src" });
  await expect(dir).toBeVisible();
  // 접으면 폴더 안 파일이 사라지고 루트 파일은 남음 (포커스가 남으면 행 동작 버튼도 보여 이름을 정확히)
  await dir.getByRole("button", { name: "src", exact: true }).click();
  await expect(changes.getByText("greet.ts")).toHaveCount(0);
  await expect(changes.getByText("README.md")).toBeVisible();
  await dir.getByRole("button", { name: "src", exact: true }).click();
  await expect(changes.getByText("greet.ts")).toBeVisible();

  await dir.hover();
  await dir.getByRole("button", { name: "src 폴더 stage" }).click();
  await expect(window.getByRole("list", { name: "Staged" }).getByText("greet.ts")).toBeVisible();
  await expect(changes.getByText("README.md")).toBeVisible();
  await expect(changes.getByText("greet.ts")).toHaveCount(0);

  await window.getByRole("button", { name: "목록으로 보기" }).click();
  await expect(window.locator("[data-component=GitDirRow]")).toHaveCount(0);
});

// 키보드 포커스: 행 안쪽 액센트 링 (행이 content-visibility라 바깥 링은 잘림, DS 11.13)
test("Git 파일 행 키보드 포커스는 행 안쪽 링으로 보임", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  await writeFile(join(projectDir, "README.md"), "changed\n");
  await openProject(window);
  await window.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
  const name = window.locator("[data-component=GitPanel] li button[title='README.md']");
  await expect(name).toBeVisible({ timeout: 10_000 });
  await name.evaluate((el) => (el as HTMLElement).focus({ focusVisible: true } as FocusOptions));
  const row = name.locator("xpath=ancestor::li[1]");
  await expect(row).toHaveCSS("outline-style", "solid");
  await expect(row).toHaveCSS("outline-offset", "-2px");
});

// 상태 조회 실패: 원인 문구 + [다시 시도] 하나 (DS 13.1), 복구 뒤 다시 시도하면 목록을 불러옴
test("Git 상태를 못 불러오면 다시 시도로 복구", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  const index = join(projectDir, ".git", "index");
  await chmod(index, 0o000);
  await openProject(window);
  await window.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
  const panel = window.locator("[data-component=GitPanel]");
  await expect(panel.getByRole("alert")).toContainText("Git 상태를 불러오지 못했습니다.", { timeout: 10_000 });
  await chmod(index, 0o644);
  await panel.getByRole("button", { name: "다시 시도" }).click();
  await expect(panel.getByRole("alert")).toHaveCount(0, { timeout: 10_000 });
  // 원격과도 맞는 변경 없음 (목업 08-14): 확인된 끝 상태 — 초록 circle-check 빈 상태
  const cleanState = panel.locator("[data-component=GitClean]");
  await expect(cleanState).toContainText("변경 사항 없음");
  await expect(cleanState).toContainText("작업 트리가 마지막 커밋과 같습니다.");
  await expect(cleanState.locator("[data-icon]")).toHaveAttribute("data-icon", "resultSuccess");
});

test("키보드로 stage하면 다음 행의 stage로 포커스가 이어지고, 목록이 비면 커밋 메시지로", async ({
  window,
  projectDir,
}) => {
  makeRepo(projectDir);
  await writeFile(join(projectDir, "a.ts"), "a\n");
  await writeFile(join(projectDir, "b.ts"), "b\n");
  await openGitPanel(window);
  const changes = window.getByRole("list", { name: "Changes" });
  await expect(changes.getByText("b.ts")).toBeVisible({ timeout: 5_000 });
  // 행 → 변경 취소 → stage 순서 (VS Code와 같음)
  await changes.getByRole("button", { name: "a.ts", exact: true }).focus();
  await window.keyboard.press("Tab");
  await window.keyboard.press("Tab");
  await expect(window.getByRole("button", { name: "a.ts stage" })).toBeFocused();
  await window.keyboard.press("Enter");
  // 행이 Staged로 옮겨가도 포커스가 body로 사라지지 않고 다음 행의 같은 동작으로
  await expect(window.getByRole("button", { name: "b.ts stage" })).toBeFocused({ timeout: 5_000 });
  await window.keyboard.press("Enter");
  await expect(window.getByRole("textbox", { name: "커밋 메시지" })).toBeFocused({ timeout: 5_000 });
});

// 최근 커밋 (GT-10, 목업 08): 접힌 섹션, 펼치면 해시·제목·시각, 커밋하면 맨 위에 푸시 안 됨 표시와 함께
test("Git 패널 최근 커밋: 펼치면 목록, 새 커밋은 맨 위에 푸시 안 됨으로", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  await writeFile(join(projectDir, "second.ts"), "export {};\n");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "[chore] 두 번째");
  git(projectDir, "push", "-q");
  await openGitPanel(window);
  const panel = window.locator("[data-component=GitPanel]");
  const section = panel.getByRole("button", { name: "최근 커밋 (2)" });
  await expect(section).toBeVisible({ timeout: 10_000 });
  await section.click();
  const rows = panel.getByRole("list", { name: "최근 커밋" }).locator("[data-component=CommitRow]");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("[chore] 두 번째");
  await expect(rows.first()).toContainText("방금");
  await expect(rows.first()).not.toContainText("푸시 안 됨");

  await writeFile(join(projectDir, "third.ts"), "export {};\n");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "[feat] 세 번째");
  await expect(rows).toHaveCount(3, { timeout: 10_000 });
  await expect(rows.first()).toContainText("[feat] 세 번째");
  await expect(rows.first()).toContainText("푸시 안 됨");
  await expect(rows.nth(1)).not.toContainText("푸시 안 됨");

  // 키보드 (앱 목록 공통 키): ↓ 다음 커밋, ⏎로 펼치면 ↓가 그 커밋의 파일로, End 마지막
  await rows.first().focus();
  await window.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toBeFocused();
  await window.keyboard.press("Enter");
  const files = panel.locator("[data-component=CommitFileRow]");
  await expect(files.first()).toBeVisible();
  await window.keyboard.press("ArrowDown");
  await expect(files.first()).toBeFocused();
  await window.keyboard.press("End");
  await expect(rows.last()).toBeFocused();
});

// 최근 커밋 더 보기·우클릭 복사 (목업 08-16): 10개 뒤 "더 보기"로 10개씩, 우클릭 네이티브 메뉴로 해시·메시지 복사
test("최근 커밋: 끝에서 더 보기, 우클릭으로 해시 복사", async ({ app, window, projectDir }) => {
  makeRepo(projectDir);
  Array.from({ length: 12 }, (_, index) =>
    git(projectDir, "commit", "-q", "--allow-empty", "-m", `[chore] 빈 커밋 ${index + 1}`),
  );
  // 네이티브 메뉴는 Playwright로 누를 수 없어 popup을 가로채 항목을 기록하고 "해시 복사"를 고름
  await app.evaluate(({ Menu }) => {
    const build = Menu.buildFromTemplate.bind(Menu);
    Menu.buildFromTemplate = (template) => {
      const menu = build(template);
      menu.popup = (options) => {
        (globalThis as { menuLabels?: unknown }).menuLabels = menu.items.map((item) => item.label || "-");
        menu.items.find((item) => item.label === "해시 복사")?.click();
        options?.callback?.();
      };
      return menu;
    };
  });
  await openGitPanel(window);
  const panel = window.locator("[data-component=GitPanel]");
  await panel.getByRole("button", { name: "최근 커밋 (10)" }).click({ timeout: 10_000 });
  const rows = panel.getByRole("list", { name: "최근 커밋" }).locator("[data-component=CommitRow]");
  await expect(rows).toHaveCount(10);
  const more = panel.locator("[data-component=MoreCommits]");
  await more.click();
  // 첫 커밋 + 빈 커밋 12개 = 13: 다 왔으니 더 보기는 사라짐
  await expect(rows).toHaveCount(13);
  await expect(more).toHaveCount(0);
  // 버튼이 사라져도 포커스는 새로 온 첫 커밋으로 (문서로 빠지지 않음)
  await expect(rows.nth(10)).toBeFocused();

  await rows.first().click({ button: "right" });
  expect(await app.evaluate(() => (globalThis as { menuLabels?: unknown }).menuLabels)).toEqual([
    "해시 복사",
    "메시지 복사",
  ]);
  const head = git(projectDir, "rev-parse", "HEAD").trim();
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(head);
  await expect(window.getByText("커밋 해시 복사함")).toBeVisible();
});

// 브랜치 메뉴 (GT-09, 목업 08): 전환은 탐색기 브랜치 캡슐에서만, 커밋 안 한 변경이 겹치면 메뉴 안에 원인 + 다음 행동 (stash 안 함)
test("탐색기 브랜치 캡슐: 메뉴에서 전환, 겹치는 변경이 있으면 이유를 보이고 그대로 · Git 패널은 표시만", async ({
  window,
  projectDir,
}) => {
  makeRepo(projectDir);
  git(projectDir, "switch", "-q", "-c", "feat/other");
  await writeFile(join(projectDir, "README.md"), "# other\n");
  git(projectDir, "commit", "-qam", "other");
  git(projectDir, "switch", "-q", "main");
  await writeFile(join(projectDir, "README.md"), "# 로컬 수정\n");
  await openProject(window);
  const capsule = window.locator("[data-component=ExplorerPanel] [data-component=BranchCapsule]");
  await expect(capsule).toContainText("main", { timeout: 10_000 });
  await capsule.click();
  const list = window.getByRole("listbox", { name: "브랜치 목록" });
  await list.getByRole("option", { name: /feat\/other/ }).click();
  await expect(
    window.getByRole("alert").filter({ hasText: "커밋하지 않은 변경 사항이 전환 대상과 충돌합니다" }),
  ).toBeVisible({
    timeout: 10_000,
  });
  expect(git(projectDir, "rev-parse", "--abbrev-ref", "HEAD").trim()).toBe("main");

  // 변경을 되돌리면 전환됨 (원격 그룹도 보임)
  git(projectDir, "checkout", "--", "README.md");
  await expect(list.getByText("원격")).toBeVisible();
  await list.getByRole("option", { name: /feat\/other/ }).click();
  await expect(capsule).toContainText("feat/other", { timeout: 10_000 });
  await window.keyboard.press("Escape");

  // Git 패널 머리는 지금 브랜치 표시만 (메뉴 없음)
  await window.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
  await expect(window.locator("[data-component=GitBranchLabel]")).toContainText("feat/other");
  await expect(window.locator("[data-component=GitPanel] [data-component=BranchCapsule]")).toHaveCount(0);
});

// 최근 커밋 펼치기 (목업 08): 커밋을 누르면 변경 파일, 파일을 누르면 그 커밋의 diff (이전 ↔ 이 커밋, 읽기 전용)
test("최근 커밋을 펼쳐 변경 파일을 보고, 파일을 누르면 그 커밋의 diff 탭", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => '안녕';\n");
  git(projectDir, "commit", "-qam", "[feat] 인사 바꿈");
  const short = git(projectDir, "rev-parse", "--short", "HEAD").trim();
  // 커밋 뒤 작업 트리를 더 바꿔도 커밋 diff는 그 커밋 내용
  await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => '나중';\n");
  await openGitPanel(window);
  const panel = window.locator("[data-component=GitPanel]");
  await panel.getByRole("button", { name: /최근 커밋 \(2\)/ }).click();
  const row = panel.locator("[data-component=CommitRow]").filter({ hasText: "[feat] 인사 바꿈" });
  await row.click();
  await expect(row).toHaveAttribute("aria-expanded", "true");
  const file = panel.getByRole("list", { name: `${short} 변경 파일` }).locator("[data-component=CommitFileRow]");
  await expect(file).toHaveCount(1);
  await expect(file).toContainText("greet.ts");
  await expect(file.getByRole("img", { name: "수정됨" })).toHaveAttribute("data-badge", "M");
  await file.click();

  await expect(window.getByRole("tab", { name: new RegExp(`greet\\.ts \\(${short}\\)`) })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(window.locator("[data-component=DiffToolbar]")).toContainText(`커밋 ${short} · 이전 ↔ 이 커밋`);
  const diff = window.locator(".monaco-diff-editor").first();
  await expect(diff).toContainText("안녕", { timeout: 10_000 });
  await expect(diff).not.toContainText("나중");
});

// hunk 하나만 stage (GT-15, 목업 08): 거터 막대를 눌러 펼친 곳의 "이 변경 stage" — Claude의 여러 변경 중 일부만 커밋
test("거터 펼침에서 이 변경만 stage: 다른 변경은 Changes에 남음", async ({ window, projectDir }) => {
  const lines = Array.from({ length: 12 }, (_, index) => `export const v${index + 1} = ${index + 1};`);
  await writeFile(join(projectDir, "m.ts"), `${lines.join("\n")}\n`);
  makeRepo(projectDir);
  const changed = lines.map((line, index) =>
    index === 1 ? "export const v2 = 'first';" : index === 10 ? "export const v11 = 'second';" : line,
  );
  await writeFile(join(projectDir, "m.ts"), `${changed.join("\n")}\n`);
  await openProject(window);
  await window.getByRole("treeitem", { name: /m\.ts/ }).dblclick();
  const editor = window.locator("[data-component=EditorArea] .monaco-editor").first();
  const marks = editor.locator(".bg-git-modified");
  await expect(marks).toHaveCount(2, { timeout: 10_000 });
  await marks.first().click();
  const peek = editor.locator("[data-component=HunkPeek]");
  await expect(peek).toContainText("export const v2 = 2;");
  // 이전 줄은 지금 줄과 같은 열에서 시작 (거터 폭만큼 밀리지 않음)
  // 글자 위치는 상자가 아니라 글자 범위로 (여백은 상자 위치를 바꾸지 않음)
  const textLeft = (el: Element): number => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect().left;
  };
  const [oldX, lineX] = await Promise.all([
    peek.locator("div").first().evaluate(textLeft),
    editor.locator(".view-line").first().evaluate(textLeft),
  ]);
  expect(Math.abs(oldX - lineX)).toBeLessThanOrEqual(2);
  // 동작 줄은 오버레이 위젯 (뷰 존은 글자 층 아래라 눌리지 않음)
  await editor.locator("[data-component=HunkStage]").click();

  await expect(marks).toHaveCount(1, { timeout: 10_000 });
  const staged = git(projectDir, "diff", "--cached", "-U0", "--", "m.ts");
  expect(staged).toContain("'first'");
  expect(staged).not.toContain("'second'");
  await window.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
  await expect(window.getByRole("list", { name: "Staged" }).getByText("m.ts")).toBeVisible();
  await expect(window.getByRole("list", { name: "Changes" }).getByText("m.ts")).toBeVisible();
});

// hunk 되돌리기 (GT-15, 목업 08): 거터 펼침의 "되돌리기" → R3 확인(기본 포커스 취소) → 그 변경만 버림
test("거터 펼침에서 이 변경만 되돌리기: 확인 뒤 다른 변경은 남음", async ({ window, projectDir }) => {
  const lines = Array.from({ length: 12 }, (_, index) => `export const v${index + 1} = ${index + 1};`);
  await writeFile(join(projectDir, "m.ts"), `${lines.join("\n")}\n`);
  makeRepo(projectDir);
  const changed = lines.map((line, index) =>
    index === 1 ? "export const v2 = 'first';" : index === 10 ? "export const v11 = 'second';" : line,
  );
  await writeFile(join(projectDir, "m.ts"), `${changed.join("\n")}\n`);
  await openProject(window);
  await window.getByRole("treeitem", { name: /m\.ts/ }).dblclick();
  const editor = window.locator("[data-component=EditorArea] .monaco-editor").first();
  const marks = editor.locator(".bg-git-modified");
  await expect(marks).toHaveCount(2, { timeout: 10_000 });
  await marks.last().click();
  await editor.locator("[data-component=HunkRevert]").click();
  const dialog = window.getByRole("alertdialog", { name: "이 변경을 되돌릴까요?" });
  await expect(dialog).toContainText("m.ts 11줄의 변경을 버리고 stage된 내용으로 되돌립니다.");
  await expect(dialog.getByRole("button", { name: "취소" })).toBeFocused();
  await dialog.getByRole("button", { name: "되돌리기" }).click();

  await expect(marks).toHaveCount(1, { timeout: 10_000 });
  const text = await readFile(join(projectDir, "m.ts"), "utf8");
  expect(text).toContain("export const v11 = 11;");
  expect(text).toContain("'first'");
  await expect(editor).toContainText("export const v11 = 11;");
});

// 목업 08-04: 커밋 제목이 72자를 넘으면 넘은 부분만 물결 밑줄 + "첫 줄 80/72자" — 막지는 않음 (GitHub·git log 한 줄 보기가 자르는 곳)
test("커밋 제목 72자 초과: 넘은 부분만 밑줄과 글자 수, 줄이면 사라짐", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  await writeFile(join(projectDir, "new.ts"), "export {};\n");
  await openGitPanel(window);
  const input = window.getByRole("textbox", { name: "커밋 메시지" });
  const subject = "[feat] " + "가".repeat(73);
  await input.fill(`${subject}\n\n본문은 길어도 괜찮음`);
  const length = window.locator("[data-component=SubjectLength]");
  await expect(length).toContainText(`첫 줄 ${subject.length}/72자`);
  const over = window.locator("[data-component=SubjectOverflowMirror] [data-subject-over]");
  await expect(over).toHaveText(subject.slice(72));
  // 사본은 입력과 같은 글자·높이 (밑줄이 입력 글자 위치에 겹치도록)
  const [mirrorText, mirrorHeight, inputHeight] = await window.evaluate(() => [
    document.querySelector("[data-component=SubjectOverflowMirror]")?.textContent ?? "",
    (document.querySelector("[data-component=SubjectOverflowMirror]") as HTMLElement | null)?.clientHeight ?? 0,
    (document.querySelector("[data-component=CommitMessageInput]") as HTMLElement | null)?.clientHeight ?? 0,
  ]);
  expect(mirrorText).toBe(`${subject}\n\n본문은 길어도 괜찮음`);
  expect(Math.abs(Number(mirrorHeight) - Number(inputHeight))).toBeLessThan(1);

  await input.fill("[feat] 짧은 제목");
  await expect(length).toHaveCount(0);
  await expect(window.locator("[data-component=SubjectOverflowMirror]")).toHaveCount(0);
});

// 목업 08-06·CM-07: 커밋 방식 메뉴의 "Co-Authored-By 줄 추가" — 켜면 입력창에 흐린 미리보기, 커밋 끝에 그 줄,
// 설정에 기억 (다른 커밋 메시지 설정은 그대로)
test("Co-Authored-By 줄 추가: 메뉴로 켜면 미리보기, 커밋에 트레일러, 설정 유지", async ({
  window,
  projectDir,
  userData,
}) => {
  makeRepo(projectDir);
  await writeFile(join(projectDir, "new.ts"), "export {};\n");
  await openGitPanel(window);
  await window.getByRole("list", { name: "Changes" }).getByText("new.ts").hover();
  await window.getByRole("button", { name: "new.ts stage" }).click();
  await expect(window.getByRole("list", { name: "Staged" }).getByText("new.ts")).toBeVisible();
  const input = window.getByRole("textbox", { name: "커밋 메시지" });
  await input.fill("[feat] 함께 쓴 커밋");
  const preview = window.locator("[data-component=CoAuthorPreview]");
  await expect(preview).toHaveCount(0);

  await window.getByRole("button", { name: "커밋 방식 선택" }).click();
  await window.getByRole("menuitemcheckbox", { name: "Co-Authored-By 줄 추가" }).click();
  await expect(preview).toHaveText("Co-Authored-By: Claude <noreply@anthropic.com>");
  // 입력 내용에는 넣지 않음
  await expect(input).toHaveValue("[feat] 함께 쓴 커밋");
  // 저장소 설정에 저장 (목업 12-15), 같은 묶음의 규칙은 그대로
  await expect
    .poll(() => readFile(join(userData, "workspaces.json"), "utf8").catch(() => ""))
    .toContain('"coAuthor": true');
  expect(await readFile(join(userData, "workspaces.json"), "utf8")).toContain('"rules": "[타입] 한국어 제목"');

  await input.press("Meta+Enter");
  await expect(input).toHaveValue("", { timeout: 10_000 });
  expect(git(projectDir, "log", "-1", "--format=%B")).toContain(
    "[feat] 함께 쓴 커밋\n\nCo-Authored-By: Claude <noreply@anthropic.com>",
  );
});

// UX-AUDIT G1: 분할 메뉴의 방식은 이번 한 번만 — 기억하면 다음 버튼 클릭이 말없이 푸시가 됨
// 버튼 기본은 메뉴의 체크 항목 "버튼 기본을 커밋 & 푸시로"로만 바꿈 (G2 경로 B는 그다음부터 버튼 한 번)
// ⌘⏎는 늘 커밋만 (기본이 커밋 & 푸시여도 키로 푸시하지 않음 — 버튼에 단축키 표시도 뺌)
test("분할 메뉴의 '커밋 & 푸시'는 한 번만, 기본은 체크 항목으로, ⌘⏎는 늘 커밋만", async ({ window, projectDir }) => {
  const remote = makeRepo(projectDir);
  const commitWith = async (file: string, message: string): Promise<void> => {
    await writeFile(join(projectDir, file), `export const v = "${message}";\n`);
    await expect(window.getByRole("list", { name: "Changes" }).getByText(file)).toBeVisible({ timeout: 5_000 });
    await window.getByRole("button", { name: "모두 stage" }).click();
    await expect(window.getByRole("list", { name: "Staged" }).getByText(file)).toBeVisible();
    await window.getByRole("textbox", { name: "커밋 메시지" }).fill(message);
  };
  await openGitPanel(window);
  const primary = window.locator("[data-component=CommitSplitButton] > button").first();

  await commitWith("a.ts", "[feat] 첫 커밋");
  await window.getByRole("button", { name: "커밋 방식 선택" }).click();
  await window.getByRole("menuitem", { name: "커밋 & 푸시" }).click();
  await expect(window.locator("[data-component=Toast]").filter({ hasText: /커밋하고 푸시함/ })).toBeVisible({
    timeout: 10_000,
  });

  // 다음 변경: 버튼은 그대로 "커밋" (메뉴에서 고른 방식을 기억하지 않음)
  await commitWith("b.ts", "[feat] 두 번째");
  await expect(primary).toHaveText(/^커밋\s*⌘/);
  // 체크 항목으로만 기본이 바뀜: 버튼이 "커밋 & 푸시" (단축키 표시 없음)
  await window.getByRole("button", { name: "커밋 방식 선택" }).click();
  await window.getByRole("menuitemcheckbox", { name: "버튼 기본을 커밋 & 푸시로" }).click();
  await window.keyboard.press("Escape");
  await expect(primary).toHaveText("커밋 & 푸시");
  // ⌘⏎는 커밋만 — 원격에는 아직 없음
  await window.getByRole("textbox", { name: "커밋 메시지" }).press("Meta+Enter");
  await expect(window.getByRole("textbox", { name: "커밋 메시지" })).toHaveValue("", { timeout: 10_000 });
  expect(git(projectDir, "log", "-1", "--format=%s").trim()).toBe("[feat] 두 번째");
  expect(git(remote, "log", "-1", "--format=%s").trim()).toBe("[feat] 첫 커밋");

  // 버튼은 커밋 & 푸시
  await commitWith("c.ts", "[feat] 세 번째");
  await primary.click();
  await expect.poll(() => git(remote, "log", "-1", "--format=%s").trim(), { timeout: 10_000 }).toBe("[feat] 세 번째");

  // "커밋만"을 골라도 기본은 그대로, 체크를 풀어야 다시 커밋이 기본
  await commitWith("d.ts", "[feat] 네 번째");
  await window.getByRole("button", { name: "커밋 방식 선택" }).click();
  await window.getByRole("menuitem", { name: "커밋만" }).click();
  await commitWith("e.ts", "[feat] 다섯 번째");
  await expect(primary).toHaveText("커밋 & 푸시");
  await window.getByRole("button", { name: "커밋 방식 선택" }).click();
  await window.getByRole("menuitemcheckbox", { name: "버튼 기본을 커밋 & 푸시로" }).click();
  await window.keyboard.press("Escape");
  await expect(primary).toHaveText(/^커밋\s*⌘/);
});

// 목업 08-08: 커밋 hook이 실패하면 출력을 펼친 채, 경로:줄은 눌러서 편집기로, "Claude에게 보내기"로 출력을 입력창에 첨부
// (실패 → Claude가 고침 → 다시 커밋) — 커밋은 만들어지지 않고 메시지·stage는 유지
test("커밋 hook 실패: 출력 펼침·경로 링크·Claude에게 보내기", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  const hook = join(projectDir, ".git", "hooks", "pre-commit");
  await writeFile(
    hook,
    "#!/bin/sh\necho 'src/greet.ts:1:14 - error TS2322: 타입 오류' >&2\necho 'husky - pre-commit script failed (code 1)' >&2\nexit 1\n",
  );
  await chmod(hook, 0o755);
  await writeFile(join(projectDir, "new.ts"), "export {};\n");
  await openGitPanel(window);
  await window.getByRole("button", { name: "모두 stage" }).click();
  await expect(window.getByRole("list", { name: "Staged" }).getByText("new.ts")).toBeVisible();
  const input = window.getByRole("textbox", { name: "커밋 메시지" });
  await input.fill("[feat] hook에 막힐 커밋");
  await input.press("Meta+Enter");

  const notice = window.locator("[data-component=CommitErrorNotice]");
  await expect(notice).toContainText("커밋 hook이 실패해 커밋되지 않았습니다", { timeout: 10_000 });
  // 첫 실패에 출력이 펼쳐져 있음
  const output = notice.locator("[data-component=GitNoticeOutput]");
  await expect(output).toBeVisible();
  await expect(output).toContainText("husky - pre-commit script failed");
  // 메시지는 그대로, 커밋은 없음
  await expect(input).toHaveValue("[feat] hook에 막힐 커밋");
  expect(git(projectDir, "log", "--oneline").trim().split("\n")).toHaveLength(1);

  // 경로:줄 → 편집기 그 줄
  await output.getByRole("button", { name: "src/greet.ts:1:14" }).click();
  await expect(window.getByRole("tab", { name: /greet\.ts/ })).toHaveAttribute("aria-selected", "true");

  // Claude에게 보내기 → 입력창에 hook 출력 첨부 (보내지는 않음)
  await notice.getByRole("button", { name: "Claude에게 보내기" }).click();
  const card = window.locator("[data-component=Composer] [data-component=AttachmentCard]");
  await expect(card).toContainText("커밋 hook 출력 · 2줄");
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toBeFocused();
});

// 목업 08-11: 푸시가 거부되면(원격에 내게 없는 커밋 — 양쪽이 갈라짐) 원인 + "터미널에서 합치기": 터미널에 git pull --rebase를
// 입력해 두고 실행은 사용자가 ⏎로 (충돌을 보며 처리). force push는 어디에도 없음
test("푸시 거부: 원인과 '터미널에서 합치기'(명령만 입력해 둠)", async ({ window, projectDir }) => {
  const remote = makeRepo(projectDir);
  // 다른 곳에서 먼저 푸시 (원격이 앞섬)
  const other = `${projectDir}-other`;
  git(join(projectDir, ".."), "clone", "-q", remote, other);
  await writeFile(join(other, "theirs.ts"), "export {};\n");
  git(other, "add", ".");
  git(other, "commit", "-qm", "theirs");
  git(other, "push", "-q");

  await writeFile(join(projectDir, "mine.ts"), "export {};\n");
  await openGitPanel(window);
  await window.getByRole("button", { name: "모두 stage" }).click();
  await expect(window.getByRole("list", { name: "Staged" }).getByText("mine.ts")).toBeVisible();
  await window.getByRole("textbox", { name: "커밋 메시지" }).fill("[feat] 내 커밋");
  await window.getByRole("button", { name: "커밋 방식 선택" }).click();
  await window.getByRole("menuitem", { name: "커밋 & 푸시" }).click();

  const notice = window.locator("[data-component=PushErrorNotice]");
  await expect(notice).toContainText("푸시가 거부되었습니다", { timeout: 15_000 });
  await expect(notice.getByRole("button", { name: /force|강제/ })).toHaveCount(0);
  await notice.getByRole("button", { name: "터미널에서 합치기" }).click();
  const screen = window.locator("[data-component=TerminalPanel] .xterm-rows").first();
  await expect(screen).toContainText("git pull --rebase", { timeout: 10_000 });
  // 입력만 해 두고 실행하지 않음 (원격 커밋을 아직 받지 않음)
  await window.waitForTimeout(800);
  expect(git(projectDir, "log", "--oneline").includes("theirs")).toBe(false);
});

// 목업 08-02 키보드: ↑↓ 행 사이 · Space stage 토글(diff를 열지 않음) · ⌘⌫ 변경 취소(확인), stage하면 같은 목록 다음 행으로
test("Git 행에서 ↑↓로 옮기고 Space로 stage·unstage, ⌘⌫로 변경 취소 확인", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => 'hi';\n");
  await writeFile(join(projectDir, "README.md"), "# 바뀜\n");
  await openGitPanel(window);
  const changes = window.getByRole("list", { name: "Changes" });
  const staged = window.getByRole("list", { name: "Staged" });
  const row = (list: typeof changes, name: RegExp) => list.locator("[data-git-row]").filter({ hasText: name });
  await expect(row(changes, /greet\.ts/)).toBeVisible({ timeout: 5_000 });
  await expect(row(changes, /greet\.ts/)).toHaveAttribute("aria-keyshortcuts", "Space Meta+Backspace");

  // 첫 행에서 ↓ → 둘째 행 (행 순서: README.md · greet.ts)
  await row(changes, /README\.md/).focus();
  await window.keyboard.press("ArrowDown");
  await expect(row(changes, /greet\.ts/)).toBeFocused();
  // Space: stage — diff 탭은 열리지 않고, 포커스는 같은 목록의 남은 행으로
  await window.keyboard.press("Space");
  await expect(row(staged, /greet\.ts/)).toBeVisible();
  await expect(row(changes, /README\.md/)).toBeFocused();
  await expect(window.getByRole("tablist", { name: "열린 파일" })).toHaveCount(0);

  // Staged 행에서 Space: unstage
  await row(staged, /greet\.ts/).focus();
  await window.keyboard.press("Space");
  await expect(row(changes, /greet\.ts/)).toBeVisible();

  // ⌘⌫: 변경 취소 확인 (취소)
  await row(changes, /README\.md/).focus();
  await window.keyboard.press("Meta+Backspace");
  const dialog = window.getByRole("alertdialog");
  await expect(dialog).toContainText("되돌릴까요");
  await dialog.getByRole("button", { name: "취소", exact: true }).click();
  await expect(row(changes, /README\.md/)).toBeVisible();
});

// 파일 행 줄 수: Changes는 작업 트리(새 파일 포함), Staged는 stage한 만큼 — stage하면 행과 함께 옮겨 감
test("Git 행에 추가·삭제 줄 수, stage하면 Staged 쪽 줄 수로", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  await writeFile(join(projectDir, "new.ts"), "a\nb\nc\n");
  await writeFile(join(projectDir, "README.md"), "# 바뀜\n");
  await openGitPanel(window);
  const changes = window.getByRole("list", { name: "Changes" });
  const stat = (list: typeof changes, name: RegExp) =>
    list.getByRole("listitem").filter({ hasText: name }).locator("[data-component=GitLineStat]");
  await expect(stat(changes, /new\.ts/)).toHaveText("+3", { timeout: 5_000 });
  await expect(stat(changes, /README\.md/)).toHaveText(/^\+1−\d+$/);

  // stage 버튼은 hover 때만 보여 키보드로 (Space = stage)
  await changes
    .locator("[data-git-row]")
    .filter({ hasText: /new\.ts/ })
    .focus();
  await window.keyboard.press("Space");
  await expect(stat(window.getByRole("list", { name: "Staged" }), /new\.ts/)).toHaveText("+3");
});
