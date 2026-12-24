import { expect, openProject, test } from "./fixtures/app.mts";

// 질문 카드 (AskUserQuestion, M0-S15): 선택지를 골라 답하면 Claude가 그 답으로 이어감
test("Claude의 질문에 선택지로 답하고, 개요 패널에 작업·결과물이 보인다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("색을 질문해 줘");
  await input.press("Enter");

  const card = window.locator("[data-component=QuestionCard]");
  await expect(card.getByText("어떤 색으로 만들까요?")).toBeVisible({ timeout: 10_000 });
  // 입력창 진행 표시는 내부 도구 ID(askUserQuestion)가 아니라 사람이 읽는 상태
  await expect(window.locator("[data-component=TurnProgress]")).toContainText("답변 대기");
  const send = card.getByRole("button", { name: /답변 보내기/ });
  await expect(send).toBeDisabled();
  // 미리보기가 있는 선택지: 고르면 미리보기
  await card.getByRole("radio", { name: /빨강/ }).click();
  await expect(card.locator("[data-component=QuestionPreview]")).toContainText("#E5484D");
  // 미리보기는 선택지 바로 아래, "직접 입력"은 맨 끝 (대안 입력이 선택지와 미리보기 사이를 갈랐음)
  await expect(card.getByRole("region", { name: "빨강 미리보기" })).toBeVisible();
  const order = await card
    .locator("[data-component=QuestionBlock]")
    .first()
    .evaluate((block) => {
      const preview = block.querySelector("[data-component=QuestionPreview]");
      const other = block.querySelector("input");
      return preview && other ? preview.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING : 0;
    });
  expect(order).toBeTruthy();
  // 몇 개를 고르는지 말로 (목업 05-07 "하나만 선택"), 숫자키로 고름 — 선택지 오른쪽 키캡과 같은 숫자
  await expect(card.locator("[data-component=QuestionSelectHint]")).toHaveText("하나만 선택");
  await expect(card.getByRole("radio", { name: /파랑/ })).toHaveAttribute("aria-keyshortcuts", "2");
  await card.getByRole("radio", { name: /빨강/ }).focus();
  await window.keyboard.press("2");
  await expect(card.getByRole("radio", { name: /파랑/ })).toHaveAttribute("aria-checked", "true");
  await expect(card.getByRole("radio", { name: /파랑/ })).toBeFocused();
  await expect(card.getByRole("radio", { name: /빨강/ })).toHaveAttribute("aria-checked", "false");
  // 직접 입력 칸 안의 숫자는 글자 (선택을 바꾸지 않음)
  const other = card.getByRole("textbox", { name: /직접 입력/ });
  await other.fill("");
  await other.press("1");
  await expect(other).toHaveValue("1");
  await other.fill("");
  await card.getByRole("radio", { name: /파랑/ }).click();
  await send.click();

  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.getByText("파랑으로 color.html을 만들었습니다.")).toBeVisible({ timeout: 10_000 });
  await expect(window.locator("[data-component=QuestionCard][data-status=answered]")).toHaveCount(0);

  // 개요 패널: 작업 목록 2/2, 결과물 color.html (HTML은 브라우저 열기)
  await window.getByRole("button", { name: "대화 개요" }).click();
  const overview = window.locator("[data-component=OverviewPanel]");
  // 대화의 작업 갱신 줄은 번호("작업 #2 완료") 대신 그 작업 이름
  const chatPanel = window.locator("[data-component=ChatPanel]");
  await expect(chatPanel.getByText("작업 완료 · 결과 페이지 만들기")).toBeVisible();
  await expect(chatPanel.getByText(/작업 #\d+ 완료/)).toHaveCount(0);
  await expect(overview.getByRole("region", { name: "진행 상황" })).toContainText("2/2");
  // 진행 막대는 카드 폭 (상태 바용 48px이면 다 끝나도 밑줄처럼 보였음)
  const progress = overview.getByRole("region", { name: "진행 상황" });
  const meter = progress.getByRole("meter", { name: "작업 2개 중 2개 완료" });
  const [meterWidth, cardWidth] = await Promise.all([
    meter.evaluate((el) => el.getBoundingClientRect().width),
    progress.evaluate((el) => el.getBoundingClientRect().width),
  ]);
  expect(meterWidth).toBeGreaterThan(cardWidth * 0.7);
  await expect(overview.getByRole("list", { name: "남은 작업" })).toContainText("결과 페이지 만들기");
  const output = overview.locator("[data-component=OverviewOutput]").filter({ hasText: "color.html" });
  await expect(output).toContainText("만듦");
  // 머리의 개수는 0인 쪽을 생략 ("만듦 1 · 수정 0" 아님)
  const outputs = overview.getByRole("region", { name: "결과물" });
  await expect(outputs).toContainText("만듦 1");
  await expect(outputs).not.toContainText("수정 0");
  await expect(output.getByRole("button", { name: "color.html 브라우저에서 열기" })).toBeVisible();
  // 앞 아이콘은 파일 종류(탐색기와 같은 파일 아이콘), 브라우저 화살표는 끝 버튼 하나만
  await expect(output.locator(":scope > img")).toHaveCount(1);
  await expect(output.locator(":scope > svg")).toHaveCount(0);
  // 컨텍스트 구성 (/context)
  await expect(overview.getByRole("region", { name: "컨텍스트" })).toContainText("26% 사용됨");
  await expect(overview.getByRole("list", { name: "컨텍스트 구성" })).toContainText("메시지");
});

// 질문이 여러 개면 한 번에 하나씩: 답해야 다음, 이전으로 돌아가도 고른 답 유지, 마지막에 모두 보냄
test("여러 질문은 단계별로 하나씩 보이고 마지막에 한 번에 보낸다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("여러 가지 질문해 줘");
  await input.press("Enter");
  const card = window.locator("[data-component=QuestionCard]");
  await expect(card.getByText("어떤 색으로 만들까요?")).toBeVisible({ timeout: 10_000 });
  await expect(card.getByText("페이지에 무엇을 넣을까요?")).toHaveCount(0);
  await expect(card).toHaveAccessibleName("Claude의 질문 1/2");
  const primary = card.getByRole("button", { name: /다음|답변 보내기/ });
  await expect(primary).toBeDisabled();
  // 비활성 이유는 툴팁, 여러 질문이면 건너뛰기는 카드 전체
  // 첫 테스트에서 마우스를 한 번에 버튼 위로 옮기면 툴팁이 hover로 인식하지 않음: 근처로 먼저 옮긴 뒤 hover (실제 커서처럼)
  const near = await primary.boundingBox();
  await window.mouse.move((near?.x ?? 0) - 40, (near?.y ?? 0) - 40);
  await primary.hover();
  await expect(window.getByText("선택지를 고르거나 직접 입력하세요")).toBeVisible();
  await expect(card.getByRole("button", { name: "모두 건너뛰기" })).toBeVisible();
  // 하나 고르면 다음, 첫 선택지에 포커스가 옮겨감
  await card.getByRole("radio", { name: /파랑/ }).click();
  await primary.click();
  await expect(card.getByText("페이지에 무엇을 넣을까요?")).toBeVisible();
  await expect(card.getByText("어떤 색으로 만들까요?")).toHaveCount(0);
  await expect(card.getByRole("checkbox", { name: /제목/ })).toBeFocused();
  await expect(card.getByRole("button", { name: "질문 1 (답함): 색" })).toBeVisible();
  // 이전으로 돌아가도 답 유지
  await card.getByRole("button", { name: "이전" }).click();
  await expect(card.getByRole("radio", { name: /파랑/ })).toHaveAttribute("aria-checked", "true");
  await card.getByRole("button", { name: "질문 2: 구성" }).click();
  await card.getByRole("checkbox", { name: /제목/ }).click();
  await card.getByRole("checkbox", { name: /색 견본/ }).click();
  await card.getByRole("button", { name: /답변 보내기/ }).click();
  await expect(window.getByText("파랑으로 color.html을 만들었습니다.")).toBeVisible({ timeout: 10_000 });
});

test("질문을 건너뛰면 Claude가 질문 없이 진행한다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("질문해 줘");
  await input.press("Enter");
  const card = window.locator("[data-component=QuestionCard]");
  await expect(card.getByText("어떤 색으로 만들까요?")).toBeVisible({ timeout: 10_000 });
  // 직접 입력 후 Enter로 보내기도 가능하지만, 여기서는 건너뛰기
  await card.getByRole("button", { name: "건너뛰기" }).click();
  await expect(
    window.locator("[data-component=ChatPanel]").getByText("기본색으로 color.html을 만들었습니다."),
  ).toBeVisible({
    timeout: 10_000,
  });
});

// 실행 중인 서브에이전트를 백그라운드로 (M0-S15): 턴은 끝나고 작업은 작업 목록에서 이어서 완료
test("실행 중인 에이전트를 백그라운드로 보내면 턴이 끝나고 작업이 개요·작업 탭에 보인다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("에이전트 실행해서 구조 조사해");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  const button = chat.locator("[data-component=BackgroundButton]");
  await expect(button).toBeVisible({ timeout: 10_000 });
  await button.click();
  await expect(chat.getByText("조사는 백그라운드에서 이어집니다.")).toBeVisible({ timeout: 10_000 });
  await expect(button).toHaveCount(0);

  await window.getByRole("button", { name: "대화 개요" }).click();
  const job = window.locator("[data-component=OverviewJob]").filter({ hasText: "코드 구조 조사" });
  await expect(job).toContainText("Explore");
  // 완료 알림이 오면 완료 상태
  await expect(job).toHaveAttribute("data-status", "completed", { timeout: 5_000 });
  // 작업 탭과 같은 한 줄: "종류 · 상태 · 경과 · 토큰" (작업 탭은 "Explore 완료"로 구분자 없이, 개요는 · 로 달랐음)
  await expect(job).toContainText(/Explore · 완료 · \d+초 · [\d.]+k? 토큰/);
  await window.getByRole("button", { name: "하단 패널" }).click();
  await window.getByRole("tab", { name: "작업" }).click();
  const row = window.locator("[data-component=JobRow]").filter({ hasText: "코드 구조 조사" });
  await expect(row).toContainText(/Explore · 완료 · \d+초 · [\d.]+k? 토큰/);
});

test("질문 직접 입력에서 ⌘⏎는 한 단계만 넘어감 (카드의 ⌘⏎와 겹쳐 처리되지 않음)", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("여러 가지 질문해 줘");
  await input.press("Enter");
  const card = window.locator("[data-component=QuestionCard]");
  await expect(card.getByText("어떤 색으로 만들까요?")).toBeVisible({ timeout: 10_000 });
  const other = card.getByRole("textbox", { name: /직접 입력/ });
  await other.fill("보라");
  await other.press("Meta+Enter");
  await expect(card.getByText("페이지에 무엇을 넣을까요?")).toBeVisible();
  await expect(card).toHaveAccessibleName("Claude의 질문 2/2");
});

test("질문에 답하면 포커스는 입력창으로", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("질문해 줘");
  await input.press("Enter");
  const card = window.locator("[data-component=QuestionCard]");
  await expect(card.getByText("어떤 색으로 만들까요?")).toBeVisible({ timeout: 10_000 });
  await card.getByRole("radio").first().focus();
  await window.keyboard.press("Space");
  await window.keyboard.press("Meta+Enter");
  await expect(input).toBeFocused();
});
