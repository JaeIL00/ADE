import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, openProject, test } from "./fixtures/app.mts";

// 시나리오 D (M4.5 출구): 타입 오류 → 밑줄·문제 패널 → 수정 → 갱신 → 재시작 → 3초 안에 교체
test("타입 오류 진단, 수정 후 갱신, TS 서버 재시작 (TS-01~04)", async ({ app, window, projectDir }) => {
  await writeFile(
    join(projectDir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }),
  );
  await writeFile(join(projectDir, "src", "broken.ts"), 'export const n: number = "text";\n');
  await openProject(window);

  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /broken\.ts/ }).click();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toContainText("text", { timeout: 15_000 });

  // 번들 TS 7 (fixture에 node_modules 없음)
  const status = window.locator("[data-component=TsStatusItem]");
  // 0인 경고 수는 숨김 (DS 11.14 점진적 공개)
  await expect(status).toContainText(/TS 7\.\S+ · 오류 1$/, { timeout: 20_000 });
  await expect(editor.locator(".squiggly-error")).toHaveCount(1);

  // 상태 바 메뉴 → 문제 패널 (⌘⇧U와 같은 동작, 메뉴 accelerator는 합성 키로 발생하지 않음)
  await status.click();
  await window.getByRole("menuitem", { name: /문제 패널 열기/ }).click();
  const problems = window.locator("[data-component=ProblemsTab]");
  await expect(problems).toContainText("not assignable");
  await expect(problems).toContainText("TS2322 · 1:14");
  // 오류 행은 octagon-alert (상태 바 TS 오류 수와 같은 모양, DS 11.25)
  await expect(problems.locator("[data-problem-row]").first().locator("[data-icon]").first()).toHaveAttribute(
    "data-icon",
    "blocked",
  );
  // 머리 개수는 0인 쪽 생략("오류 1 · 경고 0" 아님), 탐색기의 그 파일은 오류 색 + 개수 (VS Code·Xcode 탐색기처럼)
  await expect(problems.locator("header")).toContainText("오류 1");
  await expect(problems.locator("header")).not.toContainText("경고 0");
  const brokenRow = tree.getByRole("treeitem", { name: /broken\.ts/ });
  await expect(brokenRow.locator("[data-component=TreeProblemCount]")).toHaveText("오류 1");
  await expect(brokenRow).toHaveClass(/text-danger/);
  // 편집기 탭도 같은 표시 (탐색기와 같은 색·개수)
  const brokenTab = window.getByRole("tab", { name: /broken\.ts/ });
  await expect(brokenTab.locator("[data-component=TabProblemCount]")).toHaveText("오류 1");
  // 폴더는 안쪽의 가장 강한 문제 색, 접으면 점 하나 (접어도 어디가 깨졌는지 보임)
  const srcRow = tree.getByRole("treeitem", { name: /^src/ });
  await expect(srcRow).toHaveClass(/text-danger/);
  await srcRow.click();
  await expect(srcRow.locator("[data-component=TreeProblemDot]")).toHaveText("안에 오류");
  await srcRow.click();
  await expect(srcRow.locator("[data-component=TreeProblemDot]")).toHaveCount(0);

  // Claude에게 고치게 하기 (TS-07): 입력창에 진단 칩 + 포커스
  await problems.locator("li").first().hover();
  await problems.getByRole("button", { name: "Claude에게 고치게 하기" }).first().click();
  const composer = window.locator("[data-component=Composer]");
  await expect(composer).toContainText("TS 오류 · broken.ts:1");
  await expect(composer).toContainText("문제 패널에서");
  // 칩 아이콘은 문제 패널 오류 행과 같은 octagon-alert (목업 15-07)
  await expect(
    composer.locator("[data-component=AttachmentCard]").filter({ hasText: "TS 오류" }).locator("[data-icon]").first(),
  ).toHaveAttribute("data-icon", "blocked");
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeFocused();
  // 비어 있던 입력창엔 기본 요청 (보내지 않음 — 고쳐 쓰고 ⏎, 목업 15-07)
  await expect(input).toHaveValue("이 TypeScript 오류를 고쳐줘. 고친 뒤 tsc --noEmit으로 확인해줘.");
  await expect(window.locator("[data-component=UserMessage]")).toHaveCount(0);
  // 쓰던 글이 있으면 덮지 않음
  await input.fill("이건 내 질문");
  await problems.locator("li").first().hover();
  await problems.getByRole("button", { name: "Claude에게 고치게 하기" }).first().click();
  await expect(input).toHaveValue("이건 내 질문");
  await input.fill("");

  // 저장하지 않은 편집도 진단 (본문 전체 교체)
  await editor.click();
  await window.keyboard.press("Meta+a");
  await window.keyboard.type("export const n: number = 1;\n");
  // 0인 개수는 상태 바에서 숨김 (DS 11.14 점진적 공개)
  await expect(status).not.toContainText("오류", { timeout: 10_000 });
  await expect(editor.locator(".squiggly-error")).toHaveCount(0);
  // 빈 상태 (목업 15-05): 가운데 circle-check + 근거(버전·파일 수·시각)
  const empty = problems.locator("[data-component=ProblemsEmpty]");
  await expect(empty).toContainText("문제 없음");
  await expect(empty).toContainText(/TS \S+ · 파일 \d+개 · \d{2}:\d{2} 검사/);
  await expect(empty.locator("[data-icon]")).toHaveAttribute("data-icon", "resultSuccess");
  // 머리 개수와 겹쳐 "문제 없음"이 두 번 보이지 않음
  await expect(problems.getByText("문제 없음", { exact: true })).toHaveCount(1);
  await expect(brokenRow.locator("[data-component=TreeProblemCount]")).toHaveCount(0);
  await expect(brokenTab.locator("[data-component=TabProblemCount]")).toHaveCount(0);

  // 다시 깨뜨린 뒤 상태 바 메뉴에서 재시작 → 3초 안에 진단 교체
  await window.keyboard.press("Meta+a");
  await window.keyboard.type('export const n: number = "again";\n');
  await expect(status).toContainText("오류 1", { timeout: 10_000 });
  await status.click();
  // 메뉴 머리 (목업 15-03): 어느 TypeScript가 검사하는지 + 오류·경고 수(0도)
  const summary = window.locator("[data-component=TsMenuSummary]");
  await expect(summary).toContainText(/TypeScript \S+ · (프로젝트|앱 내장)/);
  await expect(summary).toContainText("오류 1 · 경고 0");
  await window.getByRole("menuitem", { name: "TypeScript 서버 재시작" }).click();
  await expect(status).toContainText(/오류 1/, { timeout: 3_000 });
  await expect(status).not.toContainText("재시작 중");

  // TS 로그 보기 (목업 15-03): Host가 보관한 서버 기록, 재시작 전 서버의 기록도 남음
  await status.click();
  await window.getByRole("menuitem", { name: "TS 로그 보기" }).click();
  const logSheet = window.locator("[data-component=TsLogSheet]");
  const logText = logSheet.locator("[data-component=TsLogText]");
  await expect(logText).toContainText(/\[host\] 실행 \S+ --lsp --stdio \(PID \d+\)/);
  await expect(logText).toContainText("[host] 다시 시작");
  await expect(logText).toContainText("[host] 종료");
  await window.getByRole("button", { name: "복사", exact: true }).click();
  await expect(window.getByRole("button", { name: "복사됨" })).toBeVisible();
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toContain("[host] 다시 시작");
  await window.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(logSheet).toHaveCount(0);

  // 문제 행 클릭 → 에디터로 포커스 이동 (해당 위치에 커서)
  await problems.getByRole("button", { name: /not assignable/ }).click();
  await expect(editor).toHaveClass(/focused/);
});

// 목업 15-11: TS 서버가 죽으면 에디터 위 danger 배너(원인·결과·다시 시작), 문제 패널은 지난 진단을 두고 기준 시각, 상태 바 "TS 서버 중지됨"
test("TS 서버가 멈추면 에디터 배너·문제 패널 기준 시각·상태 바로 알리고, 다시 시작하면 돌아온다", async ({
  window,
  projectDir,
}) => {
  await writeFile(
    join(projectDir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }),
  );
  await writeFile(join(projectDir, "src", "broken.ts"), 'export const n: number = "text";\n');
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /broken\.ts/ }).click();
  const status = window.locator("[data-component=TsStatusItem]");
  await expect(status).toContainText(/TS 7\.\S+ · 오류 1$/, { timeout: 20_000 });

  // 서버 프로세스를 강제로 끝냄 (메모리 부족 종료와 같은 상황)
  const pid = Number(/PID (\d+)/.exec((await status.getAttribute("title")) ?? "")?.[1]);
  expect(pid).toBeGreaterThan(0);
  process.kill(pid, "SIGKILL");

  await expect(status).toHaveText("TS 서버 중지됨", { timeout: 10_000 });
  const banner = window.locator("[data-component=TsCrashedBanner]");
  await expect(banner).toContainText("TS 서버가 종료되었습니다. 오류·경고 표시가 갱신되지 않습니다.");

  await status.click();
  await window.getByRole("menuitem", { name: /문제 패널 열기/ }).click();
  const problems = window.locator("[data-component=ProblemsTab]");
  await expect(problems.locator("[data-component=TsCrashedNote]")).toContainText(
    /아래 진단은 \d{2}:\d{2} 기준이며 갱신되지 않습니다\.$/,
  );
  // 지난 진단은 비우지 않음 ("문제 없음"으로 오해하지 않게)
  await expect(problems).toContainText("not assignable");

  // 배너 [로그 보기]: 멈추기 직전 기록과 종료 원인 (재시작 전에도 남아 있음)
  await banner.getByRole("button", { name: "로그 보기" }).click();
  const logText = window.locator("[data-component=TsLogSheet] [data-component=TsLogText]");
  await expect(logText).toContainText("[host] 예기치 않게 종료 (신호 SIGKILL)");
  await window.getByRole("button", { name: "닫기", exact: true }).click();

  await banner.getByRole("button", { name: "다시 시작" }).click();
  await expect(status).toContainText(/TS 7\.\S+ · 오류 1$/, { timeout: 20_000 });
  await expect(banner).toHaveCount(0);
  await expect(problems.locator("[data-component=TsCrashedNote]")).toHaveCount(0);
});

// 목업 15-10: 파일 묶음 머리는 이름·폴더·개수, 접을 수 있고, ↑↓로 행을 오가며 ⌘⏎로 Claude에게 고치게 하기
test("문제 패널 묶음: 이름·폴더·개수 머리, 접기, ↑↓ 이동, ⌘⏎로 Claude에게", async ({ window, projectDir }) => {
  await writeFile(
    join(projectDir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }),
  );
  await writeFile(join(projectDir, "src", "broken.ts"), 'export const n: number = "text";\n');
  await writeFile(join(projectDir, "src", "also.ts"), "export const s: string = 1;\n");
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  // 두 번 클릭으로 고정 탭 (한 번 클릭은 미리보기 탭이라 다음 파일이 그 자리를 대신함)
  await tree.getByRole("treeitem", { name: /broken\.ts/ }).dblclick();
  await tree.getByRole("treeitem", { name: /also\.ts/ }).click();
  const status = window.locator("[data-component=TsStatusItem]");
  await expect(status).toContainText(/오류 2$/, { timeout: 20_000 });
  await status.click();
  await window.getByRole("menuitem", { name: /문제 패널 열기/ }).click();

  const problems = window.locator("[data-component=ProblemsTab]");
  const groups = problems.locator("[data-component=ProblemGroup]");
  await expect(groups).toHaveCount(2);
  const alsoGroup = groups.filter({ hasText: "also.ts" });
  const alsoHead = alsoGroup.getByRole("button", { name: /also\.ts/ });
  // 이름 · 폴더 · 개수 (전체 경로 한 덩어리가 아님)
  await expect(alsoHead).toHaveText("also.tssrc1");
  await expect(alsoHead).toHaveAttribute("aria-expanded", "true");

  // 접으면 행은 숨고 머리의 개수는 남음
  await alsoHead.click();
  await expect(alsoHead).toHaveAttribute("aria-expanded", "false");
  await expect(problems.getByRole("button", { name: /'number' is not assignable to type 'string'/ })).toHaveCount(0);
  await alsoHead.click();

  // ↑↓로 행 사이 이동 (묶음을 넘어감)
  const rows = problems.locator("[data-problem-row]");
  await rows.first().focus();
  await window.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toBeFocused();
  await window.keyboard.press("ArrowUp");
  await expect(rows.nth(0)).toBeFocused();

  // ⌘⏎: 그 행을 Claude에게 (버튼과 같은 결과)
  await window.keyboard.press("Meta+Enter");
  await expect(window.locator("[data-component=Composer]")).toContainText(/TS 오류 · (also|broken)\.ts:1/);
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toBeFocused();
});

// 목업 04-12: 문제 행(또는 대화의 경로)으로 연 줄은 화면 밖이면 가운데로 오고 1.2초 강조 뒤 사라짐
test("문제 행으로 연 줄: 화면 밖이면 그 줄로 스크롤하고 잠깐 강조한 뒤 지움", async ({ window, projectDir }) => {
  await writeFile(
    join(projectDir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }),
  );
  const filler = Array.from({ length: 80 }, (_, index) => `export const v${index} = ${index};`).join("\n");
  await writeFile(join(projectDir, "src", "long.ts"), `${filler}\nexport const far: number = "far";\n`);
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /long\.ts/ }).dblclick();
  const status = window.locator("[data-component=TsStatusItem]");
  await expect(status).toContainText(/오류 1$/, { timeout: 20_000 });
  const editor = window.locator(".monaco-editor").first();
  // 81번째 줄은 처음엔 화면 밖 (Monaco는 보이는 줄만 그림)
  await expect(editor.locator(".view-line", { hasText: '"far"' })).toHaveCount(0);

  await status.click();
  await window.getByRole("menuitem", { name: /문제 패널 열기/ }).click();
  await window
    .locator("[data-component=ProblemsTab]")
    .getByRole("button", { name: /not assignable/ })
    .click();
  await expect(editor.locator(".view-line", { hasText: '"far"' })).toBeVisible();
  await expect(editor.locator(".reveal-flash")).toHaveCount(1);
  // 강조는 잠깐만 (1.2초 + 페이드 뒤 꾸밈을 지움)
  await expect(editor.locator(".reveal-flash")).toHaveCount(0, { timeout: 4_000 });
});

// TS-05: tsconfig 없이 열었다가 생기면(Claude가 TS 프로젝트를 만든 경우 등) 다시 열지 않아도 진단 시작
test("tsconfig.json이 새로 생기면 진단이 시작된다 (프로젝트를 다시 열지 않음)", async ({ window, projectDir }) => {
  await writeFile(join(projectDir, "src", "broken.ts"), 'export const n: number = "text";\n');
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /broken\.ts/ }).click();
  const status = window.locator("[data-component=TsStatusItem]");
  // tsconfig가 없으면 상태 바에 TS 항목 없음 (CB)
  await window.waitForTimeout(1_000);
  await expect(status).toHaveCount(0);

  await writeFile(
    join(projectDir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }),
  );
  await expect(status).toContainText(/TS 7\.\S+ · 오류 1$/, { timeout: 20_000 });
});

// TS-06 (목업 15-02): Claude의 tsc는 오류 0개인데 에디터에 빨간 줄이 남음 → 사실 두 숫자 + 한 번의 클릭으로 재시작
test("낡은 진단: tsc 결과보다 에디터 오류가 많으면 카드·에디터·문제 패널에 알리고, 재시작하면 같은 결과로 다시 뜨지 않음", async ({
  window,
  projectDir,
}) => {
  await writeFile(
    join(projectDir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }),
  );
  await writeFile(join(projectDir, "src", "broken.ts"), 'export const n: number = "text";\n');
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /broken\.ts/ }).dblclick();
  const status = window.locator("[data-component=TsStatusItem]");
  await expect(status).toContainText(/오류 1$/, { timeout: 20_000 });

  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("타입 검사 해줘");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("tsc 검사에서 타입 오류가 없습니다.")).toBeVisible({ timeout: 10_000 });
  // ① 대화의 tsc 카드 아래 한 줄
  await expect(chat.locator("[data-component=DiagnosticsMismatchLine]")).toContainText("tsc 오류 0개 · 에디터 1개");
  // ② 에디터 위 배너: 두 숫자를 그대로
  const banner = window.locator("[data-component=EditorArea] [data-component=StaleDiagnosticsBanner]");
  await expect(banner).toContainText("tsc는 오류 0개를 보고했지만 에디터는 1개를 표시합니다.");
  // ③ 문제 패널에도 짧게
  await status.click();
  await window.getByRole("menuitem", { name: /문제 패널 열기/ }).click();
  await expect(window.locator("[data-component=ProblemsTab] [data-component=StaleDiagnosticsBanner]")).toContainText(
    "tsc 0개, 에디터 1개",
  );

  // 재시작 → (진짜 오류라 다시 1개여도) 같은 tsc 결과로는 다시 뜨지 않음
  await banner.getByRole("button", { name: "TS 서버 재시작" }).click();
  await expect(window.locator("[data-component=StaleDiagnosticsBanner]")).toHaveCount(0);
  await expect(chat.locator("[data-component=DiagnosticsMismatchLine]")).toHaveCount(0);
  await expect(status).toContainText(/오류 1$/, { timeout: 20_000 });
  await expect(window.locator("[data-component=StaleDiagnosticsBanner]")).toHaveCount(0);
});

// TS-05 (목업 15-08): Claude의 npm install이 package.json을 바꾸면 TS 서버가 저절로 다시 시작 — 진단이 흐려지는 이유와 결과를 그 Bash 카드 아래에
test("자동 재시작: Claude가 package.json을 바꾸면 그 Bash 카드 아래 원인 한 줄, 끝나면 걸린 시간과 전후 오류 수", async ({
  window,
  projectDir,
}) => {
  await writeFile(
    join(projectDir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }),
  );
  await writeFile(join(projectDir, "src", "broken.ts"), 'export const n: number = "text";\n');
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /broken\.ts/ }).dblclick();
  const status = window.locator("[data-component=TsStatusItem]");
  await expect(status).toContainText(/오류 1$/, { timeout: 20_000 });

  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("패키지 설치해줘");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  const card = chat.locator("[data-component=ToolCard]", { hasText: "npm install zod" });
  const line = card.locator("[data-component=TsAutoRestartLine]");
  // 설치가 끝나기 전에 재시작이 시작돼도 실행 중인 그 카드에 붙음
  await expect(line).toBeVisible({ timeout: 10_000 });
  // 끝나면 걸린 시간과 전후 오류 수 (진짜 오류는 남음 — 1 → 1을 그대로)
  await expect(line).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  await expect(line).toHaveText(/^TS 서버 자동 재시작 · \d+\.\d초 · 오류 1 → 1$/);
  await expect(chat.getByText("zod를 설치했습니다.")).toBeVisible();
  await expect(status).toContainText(/오류 1$/);
  await expect(chat.locator("[data-component=TsAutoRestartLine]")).toHaveCount(1);
});

// TS-06 (30초 트리거, e2e는 3초): Claude가 고쳤다는 파일의 진단이 갱신되지 않으면 → 배너·상태 바 "오래됨"
test("낡은 진단: Claude가 고친 파일의 진단이 갱신되지 않으면 배너와 상태 바 '오래됨', 재시작하면 사라지고 남은 오류를 알린다", async ({
  window,
  projectDir,
}) => {
  await writeFile(
    join(projectDir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }),
  );
  await writeFile(join(projectDir, "src", "broken.ts"), 'export const n: number = "text";\n');
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /broken\.ts/ }).dblclick();
  const status = window.locator("[data-component=TsStatusItem]");
  await expect(status).toContainText(/오류 1$/, { timeout: 20_000 });
  await expect(status.locator("[data-component=TsStaleMark]")).toHaveCount(0);

  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("타입 고쳐줘");
  await input.press("Enter");
  await expect(window.getByText("broken.ts의 타입을 고쳤습니다.")).toBeVisible({ timeout: 10_000 });
  const banner = window.locator("[data-component=EditorArea] [data-component=StaleDiagnosticsBanner]");
  await expect(banner).toContainText("Claude가 고친 broken.ts의 진단이 3초 넘게 갱신되지 않았습니다.", {
    timeout: 10_000,
  });
  await expect(status.locator("[data-component=TsStaleMark]")).toHaveText("오래됨");

  await banner.getByRole("button", { name: "TS 서버 재시작" }).click();
  await expect(banner).toHaveCount(0);
  await expect(status).toContainText(/오류 1$/, { timeout: 20_000 });
  await expect(status.locator("[data-component=TsStaleMark]")).toHaveCount(0);
  // 목업 15-06: 재시작으로 해결되지 않았음을 숨기지 않음 — 전후 수 + [오류 보기]로 문제 탭
  const toast = window.locator("[data-component=Toast]").filter({ hasText: "다시 시작했지만" });
  await expect(toast).toContainText("다시 시작했지만 오류 1개가 남아 있습니다 · 1 → 1", { timeout: 10_000 });
  // 남은 일이 있으면 경고 삼각형 (색과 모양을 함께)
  await expect(toast.locator("[data-icon]").first()).toHaveAttribute("data-icon", "warning");
  await toast.getByRole("button", { name: "오류 보기" }).click();
  await expect(window.locator("[data-component=ProblemsTab]")).toContainText("not assignable");
});

// 거짓 경보 없음: Claude 수정 뒤 진단이 다시 오면(파일이 실제로 바뀜) 오류가 남아 있어도 배너를 띄우지 않음
test("낡은 진단: Claude 수정 뒤 진단이 갱신되면 오류가 남아도 경고하지 않는다", async ({ window, projectDir }) => {
  await writeFile(
    join(projectDir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }),
  );
  const file = join(projectDir, "src", "broken.ts");
  await writeFile(file, 'export const n: number = "text";\n');
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /broken\.ts/ }).dblclick();
  const status = window.locator("[data-component=TsStatusItem]");
  await expect(status).toContainText(/오류 1$/, { timeout: 20_000 });
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("타입 고쳐줘");
  await input.press("Enter");
  await expect(window.getByText("broken.ts의 타입을 고쳤습니다.")).toBeVisible({ timeout: 10_000 });
  // Claude의 수정이 디스크에 닿은 것처럼 (다른 오류로 바뀜 → 새 진단 배치)
  await writeFile(file, 'export const n: number = "other text";\n');
  await expect(window.locator(".monaco-editor").first()).toContainText("other text", { timeout: 10_000 });
  await window.waitForTimeout(5_000);
  await expect(window.locator("[data-component=StaleDiagnosticsBanner]")).toHaveCount(0);
  await expect(status.locator("[data-component=TsStaleMark]")).toHaveCount(0);
});

// 설정 › TypeScript (목업 12-11): 낡은 진단 감지를 끄면 같은 상황에서도 알리지 않음, 대기 시간·tsc 비교는 함께 비활성
test("설정 › TypeScript: 낡은 진단 감지를 끄면 tsc 불일치에도 알리지 않고, 하위 선택지는 비활성", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  await writeFile(
    join(projectDir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }),
  );
  await writeFile(join(projectDir, "src", "broken.ts"), 'export const n: number = "text";\n');
  await openProject(window);
  const opened = app.waitForEvent("window");
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()
      ?.items.flatMap((menu) => menu.submenu?.items ?? [])
      .find((entry) => entry.label === "설정…")
      ?.click();
  });
  const settings = await opened;
  await settings.waitForLoadState("domcontentloaded");
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "TypeScript" }).click();
  await settings.getByRole("switch", { name: "낡은 진단 감지" }).click();
  await expect(settings.getByRole("switch", { name: "tsc 결과와 비교" })).toBeDisabled();
  await expect(settings.getByRole("group", { name: "대기 시간" }).getByRole("button", { name: "60초" })).toBeDisabled();
  await expect
    .poll(async () => JSON.parse(await readFile(join(userData, "config.json"), "utf8")).typescript?.staleWarning)
    .toBe(false);

  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /broken\.ts/ }).dblclick();
  await expect(window.locator("[data-component=TsStatusItem]")).toContainText(/오류 1$/, { timeout: 20_000 });
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("타입 검사 해줘");
  await input.press("Enter");
  await expect(window.getByText("tsc 검사에서 타입 오류가 없습니다.")).toBeVisible({ timeout: 10_000 });
  await window.waitForTimeout(1_000);
  await expect(window.locator("[data-component=StaleDiagnosticsBanner]")).toHaveCount(0);
  await expect(window.locator("[data-component=DiagnosticsMismatchLine]")).toHaveCount(0);
});

// F8 다음 문제: 진단 사이를 오가며 그 자리에 메시지 (코어 모듈만 불러와 빠져 있었음)
test("F8로 다음 문제로 이동하고 그 자리에 메시지", async ({ window, projectDir }) => {
  await writeFile(
    join(projectDir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }),
  );
  await writeFile(join(projectDir, "src", "broken.ts"), '// 첫 줄\n// 둘째 줄\nexport const n: number = "text";\n');
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /src/ }).click();
  await tree.getByRole("treeitem", { name: /broken\.ts/ }).click();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor.locator(".squiggly-error")).toHaveCount(1, { timeout: 20_000 });
  await editor.locator(".view-line").first().click();
  await window.keyboard.press("F8");
  // 오류 줄(3)로 가고 그 아래 메시지 위젯
  await expect(editor.locator(".active-line-number")).toHaveText("3");
  await expect(editor.locator(".marker-widget")).toContainText("not assignable");
});
