import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { claudeConfigDir, expect, openProject, runMenuCommand, test } from "./fixtures/app.mts";

// 목업 14-11: 빈 입력에 #을 치면 메모리 모드 — ⏎로 CLAUDE.md 끝에 규칙 한 줄 (Claude에게 보내지 않음), 빈 입력에서 ⌫로 나감
test("# 메모리: 프로젝트·사용자 CLAUDE.md에 규칙을 더하고, 보내지 않으며, ⌫로 일반 모드", async ({
  window,
  projectDir,
  userData,
}) => {
  await writeFile(join(projectDir, "CLAUDE.md"), "# 규칙\n- 기존 규칙");
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const composer = window.locator("[data-component=Composer]");
  // 쳐 보기 전엔 알 수 없는 입력 방식: 빈 대화 안내와 placeholder가 알려 줌
  await expect(window.locator("[data-component=EmptyChat] [data-component=InputPrefixHint]")).toHaveText(
    "명령 · 파일 · 메모리 / @ #",
  );
  await expect(input).toHaveAttribute("placeholder", /# 메모리/);

  // 접두어는 칩이 되고 입력에는 남지 않음
  await input.press("#");
  await expect(composer).toHaveAttribute("data-mode", "memory");
  await expect(composer.locator("[data-component=MemoryModeBar]")).toContainText("메모리 · CLAUDE.md에 추가");
  await expect(input).toHaveValue("");
  // Git에 추적되지 않은 CLAUDE.md: "Git에 포함" 배지 없음
  const bar = composer.locator("[data-component=MemoryModeBar]");
  await expect(bar).toContainText("./CLAUDE.md");
  await expect(bar.getByText("Git에 포함")).toHaveCount(0);
  await input.fill("API 응답은 Result 타입으로 감싼다");
  await expect(composer.getByRole("button", { name: "메모리에 저장" })).toBeEnabled();
  await input.press("Enter");
  await expect(window.getByText("메모리에 추가함")).toBeVisible();
  await expect(composer).toHaveAttribute("data-mode", "chat");
  await expect(input).toHaveValue("");
  expect(await readFile(join(projectDir, "CLAUDE.md"), "utf8")).toBe(
    "# 규칙\n- 기존 규칙\n- API 응답은 Result 타입으로 감싼다\n",
  );
  await expect(window.locator("[data-component=UserMessage]")).toHaveCount(0);

  // Git에 추적되면 저장 전에 "Git에 포함" (저장하면 변경으로 보이고 커밋하면 팀과 공유) — 모드를 열 때마다 다시 확인
  execFileSync("git", ["init", "-q"], { cwd: projectDir });
  execFileSync("git", ["add", "CLAUDE.md"], { cwd: projectDir });
  await input.press("#");
  await expect(bar.getByText("Git에 포함")).toBeVisible();

  // 사용자 위치 (~/.claude/CLAUDE.md, 없으면 만듦) — 프로젝트 파일 배지는 사라짐
  await composer.getByRole("button", { name: "사용자" }).click();
  await expect(bar.getByText("Git에 포함")).toHaveCount(0);
  await expect(composer.locator("[data-component=MemoryModeBar]")).toContainText("모든 프로젝트");
  await input.fill("답은 한국어로");
  // 둥근 버튼도 이 모드에서는 "메모리에 저장"
  await composer.getByRole("button", { name: "메모리에 저장" }).click();
  await expect(composer).toHaveAttribute("data-mode", "chat");
  await expect.poll(() => readFile(join(claudeConfigDir(userData), "CLAUDE.md"), "utf8")).toBe("- 답은 한국어로\n");

  // 빈 입력에서 ⌫ → 일반 모드 (칩을 지우는 느낌)
  await input.press("#");
  await expect(composer).toHaveAttribute("data-mode", "memory");
  await input.press("Backspace");
  await expect(composer).toHaveAttribute("data-mode", "chat");
});

// 접두어를 몰라도: ⌘K "CLAUDE.md에 규칙 추가" → 메모리 모드로 입력창에 포커스 (쓰던 글은 그대로)
test("팔레트 'CLAUDE.md에 규칙 추가'는 메모리 모드로 입력창을 연다", async ({ app, window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("쓰던 글");
  await runMenuCommand(app, "palette.open");
  const search = window.locator("[data-component=CommandPalette]").getByRole("combobox", { name: "팔레트 검색" });
  await search.fill("> CLAUDE.md");
  await search.press("Enter");
  const composer = window.locator("[data-component=Composer]");
  await expect(composer).toHaveAttribute("data-mode", "memory");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("쓰던 글");
});
