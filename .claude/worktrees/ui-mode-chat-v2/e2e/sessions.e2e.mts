import { execFileSync } from "node:child_process";
import { appendFile, mkdir, rm, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { claudeConfigDir, expect, openProject, runMenuCommand, test, writeSession } from "./fixtures/app.mts";

const SESSION_ID = "22222222-0000-4000-8000-000000000001";

// 지난 대화 목록·이어가기·이름 변경·보관 (M3-03, SS-01~03·04·07)
test("대화 목록에서 지난 대화를 열어 이어가고, 이름 변경·보관·되돌리기", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  const at = new Date().toISOString();
  await writeSession(userData, projectDir, SESSION_ID, [
    {
      parentUuid: null,
      type: "user",
      uuid: "u1",
      timestamp: at,
      gitBranch: "main",
      message: { role: "user", content: "지난 질문" },
    },
    {
      parentUuid: "u1",
      type: "assistant",
      uuid: "a1",
      timestamp: at,
      gitBranch: "main",
      message: { id: "m1", role: "assistant", model: "x", content: [{ type: "text", text: "지난 답변입니다." }] },
    },
  ]);
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const panel = window.locator("[data-component=SessionsPanel]");
  const row = panel.locator("[data-component=SessionRow]").filter({ hasText: "지난 질문" });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await expect(row).toContainText("main");

  // 이어가기: 지난 턴 + 구분선, 다음 메시지는 그 뒤에
  await row.getByRole("button", { name: /지난 질문/ }).click();
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.locator("[data-component=MessageRow]").first()).toHaveText("지난 질문");
  await expect(chat.getByText("지난 답변입니다.")).toBeVisible();
  await expect(chat.locator("[data-component=ResumeDivider]")).toBeVisible();
  await expect(row.getByRole("button", { name: /지난 질문/ })).toHaveAttribute("aria-current", "true");
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("이어서");
  await input.press("Enter");
  await expect(chat.locator("[data-component=Markdown]").last()).toHaveText("받은 메시지: 이어서", { timeout: 10_000 });

  // 이름 변경 (sessions.json, 원본 JSONL은 그대로)
  await row.hover();
  await row.getByRole("button", { name: "대화 메뉴" }).click();
  await window.getByRole("menuitem", { name: "이름 변경" }).click();
  const rename = panel.getByRole("textbox", { name: "대화 이름" });
  await rename.fill("로그인 작업");
  await rename.press("Enter");
  const renamed = panel.locator("[data-component=SessionRow]").filter({ hasText: "로그인 작업" });
  await expect(renamed).toBeVisible();
  await expect(window.locator("[data-component=ChatHeader] h2")).toHaveText("로그인 작업");

  // 보관 → 목록에서 사라짐 → 토스트 되돌리기
  await renamed.click({ button: "right" });
  await window.getByRole("menuitem", { name: "보관" }).click();
  await expect(renamed).toBeHidden();
  // 보관함 개수가 잠깐 --accent로 강조 — 행이 어디로 갔는지 (목업 10-06)
  const archiveCount = panel.locator("[data-component=ArchiveEntry] [data-archive-flash]");
  await expect(archiveCount).toHaveText("1");
  await expect(archiveCount).toHaveCSS("animation-name", "archive-count-flash");
  await window.getByRole("button", { name: "되돌리기" }).click();
  await expect(renamed).toBeVisible();

  // ⌘N 새 대화
  await runMenuCommand(app, "chat.new");
  await expect(chat.locator("[data-component=EmptyChat]")).toBeVisible();
});

// 브랜치 배지는 지금 브랜치와 다를 때만 (모든 행의 같은 "main"은 소음)
// 목업 10-09: 지금 대화가 목록에 아직 없으면 맨 위 임시 행 — 보내기 전 기울인 "새 대화", 보낸 뒤엔 첫 메시지(기록 파일이 목록에 오기 전)
test("대화 목록 맨 위 지금 대화: 보내기 전 '새 대화', 보내면 첫 메시지, 누르면 입력창, 지난 대화를 열면 사라짐", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  const at = new Date().toISOString();
  await writeSession(userData, projectDir, SESSION_ID, [
    { parentUuid: null, type: "user", uuid: "u1", timestamp: at, message: { role: "user", content: "지난 질문" } },
  ]);
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const panel = window.locator("[data-component=SessionsPanel]");
  await expect(panel.locator("[data-component=SessionRow]").filter({ hasText: "지난 질문" })).toBeVisible({
    timeout: 10_000,
  });
  const draft = panel.locator("[data-component=DraftSessionRow]");
  await expect(draft).toHaveAttribute("data-kind", "new");
  await expect(draft).toContainText("새 대화");
  await expect(draft.getByRole("button")).toHaveAttribute("aria-current", "true");

  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("안녕");
  await input.press("Enter");
  await expect(window.locator("[data-component=Markdown]").last()).toHaveText("받은 메시지: 안녕", { timeout: 10_000 });
  // 목록에 기록이 오기 전에도 지금 대화가 어디인지 (진행 중인데 "다른 대화만" 보이지 않게)
  await expect(draft).toHaveAttribute("data-kind", "unsaved");
  await expect(draft).toContainText("안녕");
  await panel.getByRole("button", { name: "새 대화" }).first().focus();
  await draft.getByRole("button").click();
  await expect(input).toBeFocused();

  // 지난 대화를 열면 선택이 그쪽으로 — 임시 행은 사라짐
  await panel
    .locator("[data-component=SessionRow]")
    .filter({ hasText: "지난 질문" })
    .getByRole("button", { name: /지난 질문/ })
    .click();
  await expect(draft).toHaveCount(0);
});

// 목업 10-03a: 검색하면 날짜 묶음 대신 "결과 N개", 일치 부분 표시, 첫 프롬프트 뒤쪽 일치는 앞을 …로 줄여 보이게, ↓·↑·Esc 키
test("대화 검색: 결과 N개 한 묶음, 일치 표시, 뒤쪽 일치는 …로 당겨 보이고, ↓↑로 오가며 Esc로 지우고 나감", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  const at = new Date().toISOString();
  const prompt = (uuid: string, content: string) => ({
    parentUuid: null,
    type: "user",
    uuid,
    timestamp: at,
    message: { role: "user", content },
  });
  await writeSession(userData, projectDir, "22222222-0000-4000-8000-0000000000a1", [
    prompt("a1", "프로젝트 전체 구조를 먼저 훑어본 다음에 로그인 폼을 고쳐줘"),
  ]);
  await writeSession(userData, projectDir, "22222222-0000-4000-8000-0000000000a2", [
    prompt("a2", "로그인 버튼 색 바꿔줘"),
  ]);
  await writeSession(userData, projectDir, "22222222-0000-4000-8000-0000000000a3", [prompt("a3", "README 정리")]);
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const panel = window.locator("[data-component=SessionsPanel]");
  const rows = panel.locator("[data-component=SessionRow]");
  await expect(rows).toHaveCount(3, { timeout: 10_000 });
  // 제목을 바꿔 두면 둘째 줄에 첫 프롬프트가 보임
  const structure = rows.filter({ hasText: "프로젝트 전체 구조" });
  await structure.hover();
  await structure.getByRole("button", { name: "대화 메뉴" }).click();
  await window.getByRole("menuitem", { name: "이름 변경" }).click();
  await panel.getByRole("textbox", { name: "대화 이름" }).fill("구조 정리");
  await panel.getByRole("textbox", { name: "대화 이름" }).press("Enter");
  await expect(rows.filter({ hasText: "구조 정리" })).toBeVisible();

  const search = panel.getByRole("searchbox", { name: "대화 검색" });
  await search.fill("로그인");
  await expect(panel.getByRole("heading", { name: "결과 2개" })).toBeVisible();
  await expect(panel.getByRole("heading", { name: "오늘" })).toHaveCount(0);
  await expect(rows.filter({ hasText: "버튼 색" }).locator("mark")).toHaveText("로그인");
  // 뒤쪽 일치: 앞을 …로 줄여 한 줄 안에서 보이게
  const renamed = rows.filter({ hasText: "구조 정리" });
  await expect(renamed.locator("mark")).toHaveText("로그인");
  await expect(renamed).toContainText("…");

  // ↓ 첫 결과 → ↓ 둘째 → ↑↑ 검색 필드
  const openButtons = panel.locator("[data-component=SessionRow] button[data-session-open]");
  await search.press("ArrowDown");
  await expect(openButtons.nth(0)).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect(openButtons.nth(1)).toBeFocused();
  await window.keyboard.press("ArrowUp");
  await window.keyboard.press("ArrowUp");
  await expect(search).toBeFocused();
  // Esc: 검색어를 지우고(날짜 묶음으로) 한 번 더면 필드에서 나감
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(panel.getByRole("heading", { name: "오늘" })).toBeVisible();
  await search.press("Escape");
  await expect(search).not.toBeFocused();
});

test("대화 목록: 지금 브랜치에서 한 대화는 배지 없이, 다른 브랜치의 대화만 배지", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: projectDir });
  const at = new Date().toISOString();
  const session = (id: string, text: string, branch: string) =>
    writeSession(userData, projectDir, id, [
      {
        parentUuid: null,
        type: "user",
        uuid: `${id}-u`,
        timestamp: at,
        gitBranch: branch,
        message: { role: "user", content: text },
      },
    ]);
  await session("33333333-0000-4000-8000-000000000001", "메인에서 한 대화", "main");
  await session("33333333-0000-4000-8000-000000000002", "기능 브랜치 대화", "feat/login");
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const rows = window.locator("[data-component=SessionRow]");
  await expect(rows.filter({ hasText: "기능 브랜치 대화" })).toContainText("feat/login", { timeout: 10_000 });
  await expect(rows.filter({ hasText: "메인에서 한 대화" })).not.toContainText("main", { timeout: 10_000 });

  // 목업 10-02: 다른 브랜치에서 시작한 대화를 열면 대화 위에 안내 (자동 체크아웃 없음), 닫으면 사라짐
  const banner = window.locator("[data-component=BranchMismatchBanner]");
  await rows
    .filter({ hasText: "기능 브랜치 대화" })
    .getByRole("button", { name: /기능 브랜치 대화/ })
    .click();
  await expect(banner).toHaveText(
    "이 대화는 feat/login 브랜치에서 시작했습니다 · 지금은 main입니다. 그때와 파일 내용이 다를 수 있습니다.",
    { timeout: 10_000 },
  );
  await banner.getByRole("button", { name: "브랜치 안내 닫기" }).click();
  await expect(banner).toHaveCount(0);
  // 같은 브랜치에서 시작한 대화는 안내 없음
  await rows
    .filter({ hasText: "메인에서 한 대화" })
    .getByRole("button", { name: /메인에서 한 대화/ })
    .click();
  await expect(window.locator("[data-component=MessageRow]").first()).toHaveText("메인에서 한 대화", {
    timeout: 10_000,
  });
  await expect(banner).toHaveCount(0);
});

// 압축된 지난 대화를 다시 열면: CLI가 사용자 메시지로 남긴 긴 요약이 내 말풍선으로 보이지 않고 압축 구분선으로
test("압축된 지난 대화를 열면 요약은 말풍선이 아니라 '앞 대화를 요약함' 구분선", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  const at = new Date().toISOString();
  const line = (uuid: string, parentUuid: string | null, type: string, message: unknown) => ({
    parentUuid,
    type,
    uuid,
    timestamp: at,
    message,
  });
  await writeSession(userData, projectDir, "44444444-0000-4000-8000-000000000001", [
    line("u1", null, "user", { role: "user", content: "첫 질문" }),
    line("a1", "u1", "assistant", {
      id: "m1",
      role: "assistant",
      model: "x",
      content: [{ type: "text", text: "첫 답" }],
    }),
    {
      ...line("s1", "a1", "user", {
        role: "user",
        content: "This session is being continued from a previous conversation that ran out of context. 요약 본문",
      }),
      isCompactSummary: true,
    },
    line("u2", "s1", "user", { role: "user", content: "압축 뒤 질문" }),
    line("a2", "u2", "assistant", {
      id: "m2",
      role: "assistant",
      model: "x",
      content: [{ type: "text", text: "둘째 답" }],
    }),
  ]);
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const row = window.locator("[data-component=SessionRow]").filter({ hasText: "첫 질문" });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.getByRole("button", { name: /첫 질문/ }).click();
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("둘째 답")).toBeVisible({ timeout: 10_000 });
  await expect(chat.locator("[data-component=CompactMark]")).toHaveText(/앞 대화를 요약함/);
  await expect(chat.getByText("This session is being continued", { exact: false })).toHaveCount(0);
});

// 보관함 (SS-07, 목업 10): 목록 아래 "보관함 N" 진입점, 들어가면 "‹ 대화 목록"으로 돌아옴, 보관 해제하면 목록으로
test("대화 목록 보관함: 아래 진입점에서 들어가 보관 해제, 돌아가기", async ({ app, window, userData, projectDir }) => {
  const at = new Date().toISOString();
  await writeSession(userData, projectDir, "44444444-0000-4000-8000-000000000001", [
    {
      parentUuid: null,
      type: "user",
      uuid: "u-arch",
      timestamp: at,
      gitBranch: "main",
      message: { role: "user", content: "보관할 대화" },
    },
  ]);
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const panel = window.locator("[data-component=SessionsPanel]");
  const row = panel.locator("[data-component=SessionRow]").filter({ hasText: "보관할 대화" });
  await expect(row).toBeVisible({ timeout: 10_000 });
  const entry = panel.locator("[data-component=ArchiveEntry]");
  await expect(entry).toHaveCount(0);

  await row.click({ button: "right" });
  await window.getByRole("menuitem", { name: "보관" }).click();
  await expect(row).toBeHidden();
  await expect(entry).toContainText("보관함1");
  // 모두 보관하면 "아직 대화가 없습니다"가 아니라 보관함을 가리킴 (목업 10-06)
  const empty = panel.locator("[data-component=SessionsEmpty]");
  await expect(empty).toContainText("모든 대화를 보관했습니다");
  // 검색 결과가 없어도 보관함에 맞는 대화가 있으면 같은 검색어로 넘김 (목업 10-03b)
  const search = panel.getByPlaceholder("제목·첫 프롬프트 검색");
  await search.fill("보관할");
  await expect(empty).toContainText("‘보관할’에 맞는 대화가 없습니다");
  await expect(empty).toContainText("보관함에 맞는 대화가 있습니다.");
  await empty.getByRole("button", { name: "보관함에서 검색" }).click();
  await expect(panel.locator("header")).toContainText("보관함");
  await expect(row).toBeVisible();
  await panel.getByRole("button", { name: "대화 목록" }).click();
  await search.fill("");
  await entry.click();
  await expect(panel.locator("header")).toContainText("보관함");
  await expect(row).toBeVisible();
  await expect(entry).toHaveCount(0);

  await row.click({ button: "right" });
  await window.getByRole("menuitem", { name: "보관 해제" }).click();
  await expect(panel.getByText("보관함이 비었습니다")).toBeVisible();
  await panel.getByRole("button", { name: "대화 목록" }).click();
  await expect(row).toBeVisible();
  await expect(entry).toHaveCount(0);
});

// 목업 10-06b: 보관한 대화는 읽기 전용으로 열림 — 입력창 자리에 [보관 해제하고 이어가기] (보관함에 숨은 채 이어가지 않게)
test("보관한 대화를 열면 입력창 대신 '보관 해제하고 이어가기', 누르면 목록으로 돌아오고 입력창에 포커스", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  await writeSession(userData, projectDir, SESSION_ID, [
    {
      parentUuid: null,
      type: "user",
      uuid: "u1",
      timestamp: new Date().toISOString(),
      message: { role: "user", content: "보관한 질문" },
    },
  ]);
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const panel = window.locator("[data-component=SessionsPanel]");
  const row = panel.locator("[data-component=SessionRow]").filter({ hasText: "보관한 질문" });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.click({ button: "right" });
  await window.getByRole("menuitem", { name: "보관" }).click();
  await panel.locator("[data-component=ArchiveEntry]").click();
  await row.getByRole("button", { name: /보관한 질문/ }).click();

  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.locator("[data-component=MessageRow]").first()).toHaveText("보관한 질문", { timeout: 10_000 });
  const bar = window.locator("[data-component=ArchivedSessionBar]");
  await expect(bar).toContainText("보관한 대화입니다.");
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toHaveCount(0);

  await bar.getByRole("button", { name: "보관 해제하고 이어가기" }).click();
  await expect(bar).toHaveCount(0);
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toBeFocused();
  await panel.getByRole("button", { name: "대화 목록" }).click();
  await expect(row).toBeVisible();
  await expect(row.getByRole("button", { name: /보관한 질문/ })).toHaveAttribute("aria-current", "true");
});

// 목업 10-04: 대화 원본 JSONL을 Finder에서 · 세션 ID 복사(터미널 claude --resume용), 메뉴 대상 행 테두리
test("대화 우클릭 메뉴: 대상 행 테두리, Finder에서 JSONL 보기, 세션 ID 복사", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  const at = new Date().toISOString();
  await writeSession(userData, projectDir, SESSION_ID, [
    { parentUuid: null, type: "user", uuid: "u1", timestamp: at, message: { role: "user", content: "메뉴 대상 대화" } },
  ]);
  // Finder 열기는 기록만 (실제 Finder 창을 띄우지 않음, 클립보드는 fixture가 메모리로 바꿔 둠)
  await app.evaluate(({ shell }) => {
    shell.showItemInFolder = (path) => void ((globalThis as { revealed?: string }).revealed = path);
  });
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const panel = window.locator("[data-component=SessionsPanel]");
  const row = panel.locator("[data-component=SessionRow]").filter({ hasText: "메뉴 대상 대화" });
  await expect(row).toBeVisible({ timeout: 10_000 });

  await row.click({ button: "right" });
  await expect(row).toHaveCSS("outline-style", "solid");
  await window.getByRole("menuitem", { name: "Finder에서 JSONL 보기" }).click();
  await expect
    .poll(() => app.evaluate(() => (globalThis as { revealed?: string }).revealed))
    .toMatch(new RegExp(`/projects/[^/]+/${SESSION_ID}\\.jsonl$`));
  await expect(row).toHaveCSS("outline-style", "none");

  await row.click({ button: "right" });
  await window.getByRole("menuitem", { name: "세션 ID 복사" }).click();
  await expect(window.getByText("세션 ID 복사함")).toBeVisible();
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe(SESSION_ID);
});

// SS-06 (목업 10-04): 같은 기록으로 새 대화를 만들어 바로 열고, 원본은 그대로
test("대화 복제해서 분기: '제목 (분기)' 새 대화가 열리고 기록이 이어지며, 원본은 목록에 그대로", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  const at = new Date().toISOString();
  await writeSession(userData, projectDir, SESSION_ID, [
    { parentUuid: null, type: "user", uuid: "u1", timestamp: at, message: { role: "user", content: "분기할 질문" } },
    {
      parentUuid: "u1",
      type: "assistant",
      uuid: "a1",
      timestamp: at,
      message: { id: "m1", role: "assistant", model: "x", content: [{ type: "text", text: "분기 전 답변입니다." }] },
    },
  ]);
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const panel = window.locator("[data-component=SessionsPanel]");
  const original = panel.locator("[data-component=SessionRow]").filter({ hasText: /^분기할 질문(?! \(분기\))/ });
  await expect(original).toBeVisible({ timeout: 10_000 });

  await original.click({ button: "right" });
  await window.getByRole("menuitem", { name: "복제해서 분기" }).click();
  const forked = panel.locator("[data-component=SessionRow]").filter({ hasText: "분기할 질문 (분기)" });
  await expect(forked).toBeVisible({ timeout: 10_000 });
  await expect(forked.getByRole("button", { name: /분기할 질문 \(분기\)/ })).toHaveAttribute("aria-current", "true");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("분기 전 답변입니다.")).toBeVisible();
  // 헤더도 분기한 대화의 제목 (원본과 같은 첫 프롬프트로 보이면 어느 쪽인지 알 수 없음)
  await expect(window.locator("[data-component=ChatHeader] h2")).toHaveText("분기할 질문 (분기)");
  await expect(panel.locator("[data-component=SessionRow]")).toHaveCount(2);
});

// 목업 10-12: 같은 JSONL을 터미널 claude --resume과 공유 — 바깥에서 이어지면 알리고, 다시 불러오거나 보낼 때 먼저 불러옴
test("바깥(터미널)에서 이어진 대화는 배너로 알리고, 다시 불러오기·다음 전송 때 새 기록을 불러온다", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  const at = new Date().toISOString();
  await writeSession(userData, projectDir, SESSION_ID, [
    { parentUuid: null, type: "user", uuid: "u1", timestamp: at, message: { role: "user", content: "앱에서 한 질문" } },
    {
      parentUuid: "u1",
      type: "assistant",
      uuid: "a1",
      timestamp: at,
      message: { id: "m1", role: "assistant", model: "x", content: [{ type: "text", text: "앱 답변입니다." }] },
    },
  ]);
  const file = join(
    claudeConfigDir(userData),
    "projects",
    projectDir.replace(/[^a-zA-Z0-9]/g, "-"),
    `${SESSION_ID}.jsonl`,
  );
  // 터미널 claude가 이어 쓴 것처럼 기록 끝에 한 턴 덧붙임
  const continueInTerminal = (n: number, parent: string): Promise<void> =>
    appendFile(
      file,
      [
        { parentUuid: parent, type: "user", uuid: `tu${n}`, message: { role: "user", content: `터미널 질문 ${n}` } },
        {
          parentUuid: `tu${n}`,
          type: "assistant",
          uuid: `ta${n}`,
          message: {
            id: `tm${n}`,
            role: "assistant",
            model: "x",
            content: [{ type: "text", text: `터미널 답변 ${n}` }],
          },
        },
      ]
        .map((line) =>
          JSON.stringify({ sessionId: SESSION_ID, cwd: projectDir, isSidechain: false, timestamp: at, ...line }),
        )
        .join("\n")
        .concat("\n"),
    );
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const panel = window.locator("[data-component=SessionsPanel]");
  await panel.getByRole("button", { name: /앱에서 한 질문/ }).click({ timeout: 10_000 });
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("앱 답변입니다.")).toBeVisible();
  const banner = window.locator("[data-component=ExternalUpdateBanner]");
  await expect(banner).toHaveCount(0);

  // 바깥에서 이어짐 → 배너 (자동으로 다시 그리지 않음) → 다시 불러오기
  await continueInTerminal(1, "a1");
  await expect(banner).toContainText("앱 밖(터미널 등)에서 이어졌습니다", { timeout: 5_000 });
  await expect(chat.getByText("터미널 답변 1")).toHaveCount(0);
  await banner.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(chat.getByText("터미널 답변 1")).toBeVisible();
  await expect(banner).toHaveCount(0);

  // 다시 바깥에서 이어진 뒤 앱에서 보내면: 먼저 불러와 이어감 (낡은 화면에서 갈라지지 않게)
  await continueInTerminal(2, "ta1");
  await expect(banner).toBeVisible({ timeout: 5_000 });
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await input.fill("앱에서 이어서");
  await input.press("Enter");
  await expect(chat.getByText("터미널 답변 2")).toBeVisible();
  await expect(chat.locator("[data-component=Markdown]").last()).toHaveText("받은 메시지: 앱에서 이어서", {
    timeout: 10_000,
  });
  await expect(banner).toHaveCount(0);
});

// 시각 표기는 앱 공통 (DS 13.3): 오래된 대화도 끝없이 "50일 전"이 아니라 날짜로
test("대화 목록 시각: 오래된 대화는 날짜로 (N일 전 아님)", async ({ app, window, userData, projectDir }) => {
  const id = "77777777-0000-4000-8000-000000000001";
  const old = new Date(Date.now() - 50 * 24 * 60 * 60 * 1000);
  await writeSession(userData, projectDir, id, [
    {
      parentUuid: null,
      type: "user",
      uuid: "u1",
      timestamp: old.toISOString(),
      message: { role: "user", content: "오래된 질문" },
    },
  ]);
  const file = join(claudeConfigDir(userData), "projects", projectDir.replace(/[^a-zA-Z0-9]/g, "-"), `${id}.jsonl`);
  await utimes(file, old, old);
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const row = window.locator("[data-component=SessionRow]").filter({ hasText: "오래된 질문" });
  await expect(row).toBeVisible({ timeout: 10_000 });
  const expected =
    old.getFullYear() === new Date().getFullYear()
      ? `${old.getMonth() + 1}월 ${old.getDate()}일`
      : `${old.getFullYear()}년 ${old.getMonth() + 1}월 ${old.getDate()}일`;
  await expect(row).toContainText(expected);
  await expect(row).not.toContainText("일 전");
});

// MM: 상대 시각은 흐르는 지금 기준 — 목록을 받은 시각에 멈춰 "방금"이 계속 남지 않게 (창으로 돌아오면 바로 갱신)
test("대화 목록 상대 시각: 시간이 지나 창으로 돌아오면 '방금'이 '1분 전'으로", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  const id = "77777777-0000-4000-8000-000000000001";
  const modified = new Date(Date.now() - 50_000);
  await writeSession(userData, projectDir, id, [
    {
      parentUuid: null,
      type: "user",
      uuid: "u1",
      timestamp: modified.toISOString(),
      message: { role: "user", content: "방금 한 질문" },
    },
  ]);
  const file = join(claudeConfigDir(userData), "projects", projectDir.replace(/[^a-zA-Z0-9]/g, "-"), `${id}.jsonl`);
  await utimes(file, modified, modified);
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const row = window.locator("[data-component=SessionRow]").filter({ hasText: "방금 한 질문" });
  await expect(row).toContainText("방금", { timeout: 10_000 });

  // 수정한 지 1분이 넘을 때까지 기다린 뒤 창으로 돌아옴 (목록은 다시 받지 않음)
  await window.waitForTimeout(Math.max(0, modified.getTime() + 62_000 - Date.now()));
  await window.evaluate(() => globalThis.dispatchEvent(new Event("focus")));
  await expect(row).toContainText("1분 전");
});

// "어제" 머리글 아래 행마다 "어제"가 되풀이되지 않게: 날짜별 묶음 목록에서는 어제 대화도 시각
// 목업 10-07b: 이어가기 구분선은 언제까지의 대화인지 ("어제 18:20까지의 대화") — 오래된 맥락인지 알게, 보관하면 읽기 전용이라고
test("이어가기 구분선: '어제 18:20까지의 대화 · 여기서 이어감', 지금 대화를 보관하면 '보관함 · 읽기 전용'", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  const id = "77777777-0000-4000-8000-000000000003";
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 18, 20);
  await writeSession(userData, projectDir, id, [
    {
      parentUuid: null,
      type: "user",
      uuid: "u1",
      timestamp: yesterday.toISOString(),
      message: { role: "user", content: "어제 질문" },
    },
  ]);
  const file = join(claudeConfigDir(userData), "projects", projectDir.replace(/[^a-zA-Z0-9]/g, "-"), `${id}.jsonl`);
  await utimes(file, yesterday, yesterday);
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const row = window.locator("[data-component=SessionRow]").filter({ hasText: "어제 질문" });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.getByRole("button", { name: /어제 질문/ }).click();
  const divider = window.locator("[data-component=ResumeDivider]");
  await expect(divider).toHaveText("어제 18:20까지의 대화 · 여기서 이어감", { timeout: 10_000 });

  await row.click({ button: "right" });
  await window.getByRole("menuitem", { name: "보관" }).click();
  await expect(divider).toHaveText("어제 18:20까지의 대화 · 보관함 · 읽기 전용");
  await expect(window.locator("[data-component=ArchivedSessionBar]")).toBeVisible();
});

// 목업 10-07b: 불러온 지난 턴의 도구 카드는 요약 한 줄로 접음(누르면 펼침) — 지난 맥락은 글로 훑게, 보내기 전 입력창은 "이 대화를 이어갑니다"
test("지난 대화를 열면 지난 턴의 도구는 요약 한 줄(누르면 펼침), 입력창은 이어감을 알리고, 새 턴의 도구는 그대로", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  const at = new Date().toISOString();
  const line = (uuid: string, parentUuid: string | null, type: "user" | "assistant", message: unknown) => ({
    uuid,
    parentUuid,
    type,
    timestamp: at,
    message,
  });
  await writeSession(userData, projectDir, "88888888-0000-4000-8000-000000000001", [
    line("u1", null, "user", { role: "user", content: "테스트 돌려줘" }),
    line("a1", "u1", "assistant", {
      id: "m1",
      role: "assistant",
      content: [{ type: "text", text: "돌려 보겠습니다." }],
    }),
    line("a2", "a1", "assistant", {
      id: "m1",
      role: "assistant",
      content: [{ type: "tool_use", id: "tu1", name: "Bash", input: { command: "npm test", description: "테스트" } }],
    }),
    line("u2", "a2", "user", { role: "user", content: [{ type: "tool_result", tool_use_id: "tu1", content: "ok" }] }),
    line("a3", "u2", "assistant", {
      id: "m2",
      role: "assistant",
      content: [{ type: "text", text: "모두 통과했습니다." }],
    }),
  ]);
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const row = window.locator("[data-component=SessionRow]").filter({ hasText: "테스트 돌려줘" });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.getByRole("button", { name: /테스트 돌려줘/ }).click();

  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("모두 통과했습니다.")).toBeVisible({ timeout: 10_000 });
  // 지난 턴: 글은 펼친 채, 도구는 요약 한 줄 — 누르면 그 레인만 펼침
  const lane = chat.locator("[data-component=CompactLane]");
  await expect(lane).toHaveCount(1);
  await expect(chat.locator("[data-component=ToolCard]", { hasText: "npm test" })).toHaveCount(0);
  await lane.getByRole("button", { name: /명령/ }).click();
  // 펼친 레인은 제목만: 명령 본문은 카드 제목을 눌러야 보임
  await expect(chat.locator("[data-component=ToolCard]", { hasText: "npm test" })).toHaveCount(0);
  await lane.locator("[data-component=ToolCard] [data-component=ToolLine]").click();
  await expect(chat.locator("[data-component=ToolCard]", { hasText: "npm test" })).toBeVisible();
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toHaveAttribute("placeholder", /이어서 입력하면 이 대화를 이어갑니다/);

  // 새 턴의 도구는 평소처럼 카드 (간결히 보기를 켜지 않았으면)
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("타입 검사 해줘");
  await input.press("Enter");
  await expect(chat.locator("[data-component=ToolCard]", { hasText: "npx tsc --noEmit" })).toBeVisible({
    timeout: 10_000,
  });
  await expect(lane).toHaveCount(1);
  await expect(input).not.toHaveAttribute("placeholder", /이어서 입력하면/);
});

// 목업 10-05·10-06: 대화 행 키보드 (탐색기와 같은 키) — F2 이름 변경, 다른 곳을 누르면 저장(Finder), ⌘⌫ 보관은 이웃 행으로 포커스, 메뉴에 키
test("대화 행 키보드: F2 이름 변경 뒤 그 행으로, 다른 곳을 누르면 저장, ⌘⌫ 보관은 이웃 행으로, 메뉴에 키 표시", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  const at = new Date().toISOString();
  const prompt = (uuid: string, content: string) => ({
    parentUuid: null,
    type: "user",
    uuid,
    timestamp: at,
    message: { role: "user", content },
  });
  await writeSession(userData, projectDir, "99999999-0000-4000-8000-000000000001", [prompt("k1", "첫 질문")]);
  await writeSession(userData, projectDir, "99999999-0000-4000-8000-000000000002", [prompt("k2", "둘째 질문")]);
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const panel = window.locator("[data-component=SessionsPanel]");
  const rows = panel.locator("[data-component=SessionRow]");
  await expect(rows).toHaveCount(2, { timeout: 10_000 });
  const openOf = (title: string) => rows.filter({ hasText: title }).locator("button[data-session-open]");
  const rename = panel.getByRole("textbox", { name: "대화 이름" });

  // F2 → ⏎ 저장, 포커스는 그 행으로
  await openOf("첫 질문").focus();
  await window.keyboard.press("F2");
  await rename.fill("이름 바꿈");
  await rename.press("Enter");
  await expect(openOf("이름 바꿈")).toBeFocused();
  // 다른 곳을 눌러 끝내도 저장 (포커스는 누른 곳에)
  await window.keyboard.press("F2");
  await rename.fill("밖을 눌러 저장");
  const search = panel.getByRole("searchbox", { name: "대화 검색" });
  await search.click();
  await expect(openOf("밖을 눌러 저장")).toBeVisible();
  await expect(search).toBeFocused();

  // 메뉴에 키 표시 (탐색기 파일 메뉴처럼)
  const renamed = rows.filter({ hasText: "밖을 눌러 저장" });
  await renamed.hover();
  await renamed.getByRole("button", { name: "대화 메뉴" }).click();
  await expect(window.getByRole("menuitem", { name: /이름 변경/ })).toContainText("F2");
  await expect(window.getByRole("menuitem", { name: /^보관/ })).toContainText("⌘⌫");
  await window.keyboard.press("Escape");

  // ⌘⌫ 보관: 행이 빠지고 포커스는 이웃 행, 토스트로 되돌리기
  await openOf("둘째 질문").focus();
  await window.keyboard.press("Meta+Backspace");
  await expect(rows.filter({ hasText: "둘째 질문" })).toHaveCount(0);
  await expect(openOf("밖을 눌러 저장")).toBeFocused();
  await window.getByRole("button", { name: "되돌리기" }).click();
  await expect(rows.filter({ hasText: "둘째 질문" })).toBeVisible();
});

test("대화 목록 시각: 어제 묶음의 행은 시각 (어제를 되풀이하지 않음)", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  const id = "77777777-0000-4000-8000-000000000002";
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 21, 0);
  await writeSession(userData, projectDir, id, [
    {
      parentUuid: null,
      type: "user",
      uuid: "u1",
      timestamp: yesterday.toISOString(),
      message: { role: "user", content: "전날 질문" },
    },
  ]);
  const file = join(claudeConfigDir(userData), "projects", projectDir.replace(/[^a-zA-Z0-9]/g, "-"), `${id}.jsonl`);
  await utimes(file, yesterday, yesterday);
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const row = window.locator("[data-component=SessionRow]").filter({ hasText: "전날 질문" });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await expect(row).toContainText("21:00");
  await expect(row).not.toContainText("어제");
});

// 오류는 다음 행동 하나와 함께 (DS 13.1): 대화 목록을 못 읽으면 "읽지 못했습니다" 한 줄뿐이었음 → 원인 + 다시 시도
test("대화 목록 읽기 실패: 원인과 다시 시도, 원인을 없애고 다시 시도하면 목록", async ({ app, window, userData }) => {
  const marker = join(claudeConfigDir(userData), "ade-fail-sessions");
  await mkdir(claudeConfigDir(userData), { recursive: true });
  await writeFile(marker, "");
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const error = window.locator("[data-component=SessionsError]");
  await expect(error).toContainText("대화 목록을 읽지 못했습니다.", { timeout: 10_000 });
  await expect(error).toContainText("대화 기록 폴더를 읽을 수 없습니다");

  await rm(marker);
  await error.getByRole("button", { name: "다시 시도" }).click();
  await expect(window.locator("[data-component=SessionsEmpty]")).toContainText("아직 대화가 없습니다");
});

// 목업 10-08: 지난 대화를 고르면 선택이 바로 옮겨 가고 지금 화면은 흐려짐, 늦어지면 "대화를 불러오는 중…" 스켈레톤
test("지난 대화를 고르면 바로 선택·흐림, 늦으면 불러오는 중 화면, 기록이 오면 채워짐", async ({
  app,
  window,
  userData,
  projectDir,
}) => {
  const at = new Date().toISOString();
  await writeSession(userData, projectDir, SESSION_ID, [
    { parentUuid: null, type: "user", uuid: "u1", timestamp: at, message: { role: "user", content: "느린 대화" } },
  ]);
  // 대화 폴더가 생긴 뒤 표시 파일 (가짜 Host가 불러오기를 1.5초 늦춤)
  await writeFile(join(claudeConfigDir(userData), "ade-slow-replay"), "");
  await openProject(window);
  await runMenuCommand(app, "view.sessions");
  const row = window.locator("[data-component=SessionRow]").filter({ hasText: "느린 대화" });
  await row.getByRole("button", { name: /느린 대화/ }).click();
  // 기록이 오기 전에도 목록 선택은 바로
  await expect(row.getByRole("button", { name: /느린 대화/ })).toHaveAttribute("aria-current", "true", {
    timeout: 1000,
  });
  const loading = window.locator("[data-component=SessionLoading]");
  await expect(loading).toContainText("대화를 불러오는 중…");
  await expect(window.locator("[data-component=MessageRow]").first()).toHaveText("느린 대화", { timeout: 10_000 });
  await expect(loading).toHaveCount(0);
});
