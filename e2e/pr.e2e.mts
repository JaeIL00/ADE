import { execFileSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Page } from "@playwright/test";
import { closeApp, expect, launchApp, openProject, runMenuCommand, test as base } from "./fixtures/app.mts";

// 시나리오 E (PRD 4.2): 실제 GitHub 로그인·네트워크 없이 가짜 gh로 PR 영역을 확인
// 가짜 gh는 같은 폴더의 mode 파일(none·found·pending·unauth·fail)에 따라 답하고, 받은 인자를 calls.log에 남김
const FAKE_GH = `#!/bin/sh
dir="$(cd "$(dirname "$0")" && pwd)"
echo "$@" >> "$dir/calls.log"
mode="$(cat "$dir/mode" 2>/dev/null || echo none)"
case "$mode" in
  found) cat "$dir/pr.json" ;;
  pending) cat "$dir/pr-pending.json" ;;
  failed) cat "$dir/pr-failed.json" ;;
  merged) cat "$dir/pr-merged.json" ;;
  unauth) echo "To get started with GitHub CLI, please run:  gh auth login" >&2; exit 4 ;;
  fail) echo "error connecting to api.github.com" >&2; exit 1 ;;
  *) echo "no pull requests found for branch \\"feat/greet\\"" >&2; exit 1 ;;
esac
`;

const PR_JSON = {
  number: 42,
  title: "[feat] 인사 문구 변경",
  state: "OPEN",
  isDraft: false,
  url: "https://github.com/e2e/repo/pull/42",
  statusCheckRollup: [
    { __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "SUCCESS" },
    { __typename: "CheckRun", name: "lint", status: "COMPLETED", conclusion: "SUCCESS" },
  ],
  reviewDecision: "REVIEW_REQUIRED",
};

type PrFixtures = { binDir: string };

// 가짜 gh 폴더를 Host PATH 맨 앞에 두고 앱 실행 (e2e 빌드의 ADE_E2E_BIN_DIR)
const test = base.extend<PrFixtures>({
  binDir: async ({}, use) => {
    const dir = await mkdtemp(join(tmpdir(), "ade-e2e-bin-"));
    await writeFile(join(dir, "gh"), FAKE_GH);
    await chmod(join(dir, "gh"), 0o755);
    await writeFile(join(dir, "pr.json"), JSON.stringify(PR_JSON));
    // 체크 하나가 아직 도는 PR (목업 16-05)
    await writeFile(
      join(dir, "pr-pending.json"),
      JSON.stringify({
        ...PR_JSON,
        statusCheckRollup: [
          ...PR_JSON.statusCheckRollup,
          { __typename: "CheckRun", name: "e2e", status: "IN_PROGRESS", conclusion: "" },
        ],
      }),
    );
    // 체크 둘 실패 + 변경 요청 (목업 16-06)
    await writeFile(
      join(dir, "pr-failed.json"),
      JSON.stringify({
        ...PR_JSON,
        reviewDecision: "CHANGES_REQUESTED",
        statusCheckRollup: [
          { __typename: "CheckRun", name: "lint", status: "COMPLETED", conclusion: "SUCCESS" },
          { __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "FAILURE" },
          { __typename: "CheckRun", name: "e2e", status: "COMPLETED", conclusion: "TIMED_OUT" },
        ],
      }),
    );
    await writeFile(join(dir, "pr-merged.json"), JSON.stringify({ ...PR_JSON, state: "MERGED" }));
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

// 원격 주소는 GitHub(호스트 판별용), 실제 푸시는 로컬 bare 저장소로. 기능 브랜치까지 푸시해 둠
const makeGithubRepo = (projectDir: string): void => {
  const bare = `${projectDir}-remote.git`;
  git(join(projectDir, ".."), "init", "-q", "--bare", "-b", "main", bare);
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  git(projectDir, "remote", "add", "origin", "https://github.com/e2e/repo.git");
  git(projectDir, "remote", "set-url", "--push", "origin", bare);
  git(projectDir, "push", "-q", "-u", "origin", "main");
  git(projectDir, "checkout", "-q", "-b", "feat/greet");
  git(projectDir, "commit", "-q", "--allow-empty", "-m", "[feat] 인사 문구 변경");
  git(projectDir, "push", "-q", "-u", "origin", "feat/greet");
};

const openGitPanel = async (window: Page): Promise<void> => {
  await openProject(window);
  await window.getByRole("button", { name: /^Git( \(변경 \d+개\))?$/ }).click();
  await expect(window.locator("[data-component=GitPanel]")).toBeVisible();
};

const prArea = (window: Page) => window.locator("[data-component=PullRequestArea]");

test("열린 PR이 없으면 PR 만들기 → 시트 → 새 대화에서 Claude에게 요청 (PR-03)", async ({
  window,
  projectDir,
  binDir,
}) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "none");
  await openGitPanel(window);

  await expect(prArea(window).locator("[data-component=PullRequestNone]")).toBeVisible({ timeout: 10_000 });
  await expect(prArea(window).getByText("GitHub")).toBeVisible();
  await prArea(window).getByRole("button", { name: "PR 만들기" }).click();

  const submit = window.getByRole("button", { name: "새 대화에서 PR 만들기 요청" });
  await expect(submit).toBeEnabled({ timeout: 10_000 });
  await submit.click();

  // 앱은 PR API를 부르지 않고 대화에 구조화된 요청을 넣음 (PRD 5.6.1)
  await expect(window.getByText("GitHub PR을 만들어 주세요.").first()).toBeVisible({ timeout: 10_000 });
  expect(await readFile(join(binDir, "calls.log"), "utf8")).toContain("pr view --json");
});

// 목업 16-04: 앱이 대신 쓴 긴 요청은 말풍선 대신 출처 + 요약 7줄, 보낸 그대로의 글은 펼쳐서
test("PR 요청은 대화에 '자동 생성 요청' 요약으로, 원문은 '요청 원문 보기'로 펼침", async ({
  window,
  projectDir,
  binDir,
}) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "none");
  await openGitPanel(window);
  await prArea(window).getByRole("button", { name: "PR 만들기" }).click({ timeout: 10_000 });
  const submit = window.getByRole("button", { name: "새 대화에서 PR 만들기 요청" });
  await expect(submit).toBeEnabled({ timeout: 10_000 });
  await submit.click();

  const block = window.locator("[data-component=ChatPanel] [data-component=AutoRequestBlock]");
  await expect(block).toBeVisible({ timeout: 10_000 });
  await expect(block).toContainText("자동 생성 요청");
  await expect(block).toContainText("Git 패널 · PR 만들기");
  await expect(block).toContainText("GitHub PR을 만들어 주세요.");
  await expect(block.locator("dd")).toHaveText([
    "GitHub · github.com/e2e/repo",
    "feat/greet → main",
    "초안 아님 · 담당자 @me",
    "없음 · 기본 양식",
    /^1개 · [0-9a-f]{7}$/,
    "없음",
    // 규칙은 실행 환경의 CLAUDE.md에 PR 규칙 절이 있는지에 따라
    /^(없음|CLAUDE\.md PR 규칙 포함)$/,
  ]);
  // 원문은 접혀 있다가 펼치면 보낸 그대로
  const raw = block.locator("pre");
  await expect(raw).toBeHidden();
  await block.getByRole("button", { name: "요청 원문 보기" }).click();
  await expect(raw).toContainText("## 조건");
  await expect(raw).toContainText("완료하면 PR URL을 한 줄로 알려 주세요.");
  // 고쳐 쓸 글이 아님: 메시지 수정 버튼 없음
  await expect(window.locator("[data-component=UserMessage]").getByRole("button", { name: "메시지 수정" })).toHaveCount(
    0,
  );
});

// PR 요청은 새 대화로 (코드 리뷰와 같은 길): 다른 턴이 도는 중이면 시트가 미리 알리고, 요청하면 멈출지 확인한 뒤에만 새 대화에서 보냄
test("다른 턴이 도는 중 PR 요청: 시트가 알리고, 지금 대화는 그대로 둔 채 새 대화 탭의 첫 메시지로 보냄", async ({
  window,
  projectDir,
  binDir,
}) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "none");
  await openGitPanel(window);
  const visibleTab = window.locator("[data-workspace-scope][data-entered] [data-chat-tab][data-active]");
  const input = visibleTab.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("멈추지 않는 명령 실행해줘");
  await input.press("Enter");
  await expect(visibleTab.locator("[data-component=ChatPanel] .animate-spin").first()).toBeVisible({
    timeout: 10_000,
  });

  await prArea(window).getByRole("button", { name: "PR 만들기" }).click({ timeout: 10_000 });
  await expect(window.locator("[data-component=PullRequestQueueNote]")).toHaveText(
    "Claude가 다른 작업을 하는 중입니다. 요청은 새 대화 탭에서 하고, 지금 대화는 그대로 둡니다.",
  );
  const submit = window.getByRole("button", { name: "새 대화에서 PR 만들기 요청" });
  await expect(submit).toBeEnabled({ timeout: 10_000 });
  await submit.click();

  // 멈출지 묻지 않고 새 탭으로: PR 요청이 그 탭의 첫 메시지
  await expect(window.locator("[data-component=PullRequestSheet]")).toHaveCount(0);
  await expect(window.getByRole("alertdialog")).toHaveCount(0);
  const tabs = window.locator("[data-workspace-scope][data-entered] [data-component=ChatTabStrip]").getByRole("tab");
  await expect(tabs).toHaveCount(2, { timeout: 10_000 });
  // 새 탭은 Claude 프로세스를 따로 띄워 연결을 기다림 (부하가 크면 10초를 넘김, 앱 한도 30초)
  await expect(visibleTab.locator("[data-component=AutoRequestBlock]")).toBeVisible({ timeout: 30_000 });
  await expect(visibleTab.locator("[data-component=UserMessage]")).toHaveCount(1);
  await expect(visibleTab.locator("[data-component=UserMessage]")).not.toContainText("멈추지 않는 명령 실행해줘");

  // 첫 탭의 대화는 멈추지 않고 그대로
  await tabs.first().click();
  await expect(visibleTab.locator("[data-component=UserMessage]")).toContainText("멈추지 않는 명령 실행해줘");
  await expect(visibleTab.locator("[data-component=ChatPanel] .animate-spin").first()).toBeVisible();
});

// 목업 08-09: 푸시 성공 토스트는 어디로 갔는지 + PR이 없는 브랜치면 다음 할 일 [PR 만들기] — 누르면 PR 영역 버튼과 같은 시트
test("푸시 성공 토스트: '푸시함 · origin/브랜치', PR이 없으면 [PR 만들기]로 시트", async ({
  window,
  projectDir,
  binDir,
}) => {
  makeGithubRepo(projectDir);
  git(projectDir, "commit", "-q", "--allow-empty", "-m", "[feat] 두 번째 변경");
  await writeFile(join(binDir, "mode"), "none");
  await openGitPanel(window);
  await expect(prArea(window).locator("[data-component=PullRequestNone]")).toBeVisible({ timeout: 10_000 });
  await window.locator("[data-component=GitSyncButton]").click();
  const toast = window.locator("[data-component=Toast]").filter({ hasText: "푸시함" });
  await expect(toast.locator("[data-component=ToastTitle]")).toHaveText("푸시함 · origin/feat/greet", {
    timeout: 10_000,
  });
  await toast.getByRole("button", { name: "PR 만들기" }).click();
  await expect(window.getByRole("button", { name: "새 대화에서 PR 만들기 요청" })).toBeVisible({ timeout: 10_000 });
});

// 목업 16-03: 앱이 먼저 푸시하면 시트가 그렇게 말함 — 안내 · 함께 푸시될 커밋 표시 · "푸시 후 …" 버튼
test("푸시 안 된 커밋이 있으면 시트 안내·커밋 표시·'푸시 후 PR 만들기 요청', 누르면 푸시하고 요청", async ({
  window,
  projectDir,
  binDir,
}) => {
  makeGithubRepo(projectDir);
  git(projectDir, "commit", "-q", "--allow-empty", "-m", "[feat] 두 번째 변경");
  await writeFile(join(binDir, "mode"), "none");
  await openGitPanel(window);
  await prArea(window).getByRole("button", { name: "PR 만들기" }).click({ timeout: 10_000 });

  await expect(window.locator("[data-component=PullRequestPushNote]")).toHaveText(
    "커밋 1개가 아직 푸시되지 않았습니다. 먼저 푸시합니다.",
  );
  const rows = window.locator("[data-component=PrCommits] li");
  await expect(rows).toHaveCount(2, { timeout: 10_000 });
  await expect(rows.nth(0)).toContainText("두 번째 변경");
  await expect(rows.nth(0).getByTitle("푸시 안 됨")).toHaveCount(1);
  await expect(rows.nth(1).getByTitle("푸시 안 됨")).toHaveCount(0);

  // 스위치 옆에 이름이 보이고, 이름을 눌러도 켜짐
  const draftOption = window.locator("[data-component=PrOption]").filter({ hasText: "초안(draft)으로 만들기" });
  await expect(window.locator("[data-component=PrOption]")).toHaveText([
    "초안(draft)으로 만들기",
    "담당자를 나로 지정 (@me)",
  ]);
  const box = await draftOption.boundingBox();
  await draftOption.click({ position: { x: (box?.width ?? 10) - 8, y: (box?.height ?? 10) / 2 } });
  await expect(draftOption.getByRole("switch")).toBeChecked();

  await window.getByRole("button", { name: "푸시 후 PR 만들기 요청" }).click();
  await expect(window.locator("[data-component=AutoRequestBlock]")).toBeVisible({ timeout: 10_000 });
  await expect(window.locator("[data-component=AutoRequestBlock]")).toContainText("초안 · 담당자 @me");
  expect(git(`${projectDir}-remote.git`, "log", "--format=%s", "-1", "feat/greet").trim()).toBe("[feat] 두 번째 변경");
});

// 목업 16-03: 푸시가 거부되면 시트 안에서 이유와 할 일 — 요청은 보내지 않음 (전엔 시트 뒤 배너에만 떠 버튼이 그냥 돌아왔음)
test("PR 전 푸시가 거부되면 시트 안 danger 안내와 '터미널에서 합치기', 요청은 보내지 않음", async ({
  window,
  projectDir,
  binDir,
}) => {
  makeGithubRepo(projectDir);
  // 다른 사람이 같은 브랜치에 먼저 푸시
  const other = `${projectDir}-other`;
  git(join(projectDir, ".."), "clone", "-q", "-b", "feat/greet", `${projectDir}-remote.git`, other);
  git(other, "commit", "-q", "--allow-empty", "-m", "[feat] 다른 사람 커밋");
  git(other, "push", "-q", "origin", "feat/greet");
  git(projectDir, "commit", "-q", "--allow-empty", "-m", "[feat] 내 커밋");
  await writeFile(join(binDir, "mode"), "none");
  await openGitPanel(window);
  await prArea(window).getByRole("button", { name: "PR 만들기" }).click({ timeout: 10_000 });

  const submit = window.getByRole("button", { name: "푸시 후 PR 만들기 요청" });
  await expect(submit).toBeEnabled({ timeout: 10_000 });
  await submit.click();
  const failure = window.locator("[data-component=PullRequestPushError]");
  await expect(failure).toContainText("푸시가 거부되었습니다", { timeout: 10_000 });
  await expect(window.locator("[data-component=PullRequestPushNote]")).toHaveCount(0);
  await expect(window.locator("[data-component=AutoRequestBlock]")).toHaveCount(0);

  await failure.getByRole("button", { name: "터미널에서 합치기" }).click();
  await expect(failure).toHaveCount(0);
  await expect(window.locator("[data-component=PullRequestSheet]")).toHaveCount(0);
  await expect(window.locator("[data-component=TerminalPanel]")).toBeVisible({ timeout: 10_000 });
});

test("열린 PR이 있으면 PR 카드: 번호·제목·체크 통과·리뷰 상태·PR 수정 (PR-02)", async ({
  window,
  projectDir,
  binDir,
}) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "found");
  await openGitPanel(window);

  const card = window.locator("[data-component=PullRequestCard]");
  await expect(card).toBeVisible({ timeout: 10_000 });
  await expect(card).toContainText("#42");
  await expect(card).toContainText("[feat] 인사 문구 변경");
  await expect(card.getByText("체크 2/2 통과")).toBeVisible();
  await expect(card.getByText("리뷰 필요")).toBeVisible();
  await expect(card.getByRole("button", { name: "PR 수정" })).toBeVisible();
  await expect(card.getByRole("link", { name: "브라우저에서 열기" })).toHaveAttribute(
    "href",
    "https://github.com/e2e/repo/pull/42",
  );
});

// 목업 16-08 (P5): 일시적 조회 실패로 PR 카드가 안내 문구로 바뀌지 않음 — 이전 값 + 마지막 확인 시각 + 다시 시도
// 목업 16-06: 체크 실패는 어느 체크인지(누르면 체크 페이지), 변경 요청은 경고로
test("PR 카드: 실패한 체크 이름과 체크 페이지 링크, 변경 요청은 경고 표시", async ({ window, projectDir, binDir }) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "failed");
  await openGitPanel(window);
  const card = prArea(window).locator("[data-component=PullRequestCard]");
  await expect(card).toBeVisible({ timeout: 10_000 });
  await expect(card.locator("[data-component=PullRequestChecks]")).toContainText("실패 2");
  const failed = card.locator("[data-component=PullRequestFailedChecks]");
  await expect(failed).toHaveText("실패: test, e2e");
  await expect(failed.getByRole("link")).toHaveAttribute("href", "https://github.com/e2e/repo/pull/42/checks");
  const review = card.locator("[data-component=PullRequestReview]");
  await expect(review).toHaveText("변경 요청");
  await expect(review).toHaveClass(/text-warning/);
});

// 목업 16-06: 병합·닫힌 PR의 브랜치에서는 [PR 수정] 대신 [새 PR 만들기]
test("병합된 PR 카드: PR 수정 대신 새 PR 만들기, 누르면 만들기 시트", async ({ window, projectDir, binDir }) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "merged");
  await openGitPanel(window);
  const card = prArea(window).locator("[data-component=PullRequestCard]");
  await expect(card).toContainText("병합됨", { timeout: 10_000 });
  await expect(card.getByRole("button", { name: "PR 수정" })).toHaveCount(0);
  // 끝난 PR엔 리뷰 요약을 보이지 않음 ("리뷰 필요"는 할 일처럼 읽힘)
  await expect(card.locator("[data-component=PullRequestReview]")).toHaveCount(0);
  // PR 흐름 띠: 병합 뒤엔 모든 단계 끝, 리뷰 버튼 없음 (회고·인계는 스킬이 설치됐을 때만)
  const prFlow = window.locator("[data-component=PrFlowBand]");
  await expect(prFlow).toContainText("병합 끝");
  await expect(prFlow.getByRole("button", { name: "AI 리뷰" })).toHaveCount(0);
  await card.getByRole("button", { name: "새 PR 만들기" }).click();
  await expect(window.getByRole("dialog", { name: "PR 만들기" })).toBeVisible();
  await expect(window.getByRole("button", { name: "새 대화에서 PR 만들기 요청" })).toBeEnabled({ timeout: 10_000 });
});

test("PR을 찾은 뒤 조회가 실패하면 카드는 그대로, 마지막 확인 시각과 다시 시도", async ({
  window,
  projectDir,
  binDir,
}) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "found");
  await openGitPanel(window);
  const card = window.locator("[data-component=PullRequestCard]");
  await expect(card).toContainText("#42", { timeout: 10_000 });

  // 다음 조회(HEAD 변경)에서 네트워크 실패
  await writeFile(join(binDir, "mode"), "fail");
  git(projectDir, "commit", "--allow-empty", "-m", "빈 커밋");
  const stale = card.locator("[data-component=PullRequestStale]");
  await expect(stale).toContainText(/새로 고치지 못함 · 마지막 확인 \d{2}:\d{2}/, { timeout: 10_000 });
  await expect(card).toContainText("#42");
  await expect(card.getByText("체크 2/2 통과")).toBeVisible();

  // 다시 시도해 성공하면 안내가 사라짐
  await writeFile(join(binDir, "mode"), "found");
  await stale.getByRole("button", { name: "다시 시도" }).click();
  await expect(stale).toHaveCount(0, { timeout: 10_000 });
  await expect(card).toContainText("#42");
});

// 목업 16-09: 앱이 PR 본문을 맞추게 한 뒤 커밋을 더 푸시하면 "새 커밋 N개 · 본문 갱신 필요" (푸시 전 커밋은 세지 않음)
test("PR 수정 요청 뒤 커밋을 푸시하면 카드에 본문 갱신 힌트, 푸시 전에는 없음", async ({
  window,
  projectDir,
  binDir,
}) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "found");
  await openGitPanel(window);
  const card = window.locator("[data-component=PullRequestCard]");
  await expect(card).toContainText("#42", { timeout: 10_000 });
  await card.getByRole("button", { name: "PR 수정" }).click();
  const submit = window.getByRole("button", { name: "새 대화에서 PR 수정 요청" });
  await expect(submit).toBeEnabled({ timeout: 10_000 });
  await submit.click();
  const hint = card.locator("[data-component=PullRequestRefreshHint]");
  await expect(hint).toHaveCount(0);

  // 커밋만 하고 푸시 전: 리뷰어에게 보이지 않으므로 힌트 없음
  git(projectDir, "commit", "-q", "--allow-empty", "-m", "문구 다듬기");
  // 최근 커밋 목록이 새 커밋을 읽은 뒤 확인 (init · 기능 · 새 커밋)
  await expect(window.getByText("최근 커밋 (3)")).toBeVisible({ timeout: 10_000 });
  await expect(hint).toHaveCount(0);
  git(projectDir, "push", "-q");
  await expect(hint).toHaveText("새 커밋 1개 · 본문 갱신 필요", { timeout: 10_000 });
});

// 목업 16-05: 체크가 아직 돌면 "통과"·초록 대신 진행 중 + 회전, 끝나면 통과
test("체크가 도는 중이면 '체크 2/3 진행 중'과 회전 표시, 끝나면 통과", async ({ window, projectDir, binDir }) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "pending");
  await openGitPanel(window);
  const checks = window.locator("[data-component=PullRequestCard] [data-component=PullRequestChecks]");
  await expect(checks).toHaveText("체크 2/3 진행 중", { timeout: 10_000 });
  await expect(checks).toHaveAttribute("data-status", "pending");
  await expect(checks.locator("svg")).toHaveClass(/animate-spin/);

  await writeFile(join(binDir, "mode"), "found");
  git(projectDir, "commit", "--allow-empty", "-qm", "다시 조회");
  await expect(checks).toHaveText("체크 2/2 통과", { timeout: 10_000 });
  await expect(checks).toHaveAttribute("data-status", "passed");
});

test("gh에 로그인하지 않았으면 터미널 로그인 안내 (PR-06)", async ({ window, projectDir, binDir }) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "unauth");
  await openGitPanel(window);

  await expect(prArea(window).getByRole("status")).toContainText("gh auth login", { timeout: 10_000 });
  await expect(prArea(window).getByRole("button", { name: "PR 만들기" })).toHaveCount(0);
});

// 목업 16-09: [터미널 열기]는 하단 터미널에 로그인 명령을 입력만 해 두고(실행은 사용자가), 터미널 명령이 끝나면 PR 영역이 저절로 다시 확인
test("로그인 안내: 터미널 열기로 gh auth login을 입력해 두고, 터미널 명령이 끝나면 다시 확인해 PR 만들기로", async ({
  window,
  projectDir,
  binDir,
}) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "unauth");
  await openGitPanel(window);
  const notice = prArea(window).locator("[data-component=PullRequestNotice]");
  await expect(notice).toContainText("gh 로그인이 필요합니다.", { timeout: 10_000 });
  await expect(notice).toContainText("마치고 돌아오면 다시 확인합니다.");

  await notice.getByRole("button", { name: "터미널 열기" }).click();
  const screen = window.locator("[data-component=TerminalPanel] .xterm-rows").first();
  await expect(screen).toContainText("gh auth login", { timeout: 10_000 });
  // 입력만 해 둠 — 아직 다시 확인하지 않아 안내 그대로
  await expect(notice).toBeVisible();

  // (실제 gh를 띄우지 않게) 입력해 둔 줄을 지우고 짧은 명령을 실행 — 그사이 로그인을 마친 것으로
  await writeFile(join(binDir, "mode"), "none");
  await window.locator("[data-component=TerminalPanel] .xterm").first().click();
  await window.keyboard.press("Control+U");
  await window.keyboard.type("sleep 1\n");
  await expect(prArea(window).getByRole("button", { name: "PR 만들기" })).toBeVisible({ timeout: 15_000 });
  await expect(notice).toHaveCount(0);
});

// 목업 16-10: 모르는 호스트는 추측하지 않고 한 번 묻기 — Gitea로 등록하면 PR 영역이 살아나고, 무시하면 이 호스트는 묻지 않음
const makeCompanyRepo = (projectDir: string): void => {
  git(projectDir, "init", "-q", "-b", "main");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  git(projectDir, "remote", "add", "origin", "https://git.company.com/team/app.git");
};

test("모르는 호스트: Gitea로 등록하면 설정에 더하고 PR 영역이 Gitea로", async ({ window, projectDir, userData }) => {
  makeCompanyRepo(projectDir);
  await openGitPanel(window);
  const prompt = window.locator("[data-component=UnknownHostPrompt]");
  await expect(prompt).toContainText("이 원격(git.company.com)을 Gitea로 등록할까요?", { timeout: 10_000 });
  await prompt.getByRole("button", { name: "Gitea로 등록" }).click();
  await expect(prompt).toHaveCount(0);
  await expect(window.getByText("Gitea로 등록함")).toBeVisible();
  // 설정 위치를 글로 말하는 대신 바로가기
  await expect(
    window
      .locator("[data-component=Toast]")
      .filter({ hasText: "Gitea로 등록함" })
      .getByRole("button", { name: "설정 열기" }),
  ).toBeVisible();
  await expect
    .poll(async () => JSON.parse(await readFile(join(userData, "config.json"), "utf8")).gitea.domains)
    .toEqual(["git.company.com"]);
  // 다시 조회해 Gitea 저장소로 — PR 영역이 생김 (tea 설치·로그인 여부는 환경마다 달라 내용은 보지 않음)
  await expect(prArea(window)).toBeVisible({ timeout: 10_000 });
});

test("모르는 호스트: 무시하면 이 호스트는 다시 묻지 않음 (설정에 기록)", async ({ window, projectDir, userData }) => {
  makeCompanyRepo(projectDir);
  await openGitPanel(window);
  const prompt = window.locator("[data-component=UnknownHostPrompt]");
  await prompt.getByRole("button", { name: "무시" }).click({ timeout: 10_000 });
  await expect(prompt).toHaveCount(0);
  await expect
    .poll(async () => JSON.parse(await readFile(join(userData, "config.json"), "utf8")).gitea.ignored)
    .toEqual(["git.company.com"]);
});

// 목업 16-12: 커밋 분할 메뉴 "커밋 · 푸시 · PR 만들기" — 앱이 커밋·푸시하고 바로 PR 시트로 (3번 눌러 PR 요청까지)
test("커밋 · 푸시 · PR 만들기: 한 번에 커밋하고 푸시한 뒤 PR 시트가 열림", async ({ window, projectDir, binDir }) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "none");
  await writeFile(join(projectDir, "greet.ts"), 'export const greet = () => "안녕";\n');
  git(projectDir, "add", "greet.ts");
  await openGitPanel(window);
  await expect(prArea(window).locator("[data-component=PullRequestNone]")).toBeVisible({ timeout: 10_000 });

  await window.getByRole("textbox", { name: "커밋 메시지" }).fill("[feat] 인사 함수");
  await window.getByRole("button", { name: "커밋 방식 선택" }).click();
  await window.getByRole("menuitem", { name: "커밋 · 푸시 · PR 만들기" }).click();

  // 커밋·푸시는 앱이 직접, 둘 다 성공하면 PR 시트
  await expect(window.getByRole("button", { name: "새 대화에서 PR 만들기 요청" })).toBeEnabled({ timeout: 10_000 });
  expect(git(projectDir, "log", "-1", "--format=%s").trim()).toBe("[feat] 인사 함수");
  expect(git(projectDir, "rev-parse", "HEAD").trim()).toBe(git(projectDir, "rev-parse", "origin/feat/greet").trim());
  // 분할 버튼의 기본 동작은 그대로 (PR은 매번 고르는 일)
  await window.keyboard.press("Escape");
  await expect(window.locator("[data-component=CommitSplitButton]")).not.toContainText("PR");
});

// ⌘K "PR 만들기·수정": Git 패널을 열고 PR이 없으면 만들기 시트 — 안 되는 저장소면 아무 일 없이 끝내지 않고 이유를
test("⌘K 'PR 만들기·수정': PR이 없으면 Git 패널과 만들기 시트", async ({ app, window, projectDir, binDir }) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "none");
  await openProject(window);
  const search = window.locator("[data-component=CommandPalette]").getByRole("combobox", { name: "팔레트 검색" });
  await runMenuCommand(app, "palette.open");
  await search.fill("> PR");
  await search.press("Enter");
  await expect(window.locator("[data-component=GitPanel]")).toBeVisible();
  await expect(window.getByRole("button", { name: "새 대화에서 PR 만들기 요청" })).toBeVisible({ timeout: 10_000 });
});

test("⌘K 'PR 만들기·수정': PR을 다룰 수 없는 원격이면 이유 토스트", async ({ app, window, projectDir }) => {
  makeCompanyRepo(projectDir);
  await openProject(window);
  const search = window.locator("[data-component=CommandPalette]").getByRole("combobox", { name: "팔레트 검색" });
  await runMenuCommand(app, "palette.open");
  await search.fill("> PR");
  await search.press("Enter");
  await expect(window.getByText("PR을 만들거나 수정할 수 없습니다")).toBeVisible({ timeout: 10_000 });
  // 막연히 "확인하세요"가 아니라 무엇이 문제이고 무엇을 하면 되는지
  await expect(
    window.getByText("이 원격(git.company.com)은 PR 호스트로 등록되지 않았습니다.", { exact: false }),
  ).toBeVisible();
});

// 커밋·푸시·PR 정보는 변경 사항(Git) 패널에서만: 대화창에는 진행 줄·Git 표식·PR 카드를 그리지 않음
test("PR이 열려도 대화창에는 PR 정보 없음, Git 패널 PR 카드에만", async ({ window, projectDir, binDir }) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "none");
  await openGitPanel(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await input.fill("안녕");
  await input.press("Enter");
  await expect(window.getByText("받은 메시지: 안녕").first()).toBeVisible({ timeout: 10_000 });
  await expect(prArea(window).locator("[data-component=PullRequestNone]")).toBeVisible({ timeout: 10_000 });

  // 밖에서 PR이 생김 → 푸시로 HEAD·refs가 바뀌면 다시 조회
  await writeFile(join(binDir, "mode"), "found");
  git(projectDir, "commit", "-q", "--allow-empty", "-m", "[feat] 한 번 더");
  git(projectDir, "push", "-q");
  await expect(prArea(window).locator("[data-component=PullRequestCard]")).toContainText("#42", { timeout: 15_000 });
  const chat = window.locator("[data-component=ChatScroll]");
  await expect(chat.locator("[data-component=PullRequestCard]")).toHaveCount(0);
  await expect(chat).not.toContainText("PR #42");
  // PR이 생기면 입력창 위에 PR 흐름 띠: AI 리뷰부터
  const prFlow = window.locator("[data-component=PrFlowBand]");
  await expect(prFlow).toContainText("PR #42");
  await expect(prFlow.locator("[aria-current=step]")).toHaveText("AI 리뷰");
  await expect(prFlow.getByRole("button", { name: "AI 리뷰" })).toBeVisible();
});

// PR 코드 리뷰 흐름: 병합 전 점검 [코드 리뷰] → 새 대화에서 리뷰 스킬 두 개 차례로 → [리뷰 확인] → [중요 지적 수정]
test("코드 리뷰: 새 대화에서 리뷰 스킬을 차례로, 같은 대화에서 확인 → 수정, 병합 전 점검 갱신", async ({
  window,
  projectDir,
  binDir,
}) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "found");
  await openGitPanel(window);
  // 리뷰 전: 병합 전 점검이 경고 (CR-06)
  const check = prArea(window).locator("[data-component=MergeCheckCard]");
  await expect(check).toContainText("병합 전 점검 · 경고 1개", { timeout: 10_000 });
  await expect(check).toContainText("리뷰 안 함");
  await check.getByRole("button", { name: "코드 리뷰" }).click();

  // 기본 스킬 두 개가 PR 번호와 함께 한 턴씩 (두 번째는 대기열에서 차례를 기다림)
  const messages = window.locator("[data-component=UserMessage]");
  await expect(messages).toHaveCount(2, { timeout: 15_000 });
  await expect(messages.nth(0)).toContainText("/code-review 42");
  await expect(messages.nth(1)).toContainText("/code-review:code-review 42");

  // 두 리뷰가 다 끝나야 다음 단계, 끝난 리뷰는 1회차로 셈 (CR-04·05)
  const bar = window.locator("[data-component=ReviewFlowBar]");
  await expect(bar).toHaveAttribute("data-stage", "reviewed", { timeout: 15_000 });
  await expect(bar).toContainText("PR #42 · 리뷰 1회차");
  await expect(bar.getByRole("button", { name: "바로 수정" })).toHaveCount(0);
  await bar.getByRole("button", { name: "리뷰 확인" }).click();
  await expect(messages.nth(2)).toContainText("리뷰 결과를 확인해 주세요.", { timeout: 10_000 });

  // 가짜 Claude는 요약 첫 줄을 쓰지 않음 → 지적 수 알 수 없음 (경고로 셈)
  await expect(bar).toHaveAttribute("data-stage", "verified", { timeout: 15_000 });
  await expect(bar).toContainText("지적 수를 읽지 못했습니다");
  await expect(check).toContainText("지적 수 알 수 없음");
  await bar.getByRole("button", { name: "중요 지적 수정" }).click();
  await expect(messages.nth(3)).toContainText("확인한 중요 지적만 코드를 수정해 주세요.", { timeout: 10_000 });
  // 수정 뒤: 바는 다시 리뷰 안내, 점검은 다시 리뷰 필요
  await expect(window.getByText(/받은 메시지: 확인한 중요 지적만/).first()).toBeVisible({ timeout: 10_000 });
  await expect(bar).toHaveAttribute("data-stage", "fixed", { timeout: 10_000 });
  await expect(bar).toContainText("수정 끝 · 커밋·푸시하면 Git 패널에서 다시 리뷰할 수 있습니다");
  await expect(check).toContainText("수정 뒤 다시 리뷰 필요");
  await expect(check.getByRole("button", { name: "다시 리뷰" })).toBeVisible();
});

test("⌥⌘R: 열린 PR이 있으면 리뷰 요청, 없으면 알림", async ({ app, window, projectDir, binDir }) => {
  makeGithubRepo(projectDir);
  await writeFile(join(binDir, "mode"), "none");
  await openGitPanel(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await expect(prArea(window).locator("[data-component=PullRequestNone]")).toBeVisible({ timeout: 10_000 });

  await runMenuCommand(app, "git.reviewPr");
  await expect(window.getByRole("heading", { name: "이 브랜치에 열린 PR이 없습니다" })).toBeVisible({
    timeout: 10_000,
  });
  await expect(window.locator("[data-component=UserMessage]")).toHaveCount(0);

  // 밖에서 PR이 생김 → 다시 조회된 뒤 같은 단축키로 리뷰 시작
  await writeFile(join(binDir, "mode"), "found");
  git(projectDir, "commit", "-q", "--allow-empty", "-m", "[feat] 한 번 더");
  git(projectDir, "push", "-q");
  await expect(prArea(window).locator("[data-component=PullRequestCard]")).toContainText("#42", { timeout: 15_000 });
  await runMenuCommand(app, "git.reviewPr");
  await expect(window.locator("[data-component=UserMessage]").first()).toContainText("/code-review 42", {
    timeout: 10_000,
  });
});
