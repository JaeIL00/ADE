import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, openProject, paneWidth, test } from "./fixtures/app.mts";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=e2e@t", "-c", "user.name=e2e", ...args], {
    cwd,
    encoding: "utf8",
  });

// Git 저장소가 아닌 폴더: 모르는 줄 수를 "+0 −0"으로, 실패할 stage·되돌리기 버튼을 보이지 않음 (P5)
test("저장소가 아니면 변경 요약에 줄 수·Git 버튼 대신 이유, 파일을 누르면 편집기로", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("파일 만들기");
  await input.press("Enter");

  const card = window.locator("[data-component=TurnChangeSummary]");
  await expect(card).toContainText("이 턴에서 파일 1개 변경", { timeout: 10_000 });
  await expect(card.locator("[data-component=NoRepoNote]")).toContainText("Git 저장소가 아니라");
  // 자동 검토도 diff(인덱스가 비어 "파일 전체 추가"로 보임)가 아니라 파일로
  await expect(window.getByRole("tab", { name: /\(변경\)/ })).toHaveCount(0);
  await expect(card).not.toContainText("+0");
  await expect(card.getByRole("button", { name: "모두 stage" })).toBeHidden();
  await expect(card.getByRole("button", { name: "이 턴 되돌리기" })).toBeHidden();
  await card.getByRole("button", { name: /hello\.ts/ }).click();
  // diff 탭("hello.ts (변경)")이 아니라 파일 탭이 선택됨
  await expect(window.getByRole("tab", { name: /^hello\.ts hello\.ts/ })).toHaveAttribute("aria-selected", "true");
});

// 턴 변경 요약: 파일 수·+/−, 모두 stage, 이 턴 되돌리기(R3) (M4-06, CH-12)
test("턴이 끝나면 변경 요약 카드, 모두 stage 후 되돌리기 확인하면 새 파일 삭제", async ({ window, projectDir }) => {
  git(projectDir, "init", "-q", "-b", "dev");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");

  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("파일 만들기");
  await input.press("Enter");

  const card = window.locator("[data-component=TurnChangeSummary]");
  await expect(card).toContainText("이 턴에서 파일 1개 변경", { timeout: 10_000 });
  await expect(card).toContainText("+3");
  await expect(card).not.toContainText("−0");
  await expect(card).toContainText("hello.ts");
  // 저장소 내부(.git)는 탐색기에 보이지 않음 (VS Code files.exclude 기본값)
  const tree = window.getByRole("tree", { name: "파일" });
  await expect(tree.getByRole("treeitem", { name: /^src/ })).toBeVisible();
  await expect(tree.getByRole("treeitem", { name: /^\.git(\s|$)/ })).toHaveCount(0);
  // stage에 없는 새 파일은 빈 원본과의 diff(삭제된 빈 줄 + 빈 반쪽) 대신 파일로 엶
  await expect(window.getByRole("tab", { name: /^hello\.ts hello\.ts/ })).toBeVisible();
  await expect(window.getByRole("tab", { name: /\(변경\)/ })).toHaveCount(0);

  await card.getByRole("button", { name: "모두 stage" }).click();
  await expect(card).toContainText("모두 stage함");
  expect(git(projectDir, "diff", "--cached", "--name-only").trim()).toBe("src/hello.ts");

  await card.getByRole("button", { name: "이 턴 되돌리기" }).click();
  const dialog = window.getByRole("alertdialog");
  await expect(dialog).toContainText("되돌릴 수 없습니다");
  await dialog.getByRole("button", { name: "되돌리기" }).click();
  await expect(card).toContainText("되돌림");
  expect(existsSync(join(projectDir, "src", "hello.ts"))).toBe(false);
});

// 목업 05·14 "+9 −1 M": 변경 요약 행에 지금 Git 상태 글자 — 새 파일·고친 파일을 한눈에, Git 패널과 같은 글자·색, stage·되돌리기를 따라 바뀜
test("변경 요약 행의 Git 상태 글자: 새 파일 U → 모두 stage 뒤 A → 되돌리면 사라짐", async ({ window, projectDir }) => {
  git(projectDir, "init", "-q", "-b", "dev");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("파일 만들기");
  await input.press("Enter");

  const card = window.locator("[data-component=TurnChangeSummary]");
  const badge = card.locator("[data-component=TurnFileBadge]");
  await expect(card).toContainText("+3", { timeout: 10_000 });
  await expect(badge).toHaveAttribute("data-badge", "U");
  await expect(badge).toHaveAttribute("aria-label", "새 파일");
  // Git 패널 행과 같은 색 토큰
  await expect(badge).toHaveClass(/text-git-untracked/);

  await card.getByRole("button", { name: "모두 stage" }).click();
  await expect(badge).toHaveAttribute("data-badge", "A");
  await expect(badge).toHaveAttribute("aria-label", "추가됨");

  await card.getByRole("button", { name: "이 턴 되돌리기" }).click();
  await window.getByRole("alertdialog").getByRole("button", { name: "되돌리기" }).click();
  await expect(card).toContainText("되돌림");
  await expect(badge).toHaveCount(0);
});

// 파일이 많으면 앞 6개만 보이고 "더 보기"로 펼침 (DS 11.20 점진적 공개)
test("파일 50개 턴은 요약 카드에 6행만, 더 보기로 전부 펼치고 접기", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("도구 많이 써줘");
  await input.press("Enter");

  const card = window.locator("[data-component=TurnChangeSummary]");
  await expect(card).toContainText("이 턴에서 파일 50개 변경", { timeout: 15_000 });
  // 자동 검토가 파일을 못 열면(가짜 도구는 파일을 만들지 않음) 빈 검토 패널을 펼치지 않음
  await window.waitForTimeout(500);
  expect(await paneWidth(window, "review")).toBe(0);
  await expect(card.locator("li")).toHaveCount(6);
  const more = card.getByRole("button", { name: "파일 44개 더 보기" });
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await more.click();
  await expect(card.locator("li")).toHaveCount(50);
  await card.getByRole("button", { name: "접기" }).click();
  await expect(card.locator("li")).toHaveCount(6);

  // 키보드 (앱 목록 공통 키): ↓ 다음 파일 · End 마지막(더 보기) · Home 첫 파일, 끝에서는 멈춤
  const rows = card.locator("[data-list-row]");
  await rows.first().focus();
  await window.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toBeFocused();
  await window.keyboard.press("End");
  await expect(card.getByRole("button", { name: "파일 44개 더 보기" })).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect(card.getByRole("button", { name: "파일 44개 더 보기" })).toBeFocused();
  await window.keyboard.press("Home");
  await expect(rows.first()).toBeFocused();
});

// MK (감사 캡처): 저장소에서 바꾼 파일이 이미 없으면 자동 검토는 빈 diff를 열지 않고, 사용자가 열면 이유를, 같은 내용이면 "변경 없음"과 stage 없음
test("없는 파일·같은 내용의 diff: 자동 검토는 열지 않고, 열면 이유, 변경 없으면 stage 버튼 없음", async ({
  window,
  projectDir,
}) => {
  writeFileSync(join(projectDir, "src", "many-0.ts"), "export const v0 = 0;\n");
  git(projectDir, "init", "-q", "-b", "dev");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("도구 많이 써줘");
  await input.press("Enter");
  const card = window.locator("[data-component=TurnChangeSummary]");
  await expect(card).toContainText("이 턴에서 파일 50개 변경", { timeout: 15_000 });

  // 첫 파일(many-0)은 그대로라 자동 검토할 변경이 없고, 나머지는 없는 파일 — 검토 패널이 빈 diff로 펼쳐지지 않음
  await window.waitForTimeout(800);
  await expect(window.locator("[data-component=DiffMissing]")).toHaveCount(0);
  expect(await paneWidth(window, "review")).toBe(0);

  // 사용자가 없는 파일을 열면: 빈 편집기 두 개 대신 이유, stage 버튼 없음
  await card.getByRole("button", { name: /^many-3\.ts/ }).click();
  const missing = window.locator("[data-component=DiffMissing]");
  await expect(missing).toContainText("비교할 변경이 없습니다");
  await expect(missing).toContainText("stage에도 작업 트리에도 없습니다");
  const toolbar = window.locator("[data-component=DiffToolbar]");
  await expect(toolbar).toContainText("비교할 내용 없음");
  await expect(toolbar.getByRole("button", { name: /파일 stage/ })).toHaveCount(0);
  // 누를 것이 없는 보기 방식·변경 이동도 숨김, 없는 파일은 "보고 있는 파일"로 함께 보내지 않음
  await expect(toolbar.getByLabel("diff 보기 방식")).toHaveCount(0);
  await expect(toolbar.getByRole("button", { name: "다음 변경" })).toHaveCount(0);
  await expect(window.locator("[data-component=ActiveFileCard]")).toHaveCount(0);

  // 커밋된 그대로인 파일: "변경 없음", stage 버튼 없음
  await card.getByRole("button", { name: /^many-0\.ts/ }).click();
  await expect(toolbar).toContainText("stage ↔ 작업 트리 · 변경 없음");
  // 있는 파일이면 다시 "보고 있는 파일"
  await expect(window.locator("[data-component=ActiveFileCard]")).toContainText("many-0.ts");
  await expect(toolbar.getByRole("button", { name: /파일 stage/ })).toHaveCount(0);
});

// 목업 14-04: 요약 카드에서 고른 파일부터 검토 패널에서 "이 턴의 변경 n / m"으로 차례로 — 보는 행은 선택 배경, 넘기면 보던 탭은 닫음
test("턴 변경 차례 검토: 행을 누르면 그 파일과 'n / m', 다음·이전으로 넘기며 행 선택이 따라오고 탭은 쌓이지 않음", async ({
  window,
  projectDir,
}) => {
  // 가짜 도구는 파일을 만들지 않으므로 앞 세 파일은 커밋해 두고 턴 뒤에 고쳐 실제 변경으로
  const many = (index: number) => join(projectDir, "src", `many-${index}.ts`);
  [0, 1, 2].forEach((index) => writeFileSync(many(index), `export const v${index} = 0;\n`));
  git(projectDir, "init", "-q", "-b", "dev");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("도구 많이 써줘");
  await input.press("Enter");
  const card = window.locator("[data-component=TurnChangeSummary]");
  await expect(card).toContainText("이 턴에서 파일 50개 변경", { timeout: 15_000 });
  [0, 1, 2].forEach((index) => writeFileSync(many(index), `export const v${index} = 1;\n`));

  const row = (name: string) => card.getByRole("button", { name: new RegExp(`^${name}`) });
  await row("many-1.ts").click();
  const bar = window.locator("[data-component=TurnReviewBar]");
  await expect(bar).toContainText("이 턴의 변경 2 / 50");
  await expect(row("many-1.ts")).toHaveAttribute("aria-current", "true");
  await expect(window.getByRole("tab", { name: /many-1\.ts/ })).toBeVisible();

  await bar.getByRole("button", { name: "다음 파일" }).click();
  await expect(bar).toContainText("이 턴의 변경 3 / 50");
  await expect(row("many-2.ts")).toHaveAttribute("aria-current", "true");
  await expect(row("many-1.ts")).not.toHaveAttribute("aria-current", "true");
  // 넘기면 보던 검토 탭은 닫음 (50개를 넘겨도 탭이 쌓이지 않게)
  await expect(window.getByRole("tab", { name: /many-1\.ts/ })).toHaveCount(0);
  await expect(window.getByRole("tab", { name: /many-2\.ts/ })).toBeVisible();

  await bar.getByRole("button", { name: "이전 파일" }).click();
  await bar.getByRole("button", { name: "이전 파일" }).click();
  await expect(bar).toContainText("이 턴의 변경 1 / 50");
  await expect(bar.getByRole("button", { name: "이전 파일" })).toBeDisabled();
  // 끝내면 막대가 사라짐
  await bar.getByRole("button", { name: "차례 보기 끝내기" }).click();
  await expect(bar).toHaveCount(0);
});

// 목업 14-03: 편집·작성 도구가 아닌 명령(npm install 등)으로 바뀐 파일도 턴에 보이고, "이 턴 되돌리기" 대상이 아님을 정직하게
test("명령으로만 파일을 바꾼 턴: '이 턴 동안 명령 등으로 바뀐 파일 1개 · 되돌리기 대상 아님', 펼치면 경로, 누르면 엶", async ({
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("패키지 설치해줘");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("zod를 설치했습니다.")).toBeVisible({ timeout: 10_000 });
  // 편집·작성이 없으니 변경 요약 카드는 없고 한 줄만
  await expect(chat.locator("[data-component=TurnChangeSummary]")).toHaveCount(0);
  const note = chat.locator("[data-component=OtherChangesNote]");
  await expect(note).toContainText("이 턴 동안 명령 등으로 바뀐 파일 1개");
  await expect(note).toContainText("되돌리기 대상 아님");
  await note.getByRole("button", { name: /바뀐 파일 1개/ }).click();
  await note.getByRole("button", { name: "package.json" }).click();
  await expect(window.getByRole("tab", { name: /package\.json/ })).toBeVisible();

  // 편집·작성만 한 턴에는 이 줄이 없음
  await input.fill("파일 만들기");
  await input.press("Enter");
  const card = chat.locator("[data-component=TurnChangeSummary]");
  await expect(card).toContainText("이 턴에서 파일 1개 변경", { timeout: 10_000 });
  await expect(card.locator("[data-component=OtherChangesNote]")).toHaveCount(0);
});

// 프롬프트 → stage → 커밋 흐름: stage 뒤 같은 자리의 "커밋…"이 Git 패널 커밋 메시지로 데려감
test("모두 stage 뒤 커밋…을 누르면 Git 패널 커밋 메시지에 포커스되고 바로 커밋", async ({ window, projectDir }) => {
  git(projectDir, "init", "-b", "dev");
  git(projectDir, "add", ".");
  git(projectDir, "commit", "-qm", "init");
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("파일 만들기");
  await input.press("Enter");
  const card = window.locator("[data-component=TurnChangeSummary]");
  await expect(card).toContainText("이 턴에서 파일 1개 변경", { timeout: 10_000 });
  await card.getByRole("button", { name: "모두 stage" }).click();
  await card.getByRole("button", { name: "커밋…" }).click();
  const message = window.getByRole("textbox", { name: "커밋 메시지" });
  await expect(message).toBeFocused();
  await message.fill("[feat] hello 추가");
  await message.press("Meta+Enter");
  await expect(window.locator("[data-component=Toast]").filter({ hasText: /커밋함 · [0-9a-f]{7}/ })).toBeVisible({
    timeout: 10_000,
  });
});
