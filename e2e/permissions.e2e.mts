import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { claudeConfigDir, expect, openProject, test } from "./fixtures/app.mts";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.email=e2e@t", "-c", "user.name=e2e", ...args], { cwd, encoding: "utf8" });

// 권한 규칙 시트 (목업 14-12): 권한 모드 메뉴에서 열어 출처별 규칙을 보고, 해제는 바로 + 되돌리기, Git 추적 파일은 알림
test("권한 규칙 시트: 출처별 규칙, 해제·되돌리기, Git 추적 알림, 종류 전환", async ({
  window,
  userData,
  projectDir,
}) => {
  await openProject(window);
  // 열고 난 뒤 규칙 파일을 만듦 (열 때 신뢰 확인 시트를 거치지 않게) — 시트는 열 때마다 다시 읽음
  const projectFile = join(projectDir, ".claude/settings.json");
  await mkdir(join(projectDir, ".claude"), { recursive: true });
  await writeFile(
    projectFile,
    JSON.stringify({ model: "opus", permissions: { allow: ["Bash(npm test:*)", "Edit(src/**)"] } }),
  );
  git(projectDir, "init", "-q");
  git(projectDir, "add", ".claude/settings.json");
  await mkdir(claudeConfigDir(userData), { recursive: true });
  await writeFile(
    join(claudeConfigDir(userData), "settings.json"),
    JSON.stringify({ permissions: { deny: ["Read(.env)"] } }),
  );

  const bar = window.locator("[data-component=ConfigBar]");
  await bar.getByRole("button", { name: /^권한 모드:/ }).click({ timeout: 10_000 });
  await window.getByRole("menuitem", { name: "권한 규칙 관리…" }).click();
  const sheet = window.locator("[data-component=PermissionRulesSheet]");
  await expect(sheet.getByRole("button", { name: "허용 2" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "거부 1" })).toBeVisible();
  const project = sheet.locator("[data-component=RuleGroup][data-source=project]");
  await expect(project).toContainText(".claude/settings.json");
  await expect(project).toContainText("Git 추적");
  await expect(project.locator("[data-component=RuleRow]")).toHaveText(["Bash(npm test:*)해제", "Edit(src/**)해제"]);
  await expect(sheet).toContainText("Git 변경으로 표시됩니다");

  // 해제: 확인 없이 바로, 다른 설정은 그대로, 아래 "해제됨 · 되돌리기"
  await sheet.getByRole("button", { name: "Edit(src/**) 해제" }).click();
  await expect(project.locator("[data-component=RuleRow]")).toHaveCount(1);
  await expect(sheet.locator("[data-component=RuleChanged]")).toContainText("Edit(src/**) 해제됨");
  // 내용이 짧으면 시트 본문에 스크롤바가 생기지 않음 (작은 버튼의 넓힌 클릭 영역이 가장자리를 넘지 않게)
  const overflow = await sheet.evaluate((element) => {
    const body = element.parentElement;
    return body ? body.scrollHeight - body.clientHeight : -1;
  });
  expect(overflow).toBe(0);
  expect(JSON.parse(await readFile(projectFile, "utf8"))).toEqual({
    model: "opus",
    permissions: { allow: ["Bash(npm test:*)"] },
  });
  await sheet.getByRole("button", { name: "되돌리기" }).click();
  await expect(project.locator("[data-component=RuleRow]")).toHaveCount(2);
  await expect(sheet.locator("[data-component=RuleChanged]")).toHaveCount(0);
  expect(JSON.parse(await readFile(projectFile, "utf8")).permissions.allow).toEqual([
    "Bash(npm test:*)",
    "Edit(src/**)",
  ]);

  // 규칙 추가 (목업 14-12): 기본 저장 위치는 로컬, 형식이 틀리면 원인과 예, 추가도 되돌리기
  await window.getByRole("button", { name: "규칙 추가…" }).click();
  const form = sheet.locator("[data-component=AddRuleForm]");
  const ruleInput = form.getByRole("textbox", { name: "허용 규칙" });
  await expect(ruleInput).toBeFocused();
  await ruleInput.fill("npm run lint");
  await form.getByRole("button", { name: "허용에 추가" }).click();
  await expect(form).toContainText("‘도구’ 또는 ‘도구(대상)’ 형식으로 쓰세요.");
  await ruleInput.fill("Bash(npm run lint)");
  await ruleInput.press("Enter");
  await expect(form).toHaveCount(0);
  const local = sheet.locator("[data-component=RuleGroup][data-source=local]");
  await expect(local.locator("[data-component=RuleRow]")).toHaveText(["Bash(npm run lint)해제"]);
  await expect(sheet.locator("[data-component=RuleChanged]")).toContainText("Bash(npm run lint) 허용에 추가됨");
  const localFile = join(projectDir, ".claude/settings.local.json");
  expect(JSON.parse(await readFile(localFile, "utf8"))).toEqual({ permissions: { allow: ["Bash(npm run lint)"] } });
  await sheet.getByRole("button", { name: "되돌리기" }).click();
  await expect(local).toHaveCount(0);
  expect(JSON.parse(await readFile(localFile, "utf8")).permissions.allow).toEqual([]);

  // 종류 전환: 거부는 사용자 설정에서
  await sheet.getByRole("button", { name: "거부 1" }).click();
  const user = sheet.locator("[data-component=RuleGroup][data-source=user]");
  await expect(user.locator("[data-component=RuleRow]")).toHaveText(["Read(.env)해제"]);
  await expect(project).toHaveCount(0);
  await sheet.getByRole("button", { name: "확인 0" }).click();
  await expect(sheet).toContainText("‘확인’ 규칙이 없습니다.");
});
