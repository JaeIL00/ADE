import { execFileSync } from "node:child_process";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ElectronApplication, Locator, Page } from "@playwright/test";
import { closeApp, expect, fillScreen, launchApp, openProject, test as base } from "./fixtures/app.mts";

// 작업 계획표 (목업 24): 계획 만들기 → 단계 채팅 · 작업 맥락 · Claude 제안 → 검증 · PR 시트 · 리뷰 · 병합 시트

// 캡처는 목업 프레임 이름으로
const SCREENS = join(import.meta.dirname, "..", ".superpowers", "sdd", "2026-11-27-ade-task-plan-impl", "screens");

// 가짜 gh: 열린 PR 없음 (PR 시트는 만들기 모드)
const FAKE_GH = `#!/bin/sh
echo "no pull requests found for branch" >&2
exit 1
`;

// 실패 검사는 출력 끝부분을 남김 ([출력 보기])
const CHECKS = ["true", "echo e2e-check-tail && false"];

const test = base.extend<{ binDir: string }>({
  binDir: async ({}, use) => {
    const dir = await mkdtemp(join(tmpdir(), "ade-e2e-bin-"));
    await writeFile(join(dir, "gh"), FAKE_GH);
    await chmod(join(dir, "gh"), 0o755);
    await use(dir);
    await rm(dir, { recursive: true, force: true });
  },
  app: async ({ userData, binDir }, use, testInfo) => {
    const app = await launchApp(userData, testInfo.outputPath("main.log"), { ADE_E2E_BIN_DIR: binDir });
    await use(app);
    await closeApp(app, testInfo);
  },
});

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=e2e@t", "-c", "user.name=e2e", ...args], {
    cwd,
    encoding: "utf8",
  });

// GitHub 원격(호스트 판별용, 푸시는 로컬 bare)이 있는 저장소
const makeGithubRepo = (projectDir: string): void => {
  const bare = `${projectDir}-remote.git`;
  git(join(projectDir, ".."), "init", "-q", "--bare", "-b", "main", bare);
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  git(projectDir, "remote", "add", "origin", "https://github.com/e2e/repo.git");
  git(projectDir, "remote", "set-url", "--push", "origin", bare);
  git(projectDir, "push", "-q", "-u", "origin", "main");
};

// 들어가 있는 작업 공간의 화면 틀
const entered = (window: Page): Locator => window.locator("[data-workspace-scope][data-entered]");

type Spike = {
  readonly hub: {
    readonly snapshotOf: (windowId: number) => { readonly items: readonly { id: string; path: string }[] };
    readonly refresh: (windowId: number) => Promise<void>;
    readonly enter: (windowId: number, id: string) => boolean;
  };
  readonly windows: { readonly windows: () => readonly { readonly webContents: { readonly id: number } }[] };
};

// 밖에서 만든 worktree를 목록에 반영하고 들어감 (작업 공간 병합 길이 생김)
const enterWorktree = async (app: ElectronApplication, window: Page, suffix: string): Promise<void> => {
  await expect
    .poll(
      () =>
        app.evaluate(async (_electron, tail) => {
          const spike = (globalThis as unknown as { __adeWorkspaces: Spike }).__adeWorkspaces;
          const windowId = spike.windows.windows()[0]?.webContents.id ?? 0;
          await spike.hub.refresh(windowId);
          const item = spike.hub.snapshotOf(windowId).items.find((candidate) => candidate.path.endsWith(tail));
          return item ? spike.hub.enter(windowId, item.id) : false;
        }, suffix),
      { timeout: 20_000 },
    )
    .toBe(true);
  await expect(entered(window)).not.toHaveAttribute("data-workspace-scope", "main");
  await entered(window).locator("[data-component=AppShell]").waitFor({ timeout: 30_000 });
};

// 시트가 내려오는 중에 찍히지 않게 애니메이션은 끝 상태로
const capture = async (window: Page, name: string): Promise<void> => {
  await window.screenshot({ path: join(SCREENS, `${name}.png`), animations: "disabled" });
};

test("작업 계획표: 계획 만들기부터 단계 채팅 · 검증 · PR 시트 · 리뷰 · 병합 시트까지", async ({
  app,
  window,
  projectDir,
  userData,
}) => {
  test.setTimeout(180_000);
  makeGithubRepo(projectDir);
  git(projectDir, "worktree", "add", "-q", "-b", "feat/plan", join(userData, "wt-plan"));
  await openProject(window);
  await fillScreen(app);
  // 검사 명령: 설정 화면과 같은 repoSettings.update
  await window.evaluate(
    async ({ repo, commands }) => {
      const ade = (globalThis as unknown as { ade: { invoke: (cmd: string, input: unknown) => Promise<unknown> } }).ade;
      await ade.invoke("repoSettings.update", { repo, patch: { checkCommands: commands } });
    },
    { repo: projectDir, commands: CHECKS },
  );
  await enterWorktree(app, window, "/wt-plan");
  const scope = entered(window);
  const input = scope.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 15_000 });

  // 계획 없음: 헤더에 [계획 만들기]만 (계획 줄 없음)
  const header = scope.locator("[data-component=ChatHeader]");
  await expect(header.getByRole("button", { name: "계획 만들기" })).toBeVisible();
  await expect(scope.locator("[data-component=PlanLine]")).toHaveCount(0);

  // 계획 만들기: 목표 → 가짜 Claude 초안 (단계 3개 · 확정 사항) → [이대로 시작]
  await header.getByRole("button", { name: "계획 만들기" }).click();
  const editor = scope.locator("[data-component=PlanEditor]");
  await editor.getByRole("textbox", { name: "목표" }).fill("로그인 절차 정리");
  await editor.getByRole("button", { name: "단계 초안 받기" }).click();
  await expect(editor.getByRole("textbox", { name: "1단계 이름" })).toHaveValue("절차 조사", { timeout: 15_000 });
  await expect(editor.getByRole("textbox", { name: "3단계 이름" })).toHaveValue("테스트");
  await expect(editor.getByRole("textbox", { name: "확정 사항" })).toHaveValue("커밋 금지");
  await editor.getByRole("button", { name: "이대로 시작" }).click();

  // 접힌 계획 줄 (24-04): 목표 · 지금 단계, 헤더 [계획 만들기]는 사라짐
  const line = scope.locator("[data-component=PlanLine]");
  await expect(line).toContainText("로그인 절차 정리");
  await expect(line).toContainText("1/3 절차 조사");
  await expect(header.getByRole("button", { name: "계획 만들기" })).toHaveCount(0);
  await capture(window, "24-04-plan-line");

  // 펼친 계획표 (24-05)
  await line.getByRole("button", { expanded: false }).first().click();
  const sheet = scope.locator("[data-component=PlanFrame]");
  await expect(sheet.getByRole("list", { name: "단계" })).toContainText("절차 조사");
  await expect(sheet).toContainText("커밋 금지");
  await capture(window, "24-05-plan-table");

  // [이 단계로 새 채팅] → 새 탭, 첫 메시지 위에 접힌 "작업 맥락" (24-08)
  await sheet.getByRole("button", { name: "이 단계로 새 채팅" }).first().click();
  await expect(scope.getByRole("tablist", { name: "대화 탭" }).getByRole("tab")).toHaveCount(2, { timeout: 15_000 });
  const stepInput = scope.getByRole("textbox", { name: "메시지 입력" });
  await expect(stepInput).toBeEnabled({ timeout: 15_000 });
  await stepInput.fill("단계 마침 확인: 절차를 조사해 줘");
  await stepInput.press("Enter");
  const chat = scope.locator("[data-component=ChatPanel]:visible");
  const brief = chat.locator("[data-component=AutoRequestBlock]").filter({ hasText: "작업 맥락" });
  await expect(brief).toBeVisible({ timeout: 15_000 });
  await expect(chat).toContainText("절차를 조사했어요.", { timeout: 15_000 });
  await capture(window, "24-08-context-block");

  // Claude 제안 (24-06): 답의 ade-step 블록 → 계획표 제안 행, 접은 줄에는 "Claude 제안 1"
  await expect(sheet).toContainText("Claude 제안: 끝난 것 같아요 · 조사 끝", { timeout: 15_000 });
  await sheet.getByRole("button", { name: "계획표 접기" }).click();
  await expect(line.getByText("Claude 제안 1")).toBeVisible();
  await capture(window, "24-06-suggestion");

  // [끝으로] → 1단계 끝, 다음 단계가 지금 단계
  await line.getByRole("button", { expanded: false }).first().click();
  await sheet.getByRole("button", { name: "끝으로" }).click();
  await expect(sheet.getByRole("button", { name: "1단계 상태: 끝" })).toBeVisible();

  // 검증 행 (24-09): Host가 검사를 돌림 → 하나 통과 하나 실패, [출력 보기]로 출력 끝부분
  const verify = sheet.locator("[data-component=PlanVerifyRow]");
  await verify.getByRole("button", { name: "검사 돌리기" }).click();
  const checks = verify.getByRole("list", { name: "검사 명령" }).getByRole("listitem");
  await expect(checks.nth(0)).toContainText("통과", { timeout: 15_000 });
  await expect(checks.nth(1)).toContainText("실패");
  await checks.nth(1).getByRole("button", { name: "출력 보기" }).click();
  await expect(checks.nth(1).locator("pre")).toContainText("e2e-check-tail");
  await capture(window, "24-09-verify-row");

  // PR 시트 (24-10c): 계획에서 PR 본문에 넣을 것 (만들지 않고 닫음)
  await sheet.getByRole("button", { name: "PR 만들기" }).click();
  const preview = window.locator("[data-component=PlanPrPreview]");
  await expect(preview).toBeVisible({ timeout: 15_000 });
  await expect(preview).toContainText("로그인 절차 정리");
  await expect(preview).toContainText("절차 조사: 조사 끝");
  await expect(preview).toContainText("커밋 금지");
  await expect(preview).toContainText("실패");
  await capture(window, "24-10c-pr-sheet");
  await window.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);

  // 리뷰 행 (24-11): 원격 PR이 없어 기준 대비 직접 리뷰 한 턴 → 지적 판정 (중요·보통 = 고치기)
  const review = sheet.locator("[data-component=PlanReviewRow]");
  await review.getByRole("button", { name: "코드 리뷰" }).click();
  await expect(review.getByRole("button", { name: "고칠 것 2개 보내기" })).toBeVisible({ timeout: 20_000 });

  // 병합 시트 (24-12): 막힌 사실이 맨 위, 사유를 쓰면 [사유 쓰고 병합]
  await sheet.getByRole("button", { name: "병합…" }).click();
  const merge = window.locator("[data-component=MergeSheet]");
  await expect(merge.locator(":scope > *").first()).toContainText("검사 실패: echo e2e-check-tail && false");
  const bypass = window.getByRole("button", { name: "사유 쓰고 병합" });
  await expect(bypass).toBeDisabled();
  await merge.getByRole("textbox").fill("e2e 확인용");
  await expect(bypass).toBeEnabled();
  await capture(window, "24-12-merge-sheet");
});

// 계획 밖 채팅: Git 패널 [PR 만들기]는 지금처럼 새 대화에서 PR 요청 (계획 미리보기 없음)
test("계획 밖: Git [PR 만들기]는 새 대화에서 PR 요청, 시트에 계획 미리보기 없음", async ({ window, projectDir }) => {
  makeGithubRepo(projectDir);
  git(projectDir, "switch", "-q", "-c", "feat/greet");
  git(projectDir, "commit", "-q", "--allow-empty", "-m", "[feat] 인사 문구 변경");
  git(projectDir, "push", "-q", "-u", "origin", "feat/greet");
  await openProject(window);
  await window.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
  const area = window.locator("[data-component=PullRequestArea]");
  await expect(area.locator("[data-component=PullRequestNone]")).toBeVisible({ timeout: 10_000 });
  await area.getByRole("button", { name: "PR 만들기" }).click();

  const submit = window.getByRole("button", { name: "새 대화에서 PR 만들기 요청" });
  await expect(submit).toBeEnabled({ timeout: 10_000 });
  await expect(window.locator("[data-component=PlanPrPreview]")).toHaveCount(0);
  await submit.click();
  await expect(window.getByText("GitHub PR을 만들어 주세요.").first()).toBeVisible({ timeout: 10_000 });
  await expect(window.locator("[data-component=PlanLine]")).toHaveCount(0);
});
