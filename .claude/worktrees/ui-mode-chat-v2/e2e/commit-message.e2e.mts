import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, openProject, runMenuCommand, test } from "./fixtures/app.mts";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=e2e@t", "-c", "user.name=e2e", ...args], {
    cwd,
    encoding: "utf8",
  });

// 커밋 메시지 AI 생성: staged 없으면 바뀐 파일 전체, 있으면 staged만 → 입력창에 채움, 자동 커밋 안 함 (M4-05, CM-01·06)
test("staged가 없으면 바뀐 파일 전체로, 있으면 staged 파일만으로 메시지를 채우고 커밋은 하지 않음", async ({
  window,
  projectDir,
}) => {
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "[chore] 시작");
  await writeFile(join(projectDir, "README.md"), "# 바뀜\n");
  await writeFile(join(projectDir, "new.md"), "새 파일\n");

  await openProject(window);
  await window.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
  const panel = window.locator("[data-component=GitPanel]");
  await expect(panel.getByText("Changes (2)")).toBeVisible({ timeout: 10_000 });
  // 원격이 없는 저장소: 반드시 실패하는 "브랜치 게시"·"커밋 & 푸시"를 보이지 않음
  await expect(panel.locator("[data-component=GitSyncButton]")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "커밋 방식 선택" })).toHaveCount(0);

  const input = panel.locator("[data-component=CommitMessageInput]");
  await panel.getByRole("button", { name: "AI로 메시지 생성" }).click();
  await expect(input).toHaveValue("[feat] 가짜 커밋 메시지 (파일 2개)\n\n가짜 본문", { timeout: 10_000 });
  // 생성은 stage하지 않음
  await expect(panel.getByText("Changes (2)")).toBeVisible();

  git(projectDir, "add", "README.md");
  await expect(panel.getByText("Staged (1)")).toBeVisible({ timeout: 10_000 });
  await panel.getByRole("button", { name: "AI로 메시지 다시 생성" }).click();
  await expect(input).toHaveValue("[feat] 가짜 커밋 메시지 (파일 1개)\n\n가짜 본문", { timeout: 10_000 });
  // 생성 뒤 되돌리기로 이전 내용(빈 입력) 복원
  await panel.getByRole("button", { name: "생성 전 메시지로 되돌리기" }).click();
  await expect(input).toHaveValue("");
  expect(git(projectDir, "log", "--oneline").trim().split("\n")).toHaveLength(1);
});

// 바뀐 파일이 없으면 생성할 것도 stage할 것도 없음: 생성 칩을 끄고 이유를 보임 ("stage하세요" 안내는 틀린 말)
test("변경이 없으면 메시지 생성을 끄고 이유를 보이며, 파일이 바뀌면 다시 켬", async ({ window, projectDir }) => {
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "[chore] 시작");

  await openProject(window);
  await window.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
  const panel = window.locator("[data-component=GitPanel]");
  await expect(panel.locator("[data-component=GitClean]")).toContainText("변경 사항 없음", { timeout: 10_000 });
  const generate = panel.getByRole("button", { name: "AI로 메시지 생성" });
  await expect(generate).toBeDisabled();
  await expect(panel.locator("[data-component=CommitInputTools]")).toHaveAttribute(
    "title",
    "커밋할 변경 사항이 없습니다.",
  );
  // 메시지를 써도 stage 안내 대신 같은 이유
  await panel.locator("[data-component=CommitMessageInput]").fill("[docs] 고침");
  await expect(panel.getByText("커밋할 파일을 먼저 stage하세요.")).toHaveCount(0);
  await expect(panel.locator("[data-component=CommitSplitButton]")).toHaveAttribute(
    "title",
    "커밋할 변경 사항이 없습니다.",
  );

  await writeFile(join(projectDir, "README.md"), "# 바뀜\n");
  await expect(panel.getByText("Changes (1)")).toBeVisible({ timeout: 10_000 });
  await expect(generate).toBeEnabled();
  await expect(panel.locator("[data-component=CommitInputTools]")).not.toHaveAttribute("title", /.+/);
});

// 목업 08-17: diff가 한도(5만 자)를 넘으면 파일별 앞부분만 보내 생성 — 일부만 보고 썼다는 것을 숨기지 않음 (P5)
test("큰 diff로 생성하면 일부만 보고 썼다고 알리고, 커밋하면 안내가 사라짐", async ({ window, projectDir }) => {
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "[chore] 시작");
  const big = Array.from({ length: 1_500 }, (_, index) => `export const line${index} = "${"x".repeat(30)}";`).join(
    "\n",
  );
  await writeFile(join(projectDir, "big.ts"), `${big}\n`);
  git(projectDir, "add", "big.ts");

  await openProject(window);
  await window.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
  const panel = window.locator("[data-component=GitPanel]");
  await expect(panel.getByText("Staged (1)")).toBeVisible({ timeout: 10_000 });
  await panel.getByRole("button", { name: "AI로 메시지 생성" }).click();
  const input = panel.locator("[data-component=CommitMessageInput]");
  await expect(input).toHaveValue(/가짜 커밋 메시지/, { timeout: 10_000 });
  const hint = panel.locator("[data-component=StageFirstPopover][data-hint=summarized]");
  await expect(hint).toHaveText(
    /^diff가 커서\(\d+(\.\d)?만 자\) 파일별 앞부분만 보고 썼습니다\. 빠진 변경이 없는지 확인하세요\.$/,
  );

  // 안내가 있어도 바로 커밋할 수 있음 (확인을 권할 뿐 막지 않음)
  await expect(panel.locator("[data-component=CommitSplitButton]").getByRole("button").first()).toBeEnabled();
  await input.press("Meta+Enter");
  await expect(hint).toHaveCount(0, { timeout: 10_000 });
});

// 키보드만으로 커밋: ⌘K "AI로 커밋 메시지 생성" → Git 패널·메시지 입력에 포커스·생성, "커밋…" → 입력에 포커스 (⌘⏎로 커밋)
test("⌘K 'AI로 커밋 메시지 생성'·'커밋…': Git 패널을 열고 메시지 입력으로, 생성까지", async ({
  app,
  window,
  projectDir,
}) => {
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "[chore] 시작");
  await writeFile(join(projectDir, "README.md"), "# 키보드\n");
  git(projectDir, "add", "README.md");
  await openProject(window);
  const search = window.locator("[data-component=CommandPalette]").getByRole("combobox", { name: "팔레트 검색" });

  await runMenuCommand(app, "palette.open");
  await search.fill("> AI로 커밋");
  await search.press("Enter");
  const panel = window.locator("[data-component=GitPanel]");
  const input = panel.locator("[data-component=CommitMessageInput]");
  await expect(input).toHaveValue("[feat] 가짜 커밋 메시지 (파일 1개)\n\n가짜 본문", { timeout: 10_000 });
  await expect(input).toBeFocused();

  // 다른 곳에 있다가 "커밋…"으로 다시 메시지 입력에
  await window.getByRole("textbox", { name: "메시지 입력" }).focus();
  await runMenuCommand(app, "palette.open");
  await search.fill("> 커밋…");
  await search.press("Enter");
  await expect(input).toBeFocused();
  await input.press("Meta+Enter");
  await expect(window.locator("[data-component=Toast]").filter({ hasText: /커밋함 · [0-9a-f]{7}/ })).toBeVisible({
    timeout: 10_000,
  });
});
