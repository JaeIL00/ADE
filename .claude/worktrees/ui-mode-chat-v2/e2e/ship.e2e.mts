import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, openProject, test } from "./fixtures/app.mts";

// 커밋·푸시·PR 정보는 변경 사항(Git) 패널에서만 — 대화창에는 진행 줄·Git 표식·커밋 상태를 그리지 않음

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=e2e@t", "-c", "user.name=e2e", ...args], {
    cwd,
    encoding: "utf8",
  });

// 원격이 있는 저장소에서 작업 브랜치
const makeRepo = (projectDir: string): void => {
  const remote = `${projectDir}-remote.git`;
  git(join(projectDir, ".."), "init", "-q", "--bare", "-b", "main", remote);
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  git(projectDir, "remote", "add", "origin", remote);
  git(projectDir, "push", "-q", "-u", "origin", "main");
  git(projectDir, "switch", "-q", "-c", "feat/ship");
};

const send = async (window: Page, text: string): Promise<void> => {
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await input.fill(text);
  await input.press("Enter");
};

test("Git 패널에서 커밋해도 대화창에는 커밋 표식·진행 줄 없음", async ({ window, projectDir }) => {
  makeRepo(projectDir);
  await openProject(window);
  await send(window, "안녕");
  await expect(window.getByText("받은 메시지: 안녕").first()).toBeVisible({ timeout: 10_000 });
  await writeFile(join(projectDir, "src", "greet.ts"), "export const greet = () => 'ship';\n");

  await window.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
  await window.getByRole("button", { name: "모두 stage" }).click({ timeout: 5_000 });
  await window.getByRole("textbox", { name: "커밋 메시지" }).fill("[feat] 대화 표식 없음");
  await window.getByRole("button", { name: /^커밋( ⌘⏎)?$/ }).click();
  await expect(window.locator("[data-component=Toast]").filter({ hasText: /커밋함 · [0-9a-f]{7}/ })).toBeVisible({
    timeout: 10_000,
  });

  await expect(window.locator("[data-component=ChatScroll]")).not.toContainText("[feat] 대화 표식 없음");
  await expect(window.locator("[data-component=ShipBar]")).toHaveCount(0);
});

// UX-AUDIT G3: 다 커밋한 턴에 [모두 stage]·[이 턴 되돌리기]가 남아 있었음 — 할 일이 없는 버튼을 숨기고 행은 파일을 엶
test("턴 요약: 이 턴 파일을 다 커밋하면 [커밋…]·[모두 stage]·[이 턴 되돌리기]를 숨김 (커밋 상태 문구는 없음)", async ({
  window,
  projectDir,
}) => {
  makeRepo(projectDir);
  await openProject(window);
  await send(window, "파일 만들기");
  const summary = window.locator("[data-component=TurnChangeSummary]").first();
  const commit = summary.getByRole("button", { name: "커밋…" });
  await expect(commit).toBeVisible({ timeout: 15_000 });
  await expect(summary.getByRole("button", { name: "모두 stage" })).toBeVisible();
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "턴 커밋");
  await expect(commit).toHaveCount(0, { timeout: 10_000 });
  await expect(summary.getByRole("button", { name: "모두 stage" })).toBeHidden();
  await expect(summary.getByRole("button", { name: "이 턴 되돌리기" })).toBeHidden();
  await expect(summary.getByRole("button", { name: "모두 검토" })).toBeHidden();
  await expect(summary).not.toContainText("커밋됨");
});
