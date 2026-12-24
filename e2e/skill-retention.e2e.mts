import { execFileSync } from "node:child_process";
import { expect, fillScreen, openProject, runMenuCommand, test, writeSession } from "./fixtures/app.mts";

// 퇴화 방지 기능 (기획 docs/plans/skill-retention.md, 목업 21)

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", ...args], { cwd, encoding: "utf8" });

// 변경 설명 (EX-01·02): 요약 카드 버튼 → 같은 대화로 고정 첫 줄 요청
test("턴 변경 요약의 [변경 설명]은 같은 대화로 '변경 설명 요청'을 보낸다", async ({ app, window }, testInfo) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("파일 만들기");
  await input.press("Enter");

  const card = window.locator("[data-component=TurnChangeSummary]");
  await expect(card).toContainText("이 턴에서 파일 1개 변경", { timeout: 10_000 });
  await card.getByRole("button", { name: "변경 설명" }).click();
  const request = window.locator("[data-component=UserMessage]").last();
  await expect(request).toContainText("변경 설명 요청", { timeout: 10_000 });
  await expect(request).toContainText("src/hello.ts");
  await fillScreen(app);
  await window.screenshot({ path: testInfo.outputPath("21-explain-request.png") });
});

// 작업 습관 (HB-01·02·03): JSONL의 Claude 편집·설명 요청 + 열린 작업 공간의 내 커밋
test("사용량 대시보드에 작업 습관 구역: AI 작성 비중·변경 설명 요청", async ({
  app,
  window,
  userData,
  projectDir,
}, testInfo) => {
  git(projectDir, "init", "-q", "-b", "dev");
  git(projectDir, "config", "user.email", "e2e@t");
  git(projectDir, "config", "user.name", "e2e");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  const now = new Date().toISOString();
  const content = Array.from({ length: 9 }, (_, index) => `export const v${index} = ${index};`).join("\n");
  await writeSession(userData, projectDir, "habit-session", [
    { type: "user", timestamp: now, message: { role: "user", content: "검증 추가해줘" } },
    {
      type: "assistant",
      timestamp: now,
      message: {
        id: "msg-1",
        role: "assistant",
        model: "claude-opus-5-5",
        usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        content: [{ type: "tool_use", id: "tu-1", name: "Write", input: { file_path: `${projectDir}/a.ts`, content } }],
      },
    },
    {
      type: "user",
      timestamp: now,
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu-1", content: "ok" }] },
    },
    { type: "user", timestamp: now, message: { role: "user", content: "변경 설명 요청\n- a.ts" } },
  ]);

  await openProject(window);
  await runMenuCommand(app, "palette.open");
  const search = window.locator("[data-component=CommandPalette]").getByRole("combobox", { name: "팔레트 검색" });
  await search.fill("> 사용량 대시보드");
  await search.press("Enter");

  const habits = window.locator("[data-component=HabitSection]");
  await expect(habits).toBeVisible({ timeout: 15_000 });
  await expect(habits).toContainText("작업 습관");
  await expect(habits).toContainText("AI 작성 비중");
  await expect(habits).not.toContainText("직접 작성 자리");
  await expect(habits).toContainText("변경 설명 요청");
  // 주 hover → 떠 있는 툴팁 (이번 주)
  await habits.locator("[data-component=HabitTrendChart] rect").last().hover();
  const tip = window.locator("[data-component=HabitTooltip]");
  await expect(tip).toContainText("이번 주");
  await expect(tip).toContainText("변경 설명 요청");
  await habits.scrollIntoViewIfNeeded();
  await fillScreen(app);
  await window.screenshot({ path: testInfo.outputPath("21-habits.png") });
});
