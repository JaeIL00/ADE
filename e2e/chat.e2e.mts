import { expect, openProject, runMenuCommand, test } from "./fixtures/app.mts";

// 가짜 Agent Host(ADE_FAKE_AGENT=1)로 대화 흐름 (M2-06·08)
test("메시지를 보내면 스트리밍 응답이 대화 패널에 보인다 (CH-01·02)", async ({ window }) => {
  await openProject(window);
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.locator("[data-component=EmptyChat]")).toBeVisible();
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("안녕");
  await input.press("Enter");
  await expect(chat.locator("[data-component=MessageRow]")).toHaveText("안녕");
  await expect(chat.locator("[data-component=Markdown]").last()).toHaveText("받은 메시지: 안녕", { timeout: 10_000 });
  await expect(input).toHaveValue("");
  // 턴이 끝나면 화면 읽기 프로그램에 알림 (항상 있는 status 영역의 글자만 바뀜)
  await expect(chat.locator("[data-component=RunAnnouncer]")).toHaveText("Claude 응답 완료");
});

// 짧은 대화: 스크롤할 내용이 없으면 휠을 위로 굴려도 "최신으로"가 뜨지 않음 (디자인 개선 P0-1)
test("짧은 대화에서 위로 스크롤해도 최신으로 버튼 없음", async ({ window }) => {
  await openProject(window);
  const chat = window.locator("[data-component=ChatPanel]");
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("ㅎㅇ");
  await input.press("Enter");
  await expect(chat.locator("[data-component=Markdown]").last()).toHaveText("받은 메시지: ㅎㅇ", { timeout: 10_000 });
  await window.locator("[data-component=ChatScroll]").hover();
  await window.mouse.wheel(0, -600);
  await window.keyboard.press("PageUp");
  await window.waitForTimeout(300);
  await expect(chat.locator("[data-component=JumpToLatest]")).toHaveCount(0);
});

test("긴 응답 중 Esc로 중단하면 부분 응답은 남고 중단 구분선 (CH-04)", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("긴 응답 보여줘");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("문단 1.")).toBeVisible({ timeout: 10_000 });
  await expect(window.getByRole("button", { name: "중단" })).toBeVisible();
  // Esc는 대화를 멈추지 않음 (실수로 끊기지 않게), 중단은 버튼·⌘.
  await input.press("Escape");
  await expect(chat.locator("[data-component=InterruptDivider]")).toBeHidden();
  await window.getByRole("button", { name: "중단" }).click();
  await expect(chat.locator("[data-component=InterruptDivider]")).toBeVisible({ timeout: 5_000 });
  await expect(chat.getByText("문단 1.")).toBeVisible();
  await expect(window.getByRole("button", { name: "보내기" })).toBeVisible();
  await expect(chat.locator("[data-component=RunAnnouncer]")).toHaveText("중단됨");
});

test("응답 중에 보낸 메시지: 보낸 순서대로 모두 대기 표시, 차례가 되면 사라짐", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("긴 응답 보여줘");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("문단 1.")).toBeVisible({ timeout: 10_000 });
  // 응답 중 ⏎는 중단이 아니라 이어서 보내기
  await expect(input).toHaveAttribute("placeholder", /응답이 끝나면 보냅니다/);
  await input.fill("첫째 질문");
  await input.press("Enter");
  await input.fill("둘째 질문");
  await input.press("Enter");
  const queued = window.locator("[data-component=QueuedMessage]");
  await expect(queued).toContainText("대기 중 2개 ·");
  await expect(queued.getByRole("listitem")).toHaveText(["첫째 질문", "둘째 질문"]);
  // 중단하면 대기 메시지가 차례로 턴이 되어 대기 표시가 사라짐
  await window.getByRole("button", { name: "중단" }).click();
  await expect(queued).toBeHidden({ timeout: 15_000 });
  await expect(chat.getByText("둘째 질문").first()).toBeVisible();
  await expect(input).toHaveAttribute("placeholder", /메시지를 입력하세요/, { timeout: 15_000 });
});

test("보낸 직후 자동 턴이 먼저 열려도 내 글은 그 답 위에 남는다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("자동 턴 먼저");
  await input.press("Enter");
  const turns = window.locator("[data-component=ChatPanel] [data-component=AssistantTurn]");
  await expect(turns).toHaveCount(2, { timeout: 10_000 });
  await expect(turns.first()).toContainText("백그라운드 작업이 끝났습니다.");
  await expect(turns.first().locator("[data-component=UserMessage]")).toHaveCount(0);
  await expect(turns.last().locator("[data-component=MessageRow]")).toHaveText("자동 턴 먼저");
  await expect(turns.last()).toContainText("받은 메시지: 자동 턴 먼저");
  await expect(window.locator("[data-component=QueuedMessage]")).toHaveCount(0);
});

test("도구 카드: Read는 한 줄, Edit는 R1 카드에 diff (CH-03)", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.locator("[data-component=ToolLine]").filter({ hasText: "읽기 src/greet.ts" })).toBeVisible({
    timeout: 10_000,
  });
  const edit = chat.locator("[data-component=ToolCard][data-risk=R1]");
  await expect(edit).toBeVisible();
  // 승인 대기 중: 본문 카드는 한 줄 안내, diff는 입력창 위 승인 카드에만 (DS 11.9)
  await expect(edit).toContainText("승인 대기");
  await expect(edit.locator("[data-component=DiffPreview]")).toHaveCount(0);
  const approval = window.locator("[data-component=ApprovalDock] [data-component=ApprovalCard][data-risk=R1]");
  await expect(approval.locator("[data-component=DiffPreview]")).toContainText("export const LoginForm = () => null;");
  // 바뀐 줄 수는 diff 아래 홀로가 아니라 파일 경로 옆 (GitHub·Xcode 변경 목록처럼)
  await expect(approval.locator("[data-component=ApprovalTarget] + [data-component=DiffStat]")).toHaveText("+1");
  await expect(approval.locator("[data-component=DiffPreview]")).not.toContainText("+1");
  // 허용하면 본문 카드에 diff가 돌아옴
  await approval.getByRole("button", { name: /이번만 허용/ }).click();
  await expect(edit.locator("[data-component=DiffPreview]")).toContainText("export const LoginForm = () => null;");
  await expect(edit.locator("[data-component=ToolLine] [data-component=DiffStat]")).toHaveText("+1");
  await expect(edit.locator("[data-component=DiffPreview]")).not.toContainText("+1");
  // 지운 줄이 없으면 "−0"을 쓰지 않음 (git --shortstat처럼)
  await expect(edit).not.toContainText("−0");
});

// M2 출구 시나리오 (가짜 Agent Host): 스트리밍·thinking → Read 한 줄 → Edit 승인(⏎) → Bash 거부(사유) → Esc 중단. 키보드만 사용
// 실제 SDK는 승인 대기 중 중단되면 반복자가 던지고 그 query가 끝남 (M0-S5): 다음 메시지가 "대기 중"으로 영영 남지 않게
test("승인 대기 중 Esc로 중단한 뒤 보낸 메시지에도 응답이 온다 (같은 대화를 이어서 다시 시작)", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");
  const card = window.locator("[data-component=ApprovalDock] [data-component=ApprovalCard]");
  await expect(card).toBeVisible({ timeout: 10_000 });
  // 입력창의 Esc는 중단하지 않음 — 중단 버튼으로 멈춤
  await input.click();
  await window.getByRole("button", { name: "중단" }).click();
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.locator("[data-component=InterruptDivider]")).toBeVisible({ timeout: 5_000 });

  await input.fill("다른 걸 해 줘");
  await input.press("Enter");
  await expect(chat.getByText("받은 메시지: 다른 걸 해 줘")).toBeVisible({ timeout: 10_000 });
  await expect(window.locator("[data-component=QueuedMessage]")).toHaveCount(0);
  // 앞 대화가 이어짐 (새 대화로 바뀌지 않음)
  await expect(chat.getByText("로그인 폼 만들어줘").first()).toBeVisible();
});

// 승인 대기 중에 보낸(대기 중) 메시지도 중단으로 query가 끝날 때 잃지 않고, 말풍선과 답이 어긋나지 않음
test("승인 대기 중 보낸 메시지는 중단 뒤에도 차례대로 처리되고 말풍선과 답이 맞는다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");
  await expect(window.locator("[data-component=ApprovalDock] [data-component=ApprovalCard]")).toBeVisible({
    timeout: 10_000,
  });
  await input.click();
  await input.fill("둘째 지시");
  await input.press("Enter");
  await expect(window.locator("[data-component=QueuedMessage]")).toContainText("둘째 지시");
  await window.getByRole("button", { name: "중단" }).click();
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.locator("[data-component=InterruptDivider]")).toBeVisible({ timeout: 5_000 });

  await input.fill("셋째 지시");
  await input.press("Enter");
  await expect(chat.getByText("받은 메시지: 둘째 지시")).toBeVisible({ timeout: 10_000 });
  await expect(chat.getByText("받은 메시지: 셋째 지시")).toBeVisible({ timeout: 10_000 });
  await expect(window.locator("[data-component=QueuedMessage]")).toHaveCount(0);
  // 각 턴의 말풍선이 그 턴의 답과 짝
  const turns = chat.locator("article");
  await expect(turns.filter({ hasText: "받은 메시지: 셋째 지시" })).toContainText("셋째 지시");
  await expect(turns.filter({ hasText: "받은 메시지: 셋째 지시" })).not.toContainText("둘째 지시");
});

test("승인 카드: Edit는 ⏎로 허용, Bash는 ⌘⌫로 거부 사유 전달, Esc로 중단 (PM-01·02·04)", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");

  const dock = window.locator("[data-component=ApprovalDock]");
  const editCard = dock.locator("[data-component=ApprovalCard][data-risk=R1]");
  await expect(editCard).toBeVisible({ timeout: 10_000 });
  await expect(editCard).toContainText("파일을 수정하려고 합니다");
  await expect(editCard.locator("[data-component=DiffPreview]")).toContainText("LoginForm");
  // 어떤 파일을 바꾸는지 (DS 11.9 "✎ Edit src/…"), 프로젝트 기준 경로
  await expect(editCard.locator("[data-component=ApprovalTarget]")).toHaveText("src/login.ts");
  // 머리글·대상·미리보기가 다 말하므로 SDK 원문("…Edit 도구를 쓰려고…", 실제로는 영어)은 반복하지 않음
  await expect(editCard.locator("[data-component=ApprovalSdkTitle]")).toHaveCount(0);
  await expect(editCard).not.toContainText("Edit 도구");
  // 대화 본문의 도구 카드는 회전 대신 정지된 "승인 대기" 표시 (P5)
  const toolCard = window.locator("[data-component=ChatPanel] [data-component=ToolCard]").last();
  await expect(toolCard.locator("[data-status=waiting]")).toBeVisible();
  // 헤더도 Thinking Pulse 대신 정지된 응답 대기 표시
  await expect(window.locator("[data-component=ChatHeader] [data-status=waiting]")).toBeVisible();
  // 입력창 진행 표시도 작업 중이 아니라 "승인 대기"
  await expect(window.locator("[data-component=TurnProgress]")).toContainText("승인 대기");
  // 기본 포커스는 "이번만 허용"
  await expect(editCard.getByRole("button", { name: /이번만 허용/ })).toBeFocused();
  // 버튼마다 실제로 누르는 키 표시 (DS 11.9)
  await expect(editCard.getByRole("button", { name: "이 대화에서 항상 허용" })).toContainText("⌘⏎");
  await expect(editCard.getByRole("button", { name: "거부…" })).toContainText("⌘⌫");
  // ⇧⌘⏎(대화 집중)는 ⌘⏎("항상 허용")가 아님: 수식키가 하나 더 붙으면 카드가 반응하지 않음
  await window.keyboard.press("Shift+Meta+Enter");
  await window.waitForTimeout(300);
  await expect(dock.locator("[data-status=allowed]")).toHaveCount(0);
  await expect(editCard.getByRole("button", { name: /이번만 허용/ })).toBeFocused();
  await window.keyboard.press("Enter");
  // 결정 줄에 무엇을 결정했는지 (대화의 도구 줄과 같은 말)
  await expect(dock.locator("[data-status=allowed]")).toHaveText(/편집 src\/login\.ts · 허용됨 · 이번만/);
  // 허용은 완료 아이콘·색 (예전엔 결정 줄이 모두 같은 회색 방패라 허용·거부·중단이 모양으로 구분되지 않았음)
  await expect(dock.locator("[data-status=allowed] [data-icon]")).toHaveAttribute("data-icon", "resultSuccess");

  const bashCard = dock.locator("[data-component=ApprovalCard][data-risk=R2]");
  await expect(bashCard).toBeVisible({ timeout: 10_000 });
  await expect(bashCard).toContainText("npm test -- login");
  // 명령의 목적도 결정하는 카드에 (대화의 도구 줄과 같은 설명)
  await expect(bashCard.locator("[data-component=ApprovalPurpose]")).toHaveText("로그인 테스트 실행");
  // 자동 검토(사용자가 요청하지 않은 열기)는 파일을 못 열어도 오류 토스트를 띄우지 않음
  await expect(window.getByText("파일을 열 수 없습니다", { exact: false })).toHaveCount(0);
  await window.keyboard.press("Meta+Backspace");
  const reason = bashCard.getByRole("textbox", { name: "거부 사유" });
  await expect(reason).toBeFocused();
  await window.keyboard.type("지금은 테스트하지 마세요");
  await window.keyboard.press("Enter");
  // 사유는 다음 줄에 전부, 도구 카드와 같은 "사유:" (목업 06-04 — 한 줄 끝에서 잘리던 것)
  const denied = dock.locator("[data-status=denied]");
  await expect(denied.locator("p").first()).toHaveText("로그인 테스트 실행 · 거부됨");
  await expect(denied.locator("[data-component=DenyReason]")).toHaveText("사유: 지금은 테스트하지 마세요");

  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("알겠습니다. 지금은 테스트하지 마세요")).toBeVisible({ timeout: 10_000 });
  // 대화의 도구 카드: 거부는 실패(빨강)가 아니라 사용자 결정 + 사유
  const deniedTool = chat.locator("[data-component=ToolCard]", { hasText: "npm test -- login" });
  await expect(deniedTool.locator("[data-status=declined]")).toHaveText("거부됨");
  await expect(deniedTool).toContainText("사유: 지금은 테스트하지 마세요");
  await expect(deniedTool).not.toContainText("실패");
  await input.click();
  await window.getByRole("button", { name: "중단" }).click();
  await expect(chat.locator("[data-component=InterruptDivider]")).toBeVisible({ timeout: 5_000 });
  // 턴이 끝나면 결정된 카드는 정리됨
  await expect(dock).toHaveCount(0);
});

test("설정 바: haiku는 effort 없음, ⇧Tab 권한 모드 순환, 전체 허용은 확인 (CF-01~05)", async ({ window }) => {
  await openProject(window);
  const bar = window.locator("[data-component=ConfigBar]");
  await expect(bar.getByRole("button", { name: /^effort:/ })).toBeVisible({ timeout: 10_000 });
  await bar.getByRole("button", { name: /^모델:/ }).click();
  await window.getByRole("menuitemradio", { name: /^Haiku/ }).click();
  await expect(bar.getByRole("button", { name: /^모델: Haiku/ })).toBeVisible();
  await expect(bar.getByRole("button", { name: /^effort:/ })).toHaveCount(0);

  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await input.click();
  const announcer = window.locator("[data-component=ModeAnnouncer]");
  await input.press("Shift+Tab");
  await expect(bar.getByRole("button", { name: "권한 모드: 편집 자동 승인" })).toBeVisible();
  // 화면 읽기 프로그램에도 바뀐 모드를 알림 (status)
  await expect(announcer).toHaveText("권한 모드: 편집 자동 승인");
  // 묻지 않고 하는 모드는 아이콘 색으로도 구분 (DS 11.11)
  await expect(bar.getByRole("button", { name: "권한 모드: 편집 자동 승인" }).locator("svg").first()).toHaveClass(
    /text-accent/,
  );
  // 눈은 입력 중인 글에 있으므로 캡슐 위에 바뀐 모드를 잠깐 (목업 07-12 1.2초), 입력 포커스는 그대로
  const flash = bar.locator("[data-component=ModeFlash]");
  await expect(flash).toHaveText("편집 자동 승인");
  await expect(input).toBeFocused();
  await expect(flash).toHaveCount(0, { timeout: 3_000 });
  await input.press("Shift+Tab");
  await expect(bar.getByRole("button", { name: "권한 모드: Plan" })).toBeVisible();
  await expect(announcer).toHaveText("권한 모드: Plan");
  await expect(bar.getByRole("button", { name: "권한 모드: Plan" }).locator("svg").first()).toHaveClass(/text-info/);

  await bar.getByRole("button", { name: /^권한 모드:/ }).click();
  await window.getByRole("menuitemradio", { name: "전체 허용" }).click();
  const dialog = window.getByRole("alertdialog", { name: /모든 도구를 확인 없이 허용할까요/ });
  await expect(dialog.getByRole("button", { name: "취소" })).toBeFocused();
  await dialog.getByRole("button", { name: "전체 허용" }).click();
  await expect(bar.getByRole("button", { name: "권한 모드: 전체 허용" })).toBeVisible();
});

// 목업 06-10b: 전체 허용 모드를 켜고 끈 때를 대화에 기록 (언제부터 승인 없이 실행했는지 추적)
test("전체 허용 모드를 켜면 대화에 danger 기록, 끄면 조용한 구분선", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("안녕");
  await input.press("Enter");
  await expect(window.locator("[data-component=TurnProgress]")).toHaveCount(0, { timeout: 10_000 });
  const bar = window.locator("[data-component=ConfigBar]");
  await bar.getByRole("button", { name: /^권한 모드:/ }).click();
  await window.getByRole("menuitemradio", { name: "전체 허용" }).click();
  await window.getByRole("alertdialog").getByRole("button", { name: "전체 허용" }).click();
  const marks = window.locator("[data-component=ModeMark]");
  await expect(marks).toHaveCount(1);
  await expect(marks.first()).toHaveAttribute("data-on", "");
  await expect(marks.first()).toContainText(/전체 허용 모드를 켰습니다 · \d{2}:\d{2}/);
  await expect(marks.first()).toContainText("Claude가 승인 없이 실행합니다. 설정 바에서 언제든 되돌릴 수 있습니다.");
  await bar.getByRole("button", { name: /^권한 모드:/ }).click();
  await window.getByRole("menuitemradio", { name: /^기본/ }).click();
  await expect(marks).toHaveCount(2);
  await expect(marks.nth(1)).toContainText(/전체 허용 모드를 껐습니다 · \d{2}:\d{2}/);
});

// 목업 07-10: effort 단계마다 뜻, 지금 모델이 지원하지 않는 단계는 비활성 + 이유 (모델 조회 결과 기준)
test("effort 메뉴: 단계마다 뜻, 지원하지 않는 단계는 비활성과 이유", async ({ window }) => {
  await openProject(window);
  const bar = window.locator("[data-component=ConfigBar]");
  await expect(bar.getByRole("button", { name: /^effort:/ })).toBeVisible({ timeout: 10_000 });
  await bar.getByRole("button", { name: /^모델:/ }).click();
  await window.getByRole("menuitemradio", { name: /^Sonnet 5/ }).click();
  await bar.getByRole("button", { name: /^effort:/ }).click();
  await expect(window.getByRole("menuitemradio", { name: /^low/ })).toContainText("빠른 응답, 간단한 수정");
  await expect(window.getByRole("menuitemradio", { name: /^high/ })).toContainText("더 깊이 검토하고 검증합니다");
  const max = window.getByRole("menuitemradio", { name: /^max/ });
  await expect(max).toContainText("Sonnet 5에서는 지원하지 않습니다");
  await expect(max).toHaveAttribute("aria-disabled", "true");
});

test("작업 목록: 대화 상단에 고정, 진행 요약과 펼침, 미터·취소선 없음·정적 진행 표시 (CH-11, 목업 14-02)", async ({
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("작업 목록 만들어줘");
  await input.press("Enter");
  const todo = window.locator("[data-component=TodoList]");
  await expect(todo).toContainText("1/3", { timeout: 10_000 });
  await expect(todo).toContainText("로그인 폼 구현 중");
  await todo.getByRole("button").first().click();
  await expect(todo.getByRole("listitem").filter({ hasText: "테스트 작성" })).toBeVisible();
  // 대기 항목은 빈 원 (꺾쇠는 "펼침"으로 읽힘, DS 11.19)
  await expect(todo.getByRole("listitem").filter({ hasText: "테스트 작성" }).locator("svg").first()).toHaveClass(
    /lucide-circle(\s|$)/,
  );
  // 목업 14-02: "작업 1/3" + 진행 미터, 완료는 취소선 없이 흐린 글자, 진행 중은 정적 링(회전 없음)·굵게
  await expect(todo).toContainText("작업 1/3");
  await expect(todo.getByRole("meter")).toHaveAttribute("aria-valuenow", "33");
  await expect(todo.getByRole("listitem").filter({ hasText: "요구사항 정리" })).toHaveCSS(
    "text-decoration-line",
    "none",
  );
  const active = todo.getByRole("listitem").filter({ hasText: "로그인 폼 구현" });
  await expect(active.locator("[data-todo-active]")).toBeVisible();
  await expect(active).toHaveCSS("font-weight", "600");
  await expect(todo.locator(".animate-spin")).toHaveCount(0);
});

test("모델 버전: 메시지를 보내기 전에도 SDK 모델 ID에서 계열·버전 표시 (UX 3)", async ({ window }) => {
  await openProject(window);
  const bar = window.locator("[data-component=ConfigBar]");
  // 설정 기본값 "opus"(별칭)도 Opus 계열 항목으로 표시
  await expect(bar.getByRole("button", { name: "모델: Opus 5.5" })).toBeVisible({ timeout: 10_000 });
  await bar.getByRole("button", { name: /^모델:/ }).click();
  await expect(window.getByRole("menuitemradio", { name: /^Opus 5\.5/ })).toHaveAttribute("aria-checked", "true");
  await window.getByRole("menuitemradio", { name: /^Haiku 4\.5/ }).click();
  await expect(bar.getByRole("button", { name: "모델: Haiku 4.5" })).toBeVisible();
});

test("코드 카드: 언어 배지·구문 강조·줄 번호, 8줄 이상 숨길 때만 24줄로 접기 (UX 1)", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("코드 예시 보여줘");
  await input.press("Enter");
  const card = window.locator("[data-component=CodeBlock]");
  await expect(card).toBeVisible({ timeout: 10_000 });
  await expect(card).toContainText("TS");
  await expect(card).toHaveAttribute("data-highlighted", "", { timeout: 5_000 });
  await expect(card).not.toContainText("value40");
  await card.getByRole("button", { name: "16줄 더 보기" }).click();
  await expect(card).toContainText("value40");
  await expect(window.locator("[data-component=TurnMarker]")).toHaveText("Claude");
});

test("입력창: 줄이 늘면 높이가 자라고 최대 높이에서 멈춘 뒤 스크롤", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const height = async (): Promise<number> => (await input.boundingBox())?.height ?? 0;
  await input.fill("한 줄");
  const one = await height();
  await input.fill(Array.from({ length: 5 }, (_, i) => `줄 ${i + 1}`).join("\n"));
  const five = await height();
  expect(five).toBeGreaterThan(one + 40);
  await input.fill(Array.from({ length: 40 }, (_, i) => `줄 ${i + 1}`).join("\n"));
  expect(await height()).toBe(240);
  expect(await input.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  // 지우면 다시 줄어듦
  await input.fill("");
  expect(await height()).toBe(one);
});

test("긴 URL·경로처럼 공백 없는 메시지도 말풍선 안에서 줄바꿈되어 대화가 가로로 넘치지 않는다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const long = `https://example.com/${"a".repeat(400)}`;
  await input.fill(long);
  await input.press("Enter");
  // 가짜 Agent는 받은 메시지를 그대로 답함 → 사용자 말풍선·응답 본문 둘 다 검사
  await expect(window.locator("[data-component=Markdown]").last()).toContainText("받은 메시지", { timeout: 10_000 });
  const scroller = window.locator("[data-component=ChatScroll]");
  const overflow = await scroller.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const bubble = window.locator("[data-component=MessageRow] p").last();
  const [bubbleBox, scrollBox] = await Promise.all([bubble.boundingBox(), scroller.boundingBox()]);
  expect((bubbleBox?.x ?? 0) + (bubbleBox?.width ?? 0)).toBeLessThanOrEqual(
    (scrollBox?.x ?? 0) + (scrollBox?.width ?? 0),
  );
});

test("거부 사유 입력에서 ⌘⏎로 보내도 거부만 처리 (카드의 ⌘⏎ '항상 허용'으로 번지지 않음)", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");
  const dock = window.locator("[data-component=ApprovalDock]");
  await expect(dock.locator("[data-component=ApprovalCard][data-risk=R1]")).toBeVisible({ timeout: 10_000 });
  await window.keyboard.press("Enter");
  const bashCard = dock.locator("[data-component=ApprovalCard][data-risk=R2]");
  await expect(bashCard).toBeVisible({ timeout: 10_000 });
  await window.keyboard.press("Meta+Backspace");
  const reason = bashCard.getByRole("textbox", { name: "거부 사유" });
  await expect(reason).toBeFocused();
  await window.keyboard.type("지금은 안 돼요");
  // 입력 중 ⌘⌫는 macOS 기본(줄 앞까지 지우기)대로 글자를 지움
  await window.keyboard.press("Meta+Backspace");
  await expect(reason).toHaveValue("");
  await window.keyboard.type("지금은 테스트하지 마세요");
  await window.keyboard.press("Meta+Enter");
  await expect(dock.locator("[data-status=denied] [data-component=DenyReason]")).toHaveText(
    "사유: 지금은 테스트하지 마세요",
  );
  await window.waitForTimeout(300);
  await expect(dock.locator("[data-status=allowed]")).toHaveCount(1);
  await expect(dock.getByText(/항상/)).toHaveCount(0);
});

test("마지막 승인을 결정하면 포커스는 입력창으로 (버튼이 사라져 body로 떨어지지 않음)", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");
  const dock = window.locator("[data-component=ApprovalDock]");
  await expect(dock.locator("[data-component=ApprovalCard][data-risk=R1]")).toBeVisible({ timeout: 10_000 });
  await window.keyboard.press("Enter");
  // 다음 카드가 나타나면 그 카드가 포커스를 받음
  const bashCard = dock.locator("[data-component=ApprovalCard][data-risk=R2]");
  await expect(bashCard.getByRole("button", { name: /이번만 허용/ })).toBeFocused({ timeout: 10_000 });
  await window.keyboard.press("Enter");
  await expect(input).toBeFocused();
});

test("편집기에서 입력 중에 승인 카드가 나타나면 포커스를 가져가지 않음 (⏎가 '이번만 허용'이 되지 않게), ⌘⇧A로 카드로", async ({
  app,
  window,
}) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /README/ }).dblclick();
  const editor = window.locator(".monaco-editor").first();
  await expect(editor).toBeVisible({ timeout: 15_000 });
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  // 한참 일하다 승인을 요청하는 시나리오: 그 사이 편집기로 가서 입력
  await input.fill("늦은 승인 해줘");
  await input.press("Enter");
  await editor.locator(".view-line").first().click();
  await window.keyboard.type("typing ");
  const card = window.locator("[data-component=ApprovalCard][data-risk=R1]");
  await expect(card).toBeVisible({ timeout: 10_000 });
  const inEditor = () => window.evaluate(() => document.activeElement?.closest(".monaco-editor") !== null);
  expect(await inEditor()).toBe(true);
  await window.keyboard.press("Enter");
  await window.waitForTimeout(300);
  await expect(window.locator("[data-status=allowed]")).toHaveCount(0);
  // 키보드로 카드에 가는 길: ⌘⇧A (카드 밖에 있을 때만 키캡 힌트)
  const hint = card.getByText("⌘⇧A");
  await expect(hint).toBeVisible();
  await runMenuCommand(app, "chat.focusPending");
  await expect(card.getByRole("button", { name: /이번만 허용/ })).toBeFocused();
  await expect(hint).toBeHidden();
  await window.keyboard.press("Enter");
  await expect(window.locator("[data-status=allowed]")).toHaveCount(1);
});

// Write는 새 파일 만들기와 기존 파일 통째로 바꾸기가 다름: 덮어쓰면 지금 내용이 사라진다는 사실을 카드에
test("Write 승인 카드: 있는 파일이면 '덮어쓰려고' + 내용 전체를 바꾼다는 안내, 새 파일이면 '새 파일을 만들려고'", async ({
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const card = window.locator("[data-component=ApprovalDock] [data-component=ApprovalCard]");

  await input.fill("덮어쓰기 승인 테스트");
  await input.press("Enter");
  await expect(card).toContainText("파일을 덮어쓰려고 합니다", { timeout: 10_000 });
  await expect(card.locator("[data-component=OverwriteNote]")).toHaveText(
    "지금 파일 내용 전체를 위 내용으로 바꿉니다.",
  );
  // 지운 줄 수는 모름: "−0"을 보이지 않음 (지금 내용이 비교에 없음)
  await expect(card.locator("[data-component=DiffStat]")).toHaveText("+1");
  await expect(card).not.toContainText("−0");
  await card.getByRole("button", { name: /이번만 허용/ }).click();
  await expect(card.filter({ hasText: "승인 필요" })).toHaveCount(0, { timeout: 10_000 });
  // 결정 후 대화의 도구 카드도 지운 줄 수를 지어내지 않음
  const toolCard = window.locator("[data-component=ChatPanel] [data-component=ToolCard]").last();
  await expect(toolCard.locator("[data-component=DiffStat]")).toHaveText("+1");
  await expect(toolCard).not.toContainText("−0");

  await input.fill("새 파일 승인 테스트");
  await input.press("Enter");
  await expect(card.filter({ hasText: "새 파일을 만들려고 합니다" })).toBeVisible({ timeout: 10_000 });
  await expect(window.locator("[data-component=OverwriteNote]")).toHaveCount(0);
});

// CH-17: "이 대화에서 항상 허용"으로 무엇을 묻지 않게 했는지 보고, 응답이 끝난 뒤 한 번에 해제 (대화는 이어서)
test("권한 모드 메뉴: 이 대화에서 항상 허용한 규칙 목록, 응답 중엔 해제 막고 끝나면 모두 해제", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");
  const dock = window.locator("[data-component=ApprovalDock]");
  await expect(dock.locator("[data-component=ApprovalCard][data-risk=R1]")).toBeVisible({ timeout: 10_000 });
  await window.keyboard.press("Enter");
  const bashCard = dock.locator("[data-component=ApprovalCard][data-risk=R2]");
  await expect(bashCard).toBeVisible({ timeout: 10_000 });
  await bashCard.getByRole("button", { name: "이 대화에서 항상 허용" }).click();
  await expect(dock.getByText("허용됨 · 이 대화에서 항상")).toBeVisible();
  // 무엇을 넓게 허용했는지 결정 줄에 남김 (목업 06-04 "Bash(npm install:*)")
  await expect(dock.locator("[data-status=allowedSession] [data-component=ApprovedScope]")).toHaveText(
    "Bash(npm test:*)",
  );

  const bar = window.locator("[data-component=ConfigBar]");
  await bar.getByRole("button", { name: /^권한 모드:/ }).click();
  const rules = window.locator("[data-component=SessionRules]");
  await expect(rules).toContainText("Bash(npm test:*)");
  await expect(window.getByRole("menuitem", { name: /모두 해제 · 응답이 끝난 뒤/ })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await window.keyboard.press("Escape");

  await input.click();
  await window.getByRole("button", { name: "중단" }).click();
  await expect(window.locator("[data-component=ChatPanel] [data-component=InterruptDivider]")).toBeVisible({
    timeout: 5_000,
  });
  await bar.getByRole("button", { name: /^권한 모드:/ }).click();
  await window.getByRole("menuitem", { name: /모두 해제 \(대화는 이어서\)/ }).click();
  await bar.getByRole("button", { name: /^권한 모드:/ }).click();
  await expect(rules).toHaveCount(0, { timeout: 10_000 });
});

// '항상 허용'이 무엇을 바꾸는지 결정 전에, 모드가 바뀌면 설정 바도 실제 모드로
test("승인 카드 '항상 허용'의 범위(규칙·모드)를 알리고, Edit을 항상 허용하면 설정 바가 편집 자동 승인으로", async ({
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");
  const dock = window.locator("[data-component=ApprovalDock]");
  const editCard = dock.locator("[data-component=ApprovalCard][data-risk=R1]");
  const always = editCard.getByRole("button", { name: "이 대화에서 항상 허용" });
  await expect(always).toHaveAttribute("aria-description", "이 대화에서 묻지 않음: 권한 모드 편집 자동 승인", {
    timeout: 10_000,
  });
  await always.click();
  await expect(
    window.locator("[data-component=ConfigBar]").getByRole("button", { name: "권한 모드: 편집 자동 승인" }),
  ).toBeVisible();
  const bashCard = dock.locator("[data-component=ApprovalCard][data-risk=R2]");
  await expect(bashCard.getByRole("button", { name: "이 대화에서 항상 허용" })).toHaveAttribute(
    "aria-description",
    "이 대화에서 묻지 않음: Bash(npm test:*)",
    { timeout: 10_000 },
  );
});

// Plan 모드에서 계획을 승인하면 CLI가 Plan을 나감: 설정 바도 CLI가 알려 준 실제 모드로 (Plan에 머물러 보이지 않게)
test("Plan 모드에서 계획을 승인하면 설정 바가 기본 모드로 돌아온다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const bar = window.locator("[data-component=ConfigBar]");
  await input.click();
  await input.press("Shift+Tab");
  await input.press("Shift+Tab");
  await expect(bar.getByRole("button", { name: "권한 모드: Plan" })).toBeVisible();
  await input.fill("계획 승인 해줘");
  await input.press("Enter");
  const card = window.locator("[data-component=ApprovalDock] [data-component=ApprovalCard]");
  await expect(card).toContainText("계획 검토이 계획대로 진행할까요?", { timeout: 10_000 });
  // 계획 승인은 위험한 실행이 아님: Plan 모드 색(--info) 테두리·아이콘, 환기(Glow) 없음, 내부 도구 이름 없음 (목업 06-09)
  await expect(card).toHaveAttribute("data-risk", "R1");
  await expect(card).toHaveAttribute("data-plan", "true");
  await expect(card).not.toHaveAttribute("data-approval-glow");
  const infoColor = await bar
    .getByRole("button", { name: "권한 모드: Plan" })
    .locator("svg")
    .first()
    .evaluate((el) => getComputedStyle(el).color);
  expect(await card.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(infoColor);
  await expect(card).not.toContainText("ExitPlanMode");
  // 모드가 바뀌는 중에도 init·status가 Plan을 유지
  await expect(bar.getByRole("button", { name: "권한 모드: Plan" })).toBeVisible();
  // 계획 승인은 "허용"이 아니라 진행 여부: CLI처럼 진행 / 진행·편집 자동 승인 / 계속 계획
  await expect(card.getByRole("button", { name: /계속 계획…/ })).toBeVisible();
  await expect(card.getByRole("button", { name: /진행 · 편집 자동 승인/ })).toBeVisible();
  await card.getByRole("button", { name: /계획대로 진행/ }).click();
  await expect(bar.getByRole("button", { name: "권한 모드: 기본" })).toBeVisible({ timeout: 10_000 });
  // 대화의 도구 줄도 진행의 말로, 내부 도구 이름 없이 (결정 한 줄은 턴이 끝나면 정리됨)
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.locator("[data-component=ToolLine]").filter({ hasText: "계획 검토" })).toHaveCount(1);
  await expect(chat).not.toContainText("ExitPlanMode");
});

// MCP 도구 승인: 내부 서버 이름만이 아니라 어떤 도구를 어떤 인자로 실행하는지 결정 전에
test("MCP 도구 승인 카드: 하려는 일 · 서버·도구 · 인자", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("MCP 승인 테스트");
  await input.press("Enter");
  const card = window.locator("[data-component=ApprovalDock] [data-component=ApprovalCard]");
  await expect(card).toContainText("MCP 도구를 실행하려고 합니다", { timeout: 10_000 });
  await expect(card.locator("[data-component=ApprovalTarget]")).toContainText("github");
  await expect(card.locator("[data-component=ApprovalTarget]")).toContainText("create_issue");
  await expect(card.locator("[data-component=ApprovalArgs]")).toContainText('"title": "로그인 버그"');
  // MCP는 앱 머리글이 일반적이라 SDK 문구를 보조 설명으로 남김
  await expect(card.locator("[data-component=ApprovalSdkTitle]")).toBeVisible();
});

// 위험 명령 승인 (목업 06-03 R3): 체인 안 어느 조각이 파괴적인지 밑줄, 무엇이 사라지는지 + 되돌릴 수 없음
test("위험 명령 승인 카드: 파괴 조각 물결 밑줄 · 결과 경고 · 항상 허용 없음 · 기본 포커스 거부", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("위험 명령 승인 해줘");
  await input.press("Enter");
  const card = window.locator("[data-component=ApprovalDock] [data-component=ApprovalCard]");
  await expect(card).toHaveAttribute("data-risk", "R3", { timeout: 10_000 });
  await expect(card).toContainText("위험한 명령되돌릴 수 없는 명령을 실행하려고 합니다");
  // 안전한 조각(npm run build)은 밑줄 없이, 파괴 조각만
  const command = card.locator("[data-component=DestructiveCommand]");
  await expect(command).toContainText("npm run build && rm -rf dist && git push --force");
  await expect(command.locator("mark")).toHaveText(["rm -rf dist", "git push --force"]);
  await expect(command.locator("mark").first()).toHaveCSS("text-decoration-style", "wavy");
  await expect(card.locator("[data-component=DestructiveWarning]")).toHaveText(
    "휴지통을 거치지 않고 영구 삭제합니다: dist. 원격 브랜치 기록을 덮어씁니다. 원격의 다른 커밋이 사라질 수 있습니다. 되돌릴 수 없습니다.",
  );
  await expect(card.getByRole("button", { name: /항상 허용/ })).toHaveCount(0);
  await expect(card.getByRole("button", { name: /거부…/ })).toBeFocused();
});

// 자동 거부 사유와 CLI 안전 힌트(defaultToNo): 왜 막혔는지 보이고, 한 키로 허용되지 않음
test("자동 거부는 사유와 함께, 안전 힌트 승인은 기본 포커스 거부 · ⌘⏎로 허용되지 않음", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("안전 힌트 승인 해줘");
  await input.press("Enter");
  const card = window.locator("[data-component=ApprovalDock] [data-component=ApprovalCard]");
  await expect(card).toBeVisible({ timeout: 10_000 });
  await expect(window.locator("[data-status=declined]").first()).toHaveText(
    "자동 거부 · 자동 모드 분류기: 계정 정보를 읽는 명령",
  );
  const deny = card.getByRole("button", { name: /거부…/ });
  await expect(deny).toBeFocused();
  // 항상 허용은 직접 눌러야 함
  await expect(card.getByRole("button", { name: /항상 허용/ })).toBeVisible();
  await deny.press("Meta+Enter");
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("data-risk", /R[12]/);
  await card.getByRole("button", { name: "이번만 허용" }).click();
  await expect(card).toHaveCount(0);
});

// 대화 중 effort는 바로 적용: "다음 대화부터" 안내가 없음 (thinking만)
test("대화 중 effort를 바꾸면 다음 대화 안내가 없고, thinking은 안내", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("안녕");
  await input.press("Enter");
  await expect(window.getByText("받은 메시지: 안녕").first()).toBeVisible({ timeout: 10_000 });
  const bar = window.locator("[data-component=ConfigBar]");
  await bar.getByRole("button", { name: /^effort:/ }).click();
  await window.getByRole("menuitemradio", { name: /^low/ }).click();
  await expect(bar.getByRole("button", { name: "effort: low" })).toBeVisible();
  await expect(bar).not.toContainText("다음 대화부터");
  await bar.getByRole("button", { name: "thinking", exact: true }).click();
  await expect(bar).toContainText("thinking은 다음 대화부터 적용됩니다");
});

// 창 비활성 (목업 06-12): 트리 선택·전송 버튼은 회색이 되지만 승인 카드는 활성 색 유지 — 회색 주 버튼은 비활성처럼 보임
test("창이 비활성이어도 승인 카드의 주 버튼은 활성 액센트, 다른 곳은 비활성 색", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("MCP 승인 테스트");
  await input.press("Enter");
  const allow = window.locator("[data-component=ApprovalDock]").getByRole("button", { name: /이번만 허용/ });
  await expect(allow).toBeVisible({ timeout: 10_000 });
  await window.evaluate(() => document.documentElement.setAttribute("data-window-focus", "blur"));
  // 변수 값을 실제 색으로 (같은 문서에서 계산)
  const colors = await window.evaluate(() => {
    const probe = (name: string): string => {
      const element = document.createElement("div");
      element.style.background = `var(${name})`;
      document.body.append(element);
      const color = getComputedStyle(element).backgroundColor;
      element.remove();
      return color;
    };
    return { active: probe("--accent-fill-active"), outside: probe("--accent-fill") };
  });
  expect(colors.outside).not.toBe(colors.active);
  await expect(allow).toHaveCSS("background-color", colors.active);
});

// Approval Glow (DS 8.3, 목업 06-01): 승인 카드가 나타나면 2s 주기 3회 환기, 창이 비활성이면 멈췄다가 돌아오면 이어서
test("승인 카드는 Approval Glow 2s × 3회, 창이 비활성이면 멈춤", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("MCP 승인 테스트");
  await input.press("Enter");
  const card = window.locator("[data-component=ApprovalDock] section[data-component=ApprovalCard]");
  await expect(card).toBeVisible({ timeout: 10_000 });
  await expect(card).toHaveCSS("animation-name", "approval-glow");
  await expect(card).toHaveCSS("animation-duration", "2s");
  await expect(card).toHaveCSS("animation-iteration-count", "3");
  await window.evaluate(() => document.documentElement.setAttribute("data-window-focus", "blur"));
  await expect(card).toHaveCSS("animation-play-state", "paused");
  await window.evaluate(() => document.documentElement.setAttribute("data-window-focus", "focus"));
  await expect(card).toHaveCSS("animation-play-state", "running");
});

// 목업 06-10b: 승인을 묻지 않고 실행된 위험 명령(전체 허용 모드·허용 규칙)은 카드에 "승인 없이 실행됨" 흔적
test("승인 없이 실행된 위험 명령 카드에 '승인 없이 실행됨', 승인받은 위험 명령에는 없음", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("승인 없이 지워줘");
  await input.press("Enter");
  const card = window.locator("[data-component=ToolCard][data-risk=R3]");
  await expect(card).toBeVisible({ timeout: 10_000 });
  await expect(card.locator("[data-component=UnapprovedBadge]")).toHaveText("승인 없이 실행됨");
  await expect(window.locator("[data-component=TurnProgress]")).toHaveCount(0, { timeout: 10_000 });

  // 승인받고 실행한 위험 명령은 흔적 없음
  await input.fill("위험 명령 승인 해줘");
  await input.press("Enter");
  await window
    .locator("[data-component=ApprovalDock]")
    .getByRole("button", { name: /이번만 허용/ })
    .click();
  await expect(window.locator("[data-component=ToolCard][data-risk=R3]")).toHaveCount(2, { timeout: 10_000 });
  await expect(window.locator("[data-component=UnapprovedBadge]")).toHaveCount(1);
});

// 승인 대기열 (목업 06-06): 병렬 도구 승인은 카드를 하나씩 — 활성 카드 "1 / 2", 뒤는 버튼 없는 한 줄
test("승인 두 건은 하나씩: 활성 카드 1 / 2, 다음 승인은 한 줄, 결정하면 다음이 펼쳐짐", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("승인 두 건 해줘");
  await input.press("Enter");
  const dock = window.locator("[data-component=ApprovalDock]");
  const queued = dock.locator("[data-component=QueuedApproval]");
  await expect(queued).toHaveCount(1, { timeout: 10_000 });
  // 펼친 카드는 하나, 버튼도 그 카드에만
  await expect(dock.locator("section[data-component=ApprovalCard]")).toHaveCount(1);
  await expect(dock.getByRole("button", { name: /이번만 허용/ })).toHaveCount(1);
  await expect(dock.locator("[data-component=ApprovalPosition]")).toHaveText("1 / 2");
  await expect(dock.locator("section[data-component=ApprovalCard]")).toContainText("새 파일을 만들려고 합니다");
  await expect(queued).toContainText("다음 승인");
  await expect(queued).toContainText("npm install zod --save");
  await expect(queued).toContainText("2 / 2");
  await expect(window.locator("[data-component=TurnProgress]")).toContainText("승인 대기 2건");
  // 앞 카드를 결정하면 다음 카드가 펼쳐지고 포커스를 받음
  await dock.getByRole("button", { name: /이번만 허용/ }).click();
  await expect(queued).toHaveCount(0);
  const next = dock.locator("section[data-component=ApprovalCard]");
  await expect(next).toContainText("명령을 실행하려고 합니다");
  await expect(next.locator("[data-component=ApprovalPosition]")).toHaveText("2 / 2");
  await expect(next.getByRole("button", { name: /이번만 허용/ })).toBeFocused();
  await expect(window.locator("[data-component=TurnProgress]")).not.toContainText("2건");
});

// 새 대화를 누르고 이전 세션 정리(최대 2초)가 끝나기 전에 보내도 메시지가 사라지지 않음
test("새 대화 직후 바로 보낸 메시지는 이전 세션 정리를 기다렸다가 새 대화로 보내진다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("여러 질문해 줘");
  await input.press("Enter");
  await expect(window.locator("[data-component=QuestionCard]")).toBeVisible({ timeout: 10_000 });
  await window.keyboard.press("Escape");
  await window.getByRole("button", { name: "새 대화" }).first().click();
  // 아직 응답 중이면 멈출지 확인 (조용히 멈추지 않음) — 확인한 직후 바로 보내도 사라지지 않아야 함
  const confirm = window.getByRole("alertdialog").getByRole("button", { name: "멈추고 새 대화" });
  await confirm.waitFor({ state: "visible", timeout: 2_000 }).then(
    () => confirm.click(),
    () => undefined,
  );
  await input.fill("에이전트 실행");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.locator("[data-component=AssistantTurn]").first()).toContainText("에이전트 실행", {
    timeout: 10_000,
  });
  await expect(window.getByText("진행 중인 대화가 없습니다", { exact: false })).toHaveCount(0);
});

// 동작 줄이기: 장식 애니메이션은 멈추되 진행 표시(회전)는 계속 (한 바퀴 뒤 멈추면 작업이 끝난 것처럼 보임)
test("동작 줄이기에서도 실행 중 표시는 계속 돈다", async ({ window }) => {
  await window.emulateMedia({ reducedMotion: "reduce" });
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("에이전트 실행");
  await input.press("Enter");
  const spinner = window.locator("[data-component=ToolCard] .animate-spin").first();
  await expect(spinner).toBeVisible({ timeout: 10_000 });
  expect(await spinner.evaluate((node) => getComputedStyle(node).animationIterationCount)).toBe("infinite");
});

// 응답 복사: 끝난 턴에 올리면 "복사", 본문 마크다운이 클립보드로 (생각·도구 제외)
test("끝난 턴의 응답을 복사하면 본문이 클립보드로", async ({ app, window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("안녕");
  await input.press("Enter");
  const turn = window.locator("[data-component=AssistantTurn]").last();
  await expect(turn.locator("[data-component=Markdown]").last()).toHaveText("받은 메시지: 안녕", { timeout: 10_000 });
  await turn.hover();
  const copy = turn.getByRole("button", { name: "응답 복사" });
  await copy.click();
  await expect(copy).toContainText("복사됨");
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe("받은 메시지: 안녕");
});

// 대화에서 찾기 (⌘F): 사용자 메시지·본문에서 턴 단위로 이동, 결과 강조, Esc로 닫으면 입력창으로
test("대화에서 찾기: ⌘F로 열고 ⏎로 다음 턴, Esc로 닫기", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  const chat = window.locator("[data-component=ChatPanel]");
  await ["사과", "배", "사과 주스"].reduce<Promise<void>>(async (previous, text) => {
    await previous;
    await expect(input).toBeEnabled({ timeout: 10_000 });
    await input.fill(text);
    await input.press("Enter");
    await expect(chat.getByText(`받은 메시지: ${text}`)).toBeVisible({ timeout: 10_000 });
  }, Promise.resolve());

  await input.click();
  await input.press("Meta+f");
  const find = chat.getByRole("textbox", { name: "대화에서 찾기" });
  await expect(find).toBeFocused();
  await find.fill("사과");
  const bar = chat.locator("[data-component=ChatFind]");
  await expect(bar).toContainText("턴 1/2");
  await find.press("Enter");
  await expect(bar).toContainText("턴 2/2");
  await find.press("Enter");
  await expect(bar).toContainText("턴 1/2");
  // 결과 강조 (DOM을 바꾸지 않는 CSS Custom Highlight)
  await expect.poll(() => window.evaluate(() => CSS.highlights.get("chat-find")?.size ?? 0)).toBeGreaterThan(0);
  await find.fill("없는 말");
  await expect(bar).toContainText("결과 없음");
  await find.press("Escape");
  await expect(bar).toHaveCount(0);
  await expect(input).toBeFocused();
  // 강조는 다음 프레임에 지움
  await expect.poll(() => window.evaluate(() => CSS.highlights.has("chat-find"))).toBe(false);
});

// 응답 중·승인 대기에 새 대화를 누르면 조용히 멈추지 않고 확인 (취소하면 그대로, 확인하면 새 대화)
test("응답 중에 새 대화를 누르면 멈출 것을 알리고 확인한 뒤에만 새 대화", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");
  const approval = window.locator("[data-component=ApprovalDock] [data-component=ApprovalCard]").first();
  await expect(approval).toBeVisible({ timeout: 10_000 });

  const newChat = window.getByRole("button", { name: "새 대화" }).first();
  await newChat.click();
  const dialog = window.getByRole("alertdialog", { name: "지금 대화를 멈추고 새 대화를 시작할까요?" });
  await expect(dialog).toContainText("진행 중인 응답이 중단되고, 승인을 기다리는 요청 1개가 취소됩니다.");
  await expect(dialog).toContainText("지금 대화는 대화 목록에서 이어갈 수 있습니다.");
  await expect(dialog.getByRole("button", { name: "취소" })).toBeFocused();
  await dialog.getByRole("button", { name: "취소" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(approval).toBeVisible();

  await newChat.click();
  await window.getByRole("alertdialog").getByRole("button", { name: "멈추고 새 대화" }).click();
  await expect(window.locator("[data-component=EmptyChat]")).toBeVisible({ timeout: 10_000 });
});

// 로그인 만료 (목업 05 "안내 / 인증 오류"): CLI 영어 안내("Not logged in · Please run /login") 대신 원인 + 다음 행동,
// "터미널에서 로그인"은 앱 안 터미널에 claude를 입력해 둠 (사전 점검과 같은 길)
test("로그인이 만료되면 영어 오류 대신 안내 카드, 터미널에서 로그인으로 이어짐", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 만료 확인");
  await input.press("Enter");
  const notice = window.locator("[data-component=TurnFailureNotice]");
  await expect(notice).toContainText("Claude Code 로그인이 만료되었습니다", { timeout: 10_000 });
  await expect(notice).toContainText("/login으로 다시 로그인한 뒤 메시지를 다시 보내세요.");
  // 거부돼 끝난 턴 = 실패 (목업 05 danger + octagon-alert, DS 9.3)
  await expect(notice.locator("[data-icon]").first()).toHaveAttribute("data-icon", "blocked");
  await expect(notice).toHaveClass(/bg-danger-subtle/);
  // 배너·알림 반경 (DS --radius-lg, 같은 대화의 오류 줄과 같게)
  await expect(notice).toHaveClass(/rounded-lg/);
  await expect(window.locator("[data-component=ChatPanel]")).not.toContainText("Not logged in");

  await notice.getByRole("button", { name: "터미널에서 로그인" }).click();
  const screen = window.locator("[data-component=TerminalPanel] .xterm-rows").first();
  await expect(screen).toContainText("claude", { timeout: 10_000 });
});

// 목업 05-09: 도는 명령을 중단하면 카드는 "중단됨"(돌던 표시가 남지 않음), 구분선은 무엇으로 멈췄는지
test("중단: 돌던 명령 카드는 '중단됨', 구분선은 '사용자가 중단함 · 중단 버튼'", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const chat = window.locator("[data-component=ChatPanel]");

  await input.fill("멈추지 않는 명령 실행해줘");
  await input.press("Enter");
  const card = chat.locator("[data-component=ToolCard]").filter({ hasText: "npm run watch" }).first();
  await expect(card.locator(".animate-spin")).toHaveCount(1, { timeout: 10_000 });
  await window.getByRole("button", { name: "중단" }).click();
  const divider = chat.locator("[data-component=InterruptDivider]");
  await expect(divider).toHaveText("사용자가 중단함 · 중단 버튼", { timeout: 5_000 });
  await expect(card.locator("[data-status=declined]")).toHaveText("중단됨");
  await expect(card.locator(".animate-spin")).toHaveCount(0);

  // 중단 버튼으로 멈추면 그렇게
  await input.fill("멈추지 않는 명령 다시");
  await input.press("Enter");
  await expect(chat.locator(".animate-spin").first()).toBeVisible({ timeout: 10_000 });
  await window.locator("[data-component=Composer]").getByRole("button", { name: "중단" }).click();
  await expect(divider.last()).toHaveText("사용자가 중단함 · 중단 버튼", { timeout: 5_000 });
});

// MN: 입력창 진행 표시의 경과 시간은 1분이 넘으면 "1분 5초" (작업 탭·대화 개요와 같은 표기 — "65초"가 아니라)
test("입력창 경과 시간: 1분이 넘으면 '1분 N초'로", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  // 가짜 시계: 턴이 시작된 뒤 만들어지는 1초 타이머를 앞당김
  await window.clock.install();
  await input.fill("멈추지 않는 명령 실행해줘");
  await input.press("Enter");
  const progress = window.locator("[data-component=TurnProgress]");
  await expect(progress).toBeVisible({ timeout: 10_000 });
  await window.clock.runFor(65_000);
  await expect(progress).toContainText(/1분 \d+초$/);
  await window.getByRole("button", { name: "중단" }).click();
});

// 목업 14-10: 1초 이상 걸린 훅은 따로 경고 줄(이름·걸린 시간, 툴팁에 할 일), 빠른 훅은 통과 한 줄로
test("느린 훅: 1초 넘게 걸린 훅은 '느린 hook · 이름 · 1.2초' 경고 줄, 빠른 훅은 통과 줄로", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("느린 훅 보여줘");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("빌드했습니다.")).toBeVisible({ timeout: 10_000 });
  const card = chat.locator("[data-component=ToolCard]").filter({ hasText: "npm run build" });
  const slow = card.locator("[data-component=SlowHookLine]");
  await expect(slow).toHaveText(/^느린 hook· PostToolUse:Bash· 1\.\d초$/);
  await expect(slow).toHaveAttribute("title", /settings\.json의 hooks/);
  await expect(card.locator("[data-component=HookLines]")).toContainText("hook 통과 · PreToolUse:Bash");
});

// CH-15: 훅 결과를 그 도구 카드 아래 한 줄로 — 통과는 묶고, 막은 훅은 이유와 함께
test("도구 훅 결과: 통과는 한 줄로 묶고, 막은 훅은 이름·이유를 그 카드 아래에", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("훅 실행");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("훅이 막아 다른 방법을 쓰겠습니다.")).toBeVisible({ timeout: 10_000 });
  const lint = chat.locator("[data-component=ToolCard]").filter({ hasText: "npm run lint" });
  await expect(lint.locator("[data-component=HookLines]")).toHaveText("hook 2개 통과");
  const blocked = chat.locator("[data-component=ToolCard]").filter({ hasText: "rm -rf dist" });
  const line = blocked.locator("[data-component=HookLines]");
  await expect(line).toContainText("hook이 막음");
  await expect(line).toContainText("PreToolUse:Bash");
  // 이유는 첫 줄만 보이고 전체는 툴팁
  await expect(line).toContainText("rm -rf는 이 저장소에서 막혀 있습니다.");
  await expect(line).not.toContainText("npm run clean");
  await expect(line.locator("p").first()).toHaveAttribute("title", /npm run clean/);
  // 도구 실패가 아니라 규칙이 막은 것: 머리 줄 "막힘"(중립), CLI 오류 문구는 되풀이하지 않음
  await expect(blocked.locator("[data-status=blocked]")).toHaveText("막힘");
  await expect(blocked).not.toContainText("실패");
  await expect(blocked).not.toContainText("hook error");
});

// 목업 01 SessionInit: 첫 메시지를 보낸 뒤 세션이 시작될 때까지 — 보낸 메시지가 대화에 바로 보이고 "세션 준비 중"
// (예전엔 빈 대화 안내가 그대로고 메시지는 입력창 위 "대기 중"에만 있어 보내지 않은 듯 보였음)
test("세션 준비 중: 첫 메시지를 바로 대화에 보이고 준비 상태를 알린 뒤, 세션이 시작되면 턴으로 바뀜", async ({
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("느리게 시작해 줘");
  await input.press("Enter");

  const starting = window.locator("[data-component=SessionStarting]");
  await expect(starting).toBeVisible({ timeout: 2_000 });
  await expect(starting.locator("[data-component=UserMessage]")).toContainText("느리게 시작해 줘");
  await expect(starting.getByRole("status")).toContainText("세션 준비 중");
  await expect(window.locator("[data-component=EmptyChat]")).toHaveCount(0);
  // 입력창 위 "대기 중" 줄과 겹쳐 두 번 보이지 않음
  await expect(window.locator("[data-component=QueuedMessage]")).toHaveCount(0);

  // 세션 시작(init) → 일반 턴
  await expect(starting).toHaveCount(0, { timeout: 10_000 });
  await expect(window.locator("[data-component=ChatScroll] [data-component=UserMessage]")).toContainText(
    "느리게 시작해 줘",
  );
});

// 목업 05-12 턴 메타: 끝난 턴에 마우스를 올리면 걸린 시간 · 입력/출력 토큰 + 복사 (비용은 구독 로그인에서 실제 청구가 아니라 쓰지 않음)
test("턴 메타: 끝난 턴에 올리면 걸린 시간과 토큰, 자리는 미리 잡혀 있음", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("안녕");
  await input.press("Enter");
  const turn = window.locator("[data-component=AssistantTurn]").last();
  await expect(turn.locator("[data-component=Markdown]").last()).toHaveText("받은 메시지: 안녕", { timeout: 10_000 });
  const meta = turn.locator("[data-component=TurnMeta]");
  await expect(meta).toHaveText(/4\.2초 · 입력 120 · 출력 48 토큰/);
  await expect(meta).not.toContainText("$");
  // hover 전에는 투명하지만 자리는 잡혀 있음 (보일 때 흔들리지 않게)
  await window.mouse.move(0, 0);
  await expect.poll(() => meta.evaluate((node) => getComputedStyle(node).opacity)).toBe("0");
  const before = await meta.boundingBox();
  await turn.hover();
  await expect.poll(() => meta.evaluate((node) => getComputedStyle(node).opacity)).toBe("1");
  expect((await meta.boundingBox())?.height).toBe(before?.height);
  await expect(meta.getByRole("button", { name: "응답 복사" })).toBeVisible();
});

// 목업 07-09b: 응답 중에 모델을 바꾸면 적용 시점을 토스트로 — 지금 응답은 이전 모델로 끝까지, 다음 턴부터 새 모델
test("응답 중 모델을 바꾸면 '다음 턴부터' 토스트 (지금 응답은 이전 모델로 끝까지)", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("긴 명령 보여줘");
  await input.press("Enter");
  await expect(window.getByRole("button", { name: "중단" })).toBeVisible({ timeout: 10_000 });

  const bar = window.locator("[data-component=ConfigBar]");
  await bar.getByRole("button", { name: /^모델:/ }).click();
  await window.getByRole("menuitemradio", { name: /^Sonnet 5/ }).click();
  const toast = window.locator("[data-component=Toast]").filter({ hasText: "다음 턴부터 Sonnet 5" });
  await expect(toast).toBeVisible();
  await expect(toast).toContainText("지금 응답은 이전 모델(Opus 5.5)로 끝까지 진행합니다.");
  await expect(bar.getByRole("button", { name: "모델: Sonnet 5" })).toBeVisible();
});

// 목업 05-08: API 재시도는 원인·몇 번째/최대·남은 초 + 원인 한 문장, 진행 줄은 재시도 대기, 응답이 다시 오면 "연결됨" 한 줄
test("API 재시도: 과부하 안내(2/10)·원인·진행 줄 재시도 대기, 응답이 오면 '재시도 2회 후 연결됨'", async ({
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("재시도 보여줘");
  await input.press("Enter");
  const notice = window.locator("[data-component=RetryNotice]");
  await expect(notice).toContainText("API 과부하로 재시도 중 (2/10)", { timeout: 10_000 });
  await expect(notice).toContainText("Anthropic API가 과부하 상태입니다 (529). 자동으로 다시 시도합니다.");
  await expect(notice).toContainText(/\d초 후/);
  await expect(window.locator("[data-component=TurnProgress]")).toContainText("재시도 대기 2/10");
  // 헤더도 생각 중(움직이는 점)이 아니라 정지된 재시도 표시
  const header = window.locator("[data-component=ChatHeader]");
  await expect(header.getByRole("status", { name: "API 재시도 대기" })).toBeVisible();
  // 응답이 다시 오기 시작하면 경고는 사라지고 연결됨 기록 (턴 끝까지 경고가 남지 않음)
  await expect(window.getByText("연결되어 답합니다.").first()).toBeVisible({ timeout: 10_000 });
  await expect(notice).toHaveCount(0);
  await expect(window.locator("[data-component=RetryRecovered]")).toHaveText("재시도 2회 후 연결됨 · 4초 지연");
  // 결과 알림 = circle-check (메뉴 체크 표시가 아님)
  await expect(window.locator("[data-component=RetryRecovered] [data-icon]")).toHaveAttribute(
    "data-icon",
    "resultSuccess",
  );
  await expect(header.getByRole("status", { name: "API 재시도 대기" })).toHaveCount(0);
});

// 목업 05-05: thinking 줄은 생각하는 동안 경과("생각 중… 1초"), 끝나면 걸린 시간("2초 동안 생각함")
test("thinking 줄은 생각하는 동안 경과를, 끝나면 몇 초 동안 생각했는지 보여 준다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("오래 생각해줘");
  await input.press("Enter");
  const thinking = window.locator("[data-component=ThinkingBlock]").last();
  await expect(thinking).toContainText(/생각 중… [12]초/, { timeout: 5_000 });
  // 조각은 1.1초 간격 세 번 → 약 2.2초
  await expect(thinking).toContainText("2초 동안 생각함", { timeout: 5_000 });
  await expect(window.locator("[data-component=ChatPanel]")).toContainText("다 생각했습니다.");
});

// 목업 05-10 제목 위계: 채팅 답의 h1~h3은 한 단계(본문보다 크게), h4는 본문 크기 굵게 — 예전엔 h3이 본문보다 작고 h4는 본문과 같았음
test("채팅 답의 제목은 본문보다 크고, #·###은 같은 단계, ####은 본문 크기 굵게", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("제목 있는 답 보여줘");
  await input.press("Enter");
  const answer = window.locator("[data-component=ChatPanel] [data-component=Markdown]").last();
  await expect(answer).toContainText("세부 내용입니다.", { timeout: 10_000 });
  const style = (selector: string) =>
    answer
      .locator(selector)
      .first()
      .evaluate((node) => {
        const computed = getComputedStyle(node);
        return { size: Number.parseFloat(computed.fontSize), weight: Number(computed.fontWeight) };
      });
  const [h1, h3, h4, p] = await Promise.all([style("h1"), style("h3"), style("h4"), style("p")]);
  expect(h1.size).toBe(h3.size);
  expect(h3.size).toBeGreaterThan(p.size);
  expect(h3.weight).toBeGreaterThanOrEqual(600);
  expect(h4.size).toBe(p.size);
  expect(h4.weight).toBeGreaterThanOrEqual(600);
  // 제목은 위가 아래보다 넓음 (자기 문단에 붙어 보이게)
  const gaps = await answer
    .locator("h3")
    .first()
    .evaluate((node) => {
      const box = node.getBoundingClientRect();
      const before = node.previousElementSibling?.getBoundingClientRect();
      const after = node.nextElementSibling?.getBoundingClientRect();
      return { above: box.top - (before?.bottom ?? box.top), below: (after?.top ?? box.bottom) - box.bottom };
    });
  expect(gaps.above).toBeGreaterThan(gaps.below);
});

// 목업 05-10 표·코드 블록: GFM 칸 정렬(| --: |)을 지키고, 머리는 바탕색·행 사이 선만, 복사 확인은 1.5초 뒤 되돌림
test("채팅 답의 표는 칸 정렬을 지키고 행 선만, 코드 복사 확인은 잠시 뒤 되돌아온다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("표 있는 답 보여줘");
  await input.press("Enter");
  const answer = window.locator("[data-component=ChatPanel] [data-component=Markdown]").last();
  await expect(answer.locator("table")).toBeVisible({ timeout: 10_000 });
  const cell = (selector: string) =>
    answer
      .locator(selector)
      .first()
      .evaluate((node) => {
        const style = getComputedStyle(node);
        return { align: style.textAlign, left: style.borderLeftWidth, background: style.backgroundColor };
      });
  const [name, size, head] = await Promise.all([
    cell("tbody tr td:nth-child(1)"),
    cell("tbody tr td:nth-child(2)"),
    cell("thead th"),
  ]);
  // 숫자 열은 오른쪽 (예전엔 정렬이 버려져 왼쪽)
  expect(size.align).toBe("right");
  expect(name.align).not.toBe("right");
  // 칸마다 세로 테두리 없음, 머리는 바탕색
  expect(name.left).toBe("0px");
  expect(head.background).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
  // 작은 표는 내용 폭만큼 (패널 끝까지 늘어나지 않음)
  const widths = await answer.evaluate((node) => ({
    table: node.querySelector("table")?.getBoundingClientRect().width ?? 0,
    prose: node.getBoundingClientRect().width,
  }));
  expect(widths.table).toBeLessThan(widths.prose / 2);

  const copy = answer.locator("[data-component=CodeBlock]").getByRole("button", { name: "코드 복사" });
  await copy.click();
  await expect(copy).toContainText("복사됨");
  await expect(copy).toContainText(/^복사$/, { timeout: 3_000 });
});
