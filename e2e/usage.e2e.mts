import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { claudeConfigDir, expect, launchApp, openProject, test, writeSession } from "./fixtures/app.mts";

// 사용량 상태 바: 값 없음 → 5h·주간 막대 → 80% 경고 알림 → 한도 도달 배너 (M5-01, US-01·02·04)
test("사용량: 첫 응답 후 막대, 기준을 넘으면 알림, 한도 도달이면 상태 바·입력창 배너", async ({ window }) => {
  await openProject(window);
  const usage = window.locator("[data-component=UsageStatusItem]");
  // 첫 대화 전에는 사용량을 모름: "여유 있음"으로 단정하지 않음 (P5)
  await expect(usage).toContainText("사용량 —");
  await expect(usage).toHaveAttribute("aria-label", "사용량: 정보 없음");
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });

  const send = async (text: string): Promise<void> => {
    await input.fill(text);
    await input.press("Enter");
    await expect(window.locator("[data-component=Markdown]").last()).not.toHaveText("", { timeout: 10_000 });
  };
  await send("안녕");
  await expect(usage).toContainText("42%");
  // 읽기 프로그램 이름에도 보이는 값 (이름이 내용을 덮음)
  await expect(usage).toHaveAttribute("aria-label", "사용량: 5시간 42% 사용, 주간 10% 사용");
  await expect(usage.getByRole("meter", { name: "주간 한도 사용률" })).toHaveAttribute("aria-valuenow", "10");
  await usage.click();
  await expect(window.locator("[data-component=UsageLimitPopover]")).toContainText("마지막 수신");
  await expect(window.locator("[data-component=UsageLimitPopover]")).toContainText("42% 사용");
  await window.keyboard.press("Escape");

  await send("사용량 경고");
  await expect(usage).toContainText("86%");
  // 토스트 제목이 소식 그 자체 (목업 11-05)
  await expect(
    window.locator("[data-component=ToastTitle]").filter({ hasText: "5시간 한도의 80%를 사용했습니다" }),
  ).toBeVisible();

  await send("한도 도달");
  await expect(usage).toContainText("한도 도달");
  await expect(usage).toHaveAttribute("aria-label", /^사용량: 한도 도달/);
  // 어느 한도인지 · 남은 시간 · 쓰던 글은 보관 (목업 11-07)
  await expect(window.locator("[data-component=LimitBanner]")).toContainText("5시간 한도에 도달했습니다.");
  await expect(window.locator("[data-component=LimitBanner]")).toContainText(/남음 · 입력한 내용은 보관됩니다/);
  // 재개 시각은 앱 공통 표기 (DS 13.3: "3월 18일 02:46" — 예전엔 "3/18 02:46" 미국식 빗금)
  await expect(window.locator("[data-component=LimitBanner]")).toContainText(
    /(\d+년 )?\d+월 \d+일 \d{2}:\d{2}|내일 \d{2}:\d{2}|\d{2}:\d{2}에/,
  );
  await expect(window.locator("[data-component=LimitBanner]")).not.toContainText(/\d+\/\d+ \d{2}:\d{2}/);
  await expect(usage).not.toContainText(/\d+\/\d+ \d{2}:\d{2}/);
  // 한도 도달은 배너 하나로: 같은 내용의 토스트도, 이미 지난 "95% 사용" 토스트도 겹치지 않음
  await expect(window.getByText("5시간 한도에 도달했습니다.", { exact: false })).toHaveCount(1);
  await expect(window.getByText("95%를 사용했습니다", { exact: false })).toHaveCount(0);
});

// 목업 11-07: 한도에 걸리면 보내기만 막고 입력은 받음(초안 보관), 재개 시각이 지나면 다음 소식 없이도 저절로 풀림
test("한도 도달: 쓰던 글은 그대로 두고 보내기만 막고, 재개 시각이 지나면 저절로 풀림", async ({ app, window }) => {
  await openProject(window);
  // 재개 알림을 확인하려고 창을 비활성으로 고정 (앱 안 토스트는 그대로)
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getFocusedWindow = () => null;
  });
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("한도 잠깐");
  await input.press("Enter");
  const banner = window.locator("[data-component=LimitBanner]");
  await expect(banner).toContainText("5시간 한도에 도달했습니다.", { timeout: 10_000 });
  await expect(banner).toContainText("1분 남음 · 입력한 내용은 보관됩니다");
  await expect(input).toHaveAttribute("placeholder", /이후 보낼 수 있습니다 · 미리 적어 둘 수 있습니다/);

  // 입력은 되고 보내기만 막힘 — ⏎해도 글이 그대로
  await input.fill("한도 풀리면 보낼 초안");
  const send = window.getByRole("button", { name: "보내기" });
  await expect(send).toBeDisabled();
  await input.press("Enter");
  await expect(input).toHaveValue("한도 풀리면 보낼 초안");
  await expect(window.locator("[data-component=UserMessage]")).toHaveCount(1);

  // 재개 시각이 지나면 배너·상태 바·전송 막힘이 함께 풀림
  await expect(banner).toHaveCount(0, { timeout: 12_000 });
  await expect(window.locator("[data-component=UsageStatusItem]")).not.toContainText("한도 도달");
  // 풀렸다는 소식: 앱 안 토스트 + 창이 비활성이면 시스템 알림 (기다리며 다른 일을 하던 사람에게)
  // 토스트는 소식이 제목·할 수 있는 일이 설명, 시스템 알림 본문은 전체 문장
  const released = window.locator("[data-component=Toast]").filter({ hasText: "5시간 한도가 초기화되었습니다" });
  await expect(released.locator("[data-component=ToastTitle]")).toHaveText("5시간 한도가 초기화되었습니다");
  await expect(released.locator("[data-component=ToastDescription]")).toHaveText("다시 보낼 수 있습니다.");
  await expect
    .poll(() =>
      app.evaluate(() =>
        ((globalThis as { __adeNotifications?: { body: string }[] }).__adeNotifications ?? []).map(({ body }) => body),
      ),
    )
    .toContain("5시간 한도가 초기화되었습니다. 다시 보낼 수 있습니다.");
  await expect(send).toBeEnabled();
  await input.press("Enter");
  await expect(window.locator("[data-component=UserMessage]")).toHaveCount(2);
});

// 목업 11-02: 사용량 팝오버에 초기화까지 남은 시간, 지금 쓰는 경고 기준과 "변경…"(설정 › 사용량으로 바로)
test("사용량 팝오버: 남은 시간, 경고 기준과 변경… → 설정 › 사용량", async ({ app, window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("사용량 경고");
  await input.press("Enter");
  const usage = window.locator("[data-component=UsageStatusItem]");
  await expect(usage).toContainText("86%", { timeout: 10_000 });
  await usage.click();
  const popover = window.locator("[data-component=UsageLimitPopover]");
  await expect(popover).toContainText(/초기화 · (\d+일 )?(\d+시간 )?(\d+분 )?남음/);
  await expect(popover.locator("[data-component=UsageThresholds]")).toContainText("경고 기준 80% · 95%");
  const opened = app.waitForEvent("window");
  await popover.getByRole("button", { name: "변경…" }).click();
  const settings = await opened;
  await expect(settings.locator("[data-component=SettingsWindow] header h1")).toHaveText("사용량");
  await expect(popover).toHaveCount(0);
});

// 목업 11-02·11-03: 팝오버의 한도마다 넓은 막대 + 경고 기준 눈금(다음 경고까지 얼마나 남았는지), 날이 다른 초기화는 요일까지
test("사용량 팝오버 막대: 한도마다 넓은 막대와 경고 기준 80·95 눈금, 며칠 뒤 초기화는 요일까지", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("사용량 경고");
  await input.press("Enter");
  const usage = window.locator("[data-component=UsageStatusItem]");
  await expect(usage).toContainText("86%", { timeout: 10_000 });
  await usage.click();
  const popover = window.locator("[data-component=UsageLimitPopover]");
  const meter = popover.getByRole("meter", { name: "5시간 한도 사용률" });
  await expect(meter).toHaveAttribute("aria-valuenow", "86");
  await expect(meter.locator("[data-meter-tick]")).toHaveCount(2);
  await expect(meter.locator("[data-meter-tick='80']")).toHaveAttribute("style", /left: 80%/);
  await expect(meter.locator("[data-meter-tick='95']")).toHaveAttribute("style", /left: 95%/);
  // 며칠 뒤 초기화: 날짜 + 요일 + 시각
  await expect(popover).toContainText(/\d+월 \d+일 \([일월화수목금토]\) \d{2}:\d{2} 초기화/);
  // 방금 받았으면 수신 시각은 시:분
  await expect(popover).toContainText(/마지막 수신 \d{2}:\d{2}/);
});

// 컨텍스트·비용: 턴마다 누적, 상세 팝오버 (M5-02, US-03) — 가짜 CLI는 구독 로그인이라 비용은 상태 바가 아니라 팝오버의 API 환산값 (HH)
test("컨텍스트 사용률은 상태 바에, 누적 비용은 팝오버에 (구독 로그인)", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  const item = window.locator("[data-component=ContextCostItem]");
  await expect(item).toHaveCount(0);
  await input.fill("하나");
  await input.press("Enter");
  await expect(item).toContainText("컨텍스트 15%", { timeout: 10_000 });
  // 읽기 프로그램 이름에도 값 (이름이 내용을 덮음)
  await expect(item).toHaveAttribute("aria-label", "컨텍스트 15% 사용");
  await expect(item).not.toContainText("$");
  await input.fill("둘");
  await input.press("Enter");
  await expect(window.locator("[data-component=AssistantTurn]")).toHaveCount(2, { timeout: 10_000 });
  await expect(window.locator("[data-component=AssistantTurn] [data-component=TurnMeta]")).toHaveCount(2, {
    timeout: 10_000,
  });
  await item.click();
  const popover = window.locator("[data-component=ContextCostPopover]");
  await expect(popover).toContainText("30k / 200k (15%)");
  await expect(popover).toContainText(/API 환산 비용\s*\$0\.03/);
  await expect(popover).toContainText("입력 토큰");
});

// 컨텍스트가 거의 차면 입력창 바로 위에 한 줄 (상태 바 팝오버를 눌러야만 알던 것)
test("컨텍스트 90% 이상이면 입력창 위에 안내, 평소에는 없음", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("안녕");
  await input.press("Enter");
  await expect(window.locator("[data-component=ContextCostItem]")).toContainText("컨텍스트 15%", { timeout: 10_000 });
  await expect(window.locator("[data-component=ContextNotice]")).toHaveCount(0);
  await input.fill("컨텍스트 거의 찼어");
  await input.press("Enter");
  const notice = window.locator("[data-component=ContextNotice]");
  await expect(notice).toContainText("컨텍스트의 92%를 사용했습니다", { timeout: 10_000 });
  await expect(notice).toContainText("/compact");
});

// 목업 05-13: 70%부터 warning 안내 + 바로 할 수 있는 동작 — 닫으면 이 대화에서 숨지만 90%(danger)는 다시, /compact 실행은 바로 보냄
test("컨텍스트 안내: 70% warning은 닫을 수 있고 90%는 다시, /compact 실행으로 요약하면 사라짐", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("컨텍스트 높음");
  await input.press("Enter");
  const notice = window.locator("[data-component=ContextNotice]");
  await expect(notice).toHaveAttribute("data-level", "warning", { timeout: 10_000 });
  await expect(notice).toContainText("컨텍스트의 78%를 사용했습니다 · 요약하면 이 대화를 이어갈 수 있습니다");
  await expect(notice.getByRole("button", { name: "새 대화" })).toBeVisible();
  await notice.getByRole("button", { name: "이 대화에서 다시 보지 않기" }).click();
  await expect(notice).toHaveCount(0);

  // 거의 차면(danger) 닫았어도 다시, 닫기 없음
  await input.fill("컨텍스트 거의 찼어");
  await input.press("Enter");
  await expect(notice).toHaveAttribute("data-level", "danger", { timeout: 10_000 });
  await expect(notice.getByRole("button", { name: "이 대화에서 다시 보지 않기" })).toHaveCount(0);

  // 입력창을 거치지 않고 바로 /compact — 요약 구분선, 사용량이 내려가면 안내도 사라짐
  await notice.getByRole("button", { name: "/compact 실행" }).click();
  const chat = window.locator("[data-component=ChatPanel]");
  // 요약하는 동안 무엇을 하는지 (생각 중이 아니라): 입력창 진행 글과 대화의 상태 줄
  await expect(window.locator("[data-component=TurnProgress]")).toContainText("대화를 요약하는 중");
  await expect(chat.locator("[data-component=SystemNotice]")).toContainText("대화를 요약하는 중");
  // 요약하는 동안 "요약하면 이어갈 수 있습니다" 안내는 숨김 (이미 하는 중)
  await expect(notice).toHaveCount(0);
  await expect(chat.locator("[data-component=CompactMark]")).toContainText("앞 대화를 요약함 · 156k → 20k", {
    timeout: 10_000,
  });
  await expect(notice).toHaveCount(0);
  await expect(input).toHaveValue("");
});

// 목업 11-06: 5시간 사용률이 위험 기준(95%)을 넘으면 한 번에 Sonnet · medium으로 — 전환하면 설정 바가 바뀌고 한 줄로 접힘
test("사용량 위험: Sonnet · medium 전환 제안, 누르면 설정 바가 바뀌고 '바꿨습니다'로 접힘", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("사용량 위험");
  await input.press("Enter");
  const notice = window.locator("[data-component=ModelSwitchNotice]");
  await expect(notice).toHaveAttribute("data-state", "suggest", { timeout: 10_000 });
  // 이웃한 한도 배너와 같은 여백 (MO — 전엔 세로 2px)
  expect(await notice.evaluate((el) => [getComputedStyle(el).paddingTop, getComputedStyle(el).paddingLeft])).toEqual([
    "4px",
    "12px",
  ]);
  await expect(notice).toContainText("5시간 한도의 96%를 사용했습니다");
  await expect(notice).toContainText("Sonnet 5 · medium으로 바꾸면 한도 소모를 줄일 수 있습니다");
  await notice.getByRole("button", { name: "Sonnet 5 · medium으로 전환" }).click();
  const bar = window.locator("[data-component=ConfigBar]");
  await expect(bar.getByRole("button", { name: /^모델: Sonnet 5/ })).toBeVisible();
  await expect(bar.getByRole("button", { name: "effort: medium" })).toBeVisible();
  await expect(notice).toHaveAttribute("data-state", "switched");
  await expect(notice).toHaveText("모델을 Sonnet 5, effort를 medium으로 바꿨습니다");
  await expect(notice.locator("[data-icon]").first()).toHaveAttribute("data-icon", "resultSuccess");
  await notice.getByRole("button", { name: "전환 안내 닫기" }).click();
  await expect(notice).toHaveCount(0);
});

// 무시하면 같은 사용량 창에서는 다시 권하지 않음
test("사용량 위험: 무시하면 같은 창에서 다시 넘어도 권하지 않음", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("사용량 위험");
  await input.press("Enter");
  const notice = window.locator("[data-component=ModelSwitchNotice]");
  await notice.getByRole("button", { name: "무시" }).click({ timeout: 10_000 });
  await expect(notice).toHaveCount(0);
  await input.fill("사용량 위험 다시");
  await input.press("Enter");
  // 두 번째 응답이 끝난 뒤에도 (응답 중엔 원래 넣지 않음) 다시 뜨지 않음
  await expect(window.locator("[data-component=AssistantTurn]")).toHaveCount(2, { timeout: 10_000 });
  await expect(window.getByRole("button", { name: "중단" })).toHaveCount(0);
  await expect(notice).toHaveCount(0);
});

// 대화가 압축되면 그 자리에 구분선: 앞 대화가 Claude에게 요약으로만 남음을 알 수 있게 (CLI "Conversation compacted")
test("자동 대화 압축은 턴 안에 구분선으로 보인다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("대화 압축 해 봐");
  await input.press("Enter");
  const mark = window.locator("[data-component=CompactMark]");
  await expect(mark).toContainText("컨텍스트가 차서 앞 대화를 요약함", { timeout: 10_000 });
  await expect(mark).toContainText("185k → 12k 토큰");
  await expect(window.getByText("요약한 대화로 이어갑니다.").first()).toBeVisible();
});

// MCP 서버 상태 (DS 11.24): 연결 안 된 서버는 Claude가 그 도구를 못 쓰는데 알 길이 없었음
const withMcp = test.extend({
  app: async ({ userData }, use, testInfo) => {
    const app = await launchApp(userData, testInfo.outputPath("main.log"), {
      ADE_FAKE_MCP: JSON.stringify([
        { name: "github", status: "connected" },
        { name: "linear", status: "failed" },
      ]),
    });
    await use(app);
    await app.close();
  },
});

withMcp("상태 바 MCP 항목: 서버 수와 문제 수, 누르면 서버별 상태와 확인 방법", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  // 대화를 시작하기 전에는 서버 목록을 모름: 항목 없음
  await expect(window.locator("[data-component=McpStatusItem]")).toHaveCount(0);
  await input.fill("안녕");
  await input.press("Enter");
  const item = window.locator("[data-component=McpStatusItem]");
  await expect(item).toHaveText("MCP 2 · 문제 1", { timeout: 10_000 });
  await item.click();
  const popover = window.locator("[data-component=McpPopover]");
  await expect(popover).toContainText("github");
  await expect(popover).toContainText("연결됨");
  await expect(popover).toContainText("linear");
  await expect(popover).toContainText("연결 실패");
  await expect(popover).toContainText("/mcp");
});

// 목업 14-13: 실패한 서버는 팝오버에서 바로 다시 연결 — 터미널 /mcp로 가야 하던 막다른 길
const withMcpReconnect = test.extend({
  app: async ({ userData }, use, testInfo) => {
    const app = await launchApp(userData, testInfo.outputPath("main.log"), {
      ADE_FAKE_MCP: JSON.stringify([
        { name: "github", status: "connected" },
        { name: "linear", status: "failed" },
        { name: "jira", status: "failed", reconnectError: "OAuth 토큰이 만료되었습니다" },
      ]),
    });
    await use(app);
    await app.close();
  },
});

withMcpReconnect(
  "MCP 팝오버: 실패한 서버를 다시 연결하면 상태가 바뀌고, 안 되면 원인을 그 자리에",
  async ({ window }) => {
    await openProject(window);
    const input = window.getByRole("textbox", { name: "메시지 입력" });
    await expect(input).toBeEnabled({ timeout: 10_000 });
    await input.fill("안녕");
    await input.press("Enter");
    const item = window.locator("[data-component=McpStatusItem]");
    await expect(item).toHaveText("MCP 3 · 문제 2", { timeout: 10_000 });
    await item.click();
    const popover = window.locator("[data-component=McpPopover]");
    const linear = popover.locator("[data-mcp-server=linear]");
    const jira = popover.locator("[data-mcp-server=jira]");
    // 연결된 서버엔 버튼 없음, 실패한 서버엔 늘 보이는 [다시 연결]
    await expect(popover.locator("[data-mcp-server=github]").getByRole("button")).toHaveCount(0);
    await linear.getByRole("button", { name: "다시 연결" }).click();
    await expect(linear).toContainText("연결됨");
    await expect(linear.getByRole("button")).toHaveCount(0);
    await expect(item).toHaveText("MCP 3 · 문제 1");
    await jira.getByRole("button", { name: "다시 연결" }).click();
    await expect(jira.locator("[data-component=McpFailure]")).toHaveText(
      "jira 서버에 다시 연결하지 못했습니다. OAuth 토큰이 만료되었습니다",
    );
    await expect(jira).toContainText("연결 실패");
    await expect(jira.getByRole("button", { name: "다시 연결" })).toBeEnabled();
  },
);

// 목업 11-05: 경고 토스트는 소식이 제목, 초기화 시각이 설명, [자세히]는 사용량 탭(어디에 썼는지)
test("사용량 경고 토스트: 제목은 '5시간 한도의 80%를 사용했습니다', 설명은 초기화 시각, 자세히로 사용량 탭", async ({
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("사용량 경고");
  await input.press("Enter");

  const toast = window.locator("[data-component=Toast]").filter({ hasText: "5시간 한도의 80%를 사용했습니다" });
  await expect(toast).toBeVisible({ timeout: 10_000 });
  // 제목이 "사용량"이 아니라 소식 그 자체, 시각은 설명 줄
  await expect(toast.locator("[data-component=ToastTitle]")).toHaveText("5시간 한도의 80%를 사용했습니다");
  await expect(toast.locator("[data-component=ToastDescription]")).toHaveText(/에 초기화됩니다\.$/);
  await toast.getByRole("button", { name: "자세히" }).click();
  await expect(window.locator("[data-component=UsageDashboard]")).toBeVisible({ timeout: 10_000 });
  await expect(window.getByRole("tablist", { name: "열린 파일" }).getByRole("tab", { name: /사용량/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

// US-05 (목업 11-08): 로컬 JSONL 집계 대시보드 — 상태 바 사용량 팝오버에서 검토 패널의 "사용량" 탭으로
test("사용량 대시보드: 요약·일별 모델별 막대·모델별·프로젝트별, 기간 30일, 파일 탭과 오가기", async ({
  window,
  userData,
  projectDir,
}) => {
  const day = 24 * 60 * 60 * 1000;
  const reply = (id: string, model: string, ago: number, input: number, output: number) => ({
    parentUuid: null,
    type: "assistant",
    uuid: `u-${id}`,
    timestamp: new Date(Date.now() - ago * day).toISOString(),
    message: {
      id,
      role: "assistant",
      model,
      content: [],
      usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: 3000 },
    },
  });
  await writeSession(userData, projectDir, "66666666-0000-4000-8000-000000000001", [
    reply("m1", "claude-opus-5-5", 0, 1000, 500),
    // 같은 응답의 다음 줄은 한 번만 셈
    reply("m1", "claude-opus-5-5", 0, 1000, 500),
    reply("m2", "claude-sonnet-5-5", 1, 2000, 0),
  ]);
  await writeSession(userData, projectDir, "66666666-0000-4000-8000-000000000002", [
    reply("m3", "claude-haiku-4-5", 20, 9000, 0),
  ]);
  await openProject(window);
  await window.locator("[data-component=UsageStatusItem]").click();
  await window.locator("[data-component=UsageLimitPopover]").getByRole("button", { name: "사용량 대시보드" }).click();

  const dashboard = window.locator("[data-component=UsageDashboard]");
  await expect(window.getByRole("tablist", { name: "열린 파일" }).getByRole("tab", { name: /사용량/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const cards = dashboard.locator("[data-component=StatCard]");
  // 토큰 표기는 앱 전체 DS 13.3 하나 (예전 대시보드만 반올림 대문자 "4K"): 1,500 + 2,000 = 3.5k
  await expect(cards.filter({ hasText: "총 토큰" })).toContainText("3.5k", { timeout: 10_000 });
  await expect(cards.filter({ hasText: "대화 수" })).toContainText("1");
  const bars = dashboard.locator("[data-component=DailyTokenChart] [role=img]");
  await expect(bars).toHaveCount(7);
  await expect(bars.last()).toHaveAttribute("aria-label", /오늘 1\.5k, Opus 1\.5k/);
  // 눈금: 플롯 오른쪽에 최대·절반·0 (점선과 함께) — 예전처럼 날짜 아래 "0 · 최대 …" 한 줄이 아님
  const gridlines = dashboard.locator("[data-component=DailyTokenChart] [data-component=ChartGridline]");
  await expect(gridlines).toHaveText(["20k", "10k", "0"]);
  await expect(dashboard.locator("[data-component=DailyTokenChart]")).not.toContainText("최대");
  // 라벨은 막대 오른쪽 칸에 (막대·라벨을 한 번에 재서 패널 폭 전환 중 어긋남 없이)
  const [barRight, labelLeft] = await dashboard
    .locator("[data-component=DailyTokenChart]")
    .evaluate((chart) => [
      [...chart.querySelectorAll("[role=img]")].at(-1)?.getBoundingClientRect().right ?? 0,
      chart.querySelector("[data-component=ChartGridline] span")?.getBoundingClientRect().left ?? 0,
    ]);
  expect(labelLeft).toBeGreaterThanOrEqual((barRight ?? 0) - 1);
  // 막대 hover: 목업 11-08 툴팁 (날짜 · 모델별 값 · 합계), 오른쪽 절반 막대는 왼쪽 12px — 예전엔 OS 기본 title만
  const yesterday = bars.nth(5);
  await yesterday.hover();
  const tip = dashboard.locator("[data-component=ChartTooltip]");
  await expect(tip).toBeVisible();
  await expect(tip).toContainText(/\d+월 \d+일 \(.\)/);
  await expect(tip).toContainText("Sonnet");
  await expect(tip).toContainText("합계2k");
  // 막대(칸 안 가운데 그려진 부분)에서 12px — 칸 경계 기준이면 7일처럼 칸이 넓을 때 막대와 멀어짐
  const [tipRight, barLeft] = await dashboard
    .locator("[data-component=DailyTokenChart]")
    .evaluate((chart) => [
      chart.querySelector("[data-component=ChartTooltip]")?.getBoundingClientRect().right ?? 0,
      chart.querySelectorAll("[role=img]")[5]?.firstElementChild?.getBoundingClientRect().left ?? 0,
    ]);
  expect((barLeft ?? 0) - (tipRight ?? 0)).toBeGreaterThanOrEqual(10);
  expect((barLeft ?? 0) - (tipRight ?? 0)).toBeLessThanOrEqual(14);
  await window.mouse.move(0, 0);
  await expect(tip).toHaveCount(0);
  await expect(dashboard.locator("[data-component=ModelShare]")).toContainText("Sonnet");
  // 모델별: 프로젝트별 표와 같은 열 머리, 10px 막대, 범례·표 색 표식은 같은 8px, 이름과 값이 같은 줄 높이
  const share = dashboard.locator("[data-component=ModelShare]");
  await expect(share.getByRole("columnheader")).toHaveText(["모델", "토큰", "비율"]);
  const shareGeometry = await dashboard.evaluate((root) => {
    const row = root.querySelector("[data-component=ModelShare] tbody tr");
    const name = row?.querySelector("td span")?.getBoundingClientRect();
    const value = row?.querySelectorAll("td")[1]?.getBoundingClientRect();
    return {
      bar: root.querySelector("[data-component=ModelRatioBar]")?.getBoundingClientRect().height ?? 0,
      swatches: [...root.querySelectorAll("[data-model-swatch]")].map((el) => el.getBoundingClientRect().width),
      offset: Math.abs((name?.top ?? 0) + (name?.height ?? 0) / 2 - ((value?.top ?? 0) + (value?.height ?? 0) / 2)),
    };
  });
  expect(shareGeometry.bar).toBe(10);
  expect(shareGeometry.swatches.length).toBeGreaterThanOrEqual(4);
  expect(new Set(shareGeometry.swatches)).toEqual(new Set([8]));
  expect(shareGeometry.offset).toBeLessThan(1);
  await expect(dashboard.locator("[data-component=ProjectUsageTable]")).toContainText(
    projectDir.split("/").at(-1) ?? "basic",
  );

  // 30일: 20일 전 Haiku까지
  await dashboard.getByRole("button", { name: "30일" }).click();
  await expect(bars).toHaveCount(30);
  await expect(dashboard.locator("[data-component=ModelShare]")).toContainText("Haiku");
  await expect(cards.filter({ hasText: "대화 수" })).toContainText("2");
  // 30일 축: 칸이 좁아도 라벨이 잘리지 않음 ("9/…" 대신 "10/14"), 날짜만, 오늘에서 5일 간격, 서로 겹치지 않음
  const axis = await dashboard.locator("[data-component=DailyTokenChart]").evaluate((chart) =>
    [...chart.querySelectorAll("span")]
      .filter((span) => span.childElementCount === 0 && /^(\d+\/\d+.*|오늘)$/.test(span.textContent ?? ""))
      .map((span) => {
        const range = document.createRange();
        range.selectNodeContents(span);
        const text = range.getBoundingClientRect();
        return {
          label: span.textContent ?? "",
          visible: text.width <= span.clientWidth + 0.5 || getComputedStyle(span).overflowX === "visible",
          left: text.left,
          right: text.right,
        };
      }),
  );
  expect(axis).toHaveLength(6);
  expect(axis.at(-1)?.label).toBe("오늘");
  expect(axis.slice(0, -1).every((entry) => /^\d+\/\d+$/.test(entry.label))).toBe(true);
  expect(axis.every((entry) => entry.visible)).toBe(true);
  expect(axis.slice(1).every((entry, index) => entry.left > (axis[index]?.right ?? 0))).toBe(true);

  // 파일을 열면 뒤로, 사용량 탭을 누르면 다시, 닫으면 사라짐 (넓힌 동안 사이드가 접혀 있으므로 탐색기를 다시 엶)
  await window.getByRole("navigation", { name: "액티비티" }).getByRole("button", { name: "탐색기" }).click();
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /README\.md/ }).dblclick();
  await expect(dashboard).toHaveCount(0);
  await window
    .getByRole("tablist", { name: "열린 파일" })
    .getByRole("tab", { name: /사용량/ })
    .click();
  await expect(dashboard).toBeVisible();
  await window.getByRole("button", { name: "사용량 닫기" }).click();
  await expect(window.getByRole("tablist", { name: "열린 파일" }).getByRole("tab", { name: /사용량/ })).toHaveCount(0);
});

// 목업 11-08: 사용량 탭을 보는 동안 검토 패널 760px(창이 모자라면 사이드 접음), 나가면 원래대로 · 액티비티 바 진입점
test("사용량 탭: 액티비티 바로 열면 검토 패널이 760px로 넓어지고 사이드가 접히며, 파일 탭으로 가면 되돌아온다", async ({
  window,
}) => {
  await openProject(window);
  const review = window.locator("[data-component=EditorArea]");
  const side = window.locator("[data-component=ExplorerPanel]");
  await expect(side).toBeVisible();
  // 기본 창(1440)에서 파일을 먼저 열어 기본 폭을 잼
  await window
    .getByRole("tree", { name: "파일" })
    .getByRole("treeitem", { name: /README\.md/ })
    .dblclick();
  await expect(review).toBeVisible();
  const before = (await review.boundingBox())?.width ?? 0;
  expect(before).toBeLessThan(600);

  const usageButton = window.getByRole("navigation", { name: "액티비티" }).getByRole("button", { name: "사용량" });
  await usageButton.click();
  await expect(usageButton).toHaveAttribute("aria-pressed", "true");
  await expect(window.locator("[data-component=UsageDashboard]")).toBeVisible();
  await expect.poll(async () => Math.round((await review.boundingBox())?.width ?? 0)).toBeGreaterThanOrEqual(755);
  await expect(side).toBeHidden();

  // 파일 탭으로 → 원래 폭·사이드
  await window.getByRole("tab", { name: /README\.md/ }).click();
  await expect.poll(async () => Math.abs(((await review.boundingBox())?.width ?? 0) - before)).toBeLessThan(6);
  await expect(side).toBeVisible();
  await expect(usageButton).toHaveAttribute("aria-pressed", "false");

  // 다시 누르면 앞으로, 한 번 더 누르면 닫힘
  await usageButton.click();
  await expect(window.locator("[data-component=UsageDashboard]")).toBeVisible();
  await usageButton.click();
  await expect(window.getByRole("tablist", { name: "열린 파일" }).getByRole("tab", { name: /사용량/ })).toHaveCount(0);
});

// 목업 11-08 프로젝트 필터: 행을 누르면 요약·막대·모델별이 그 프로젝트만, 머리에 칩 — 칩(또는 같은 행)을 누르면 전체
test("사용량 대시보드: 프로젝트 행을 누르면 그 프로젝트만 보고, 머리 칩으로 해제", async ({
  window,
  userData,
  projectDir,
}) => {
  const reply = (id: string, model: string, input: number) => ({
    parentUuid: null,
    type: "assistant",
    uuid: `u-${id}`,
    timestamp: new Date().toISOString(),
    message: { id, role: "assistant", model, content: [], usage: { input_tokens: input, output_tokens: 0 } },
  });
  const other = `${projectDir}-api`;
  await writeSession(userData, projectDir, "77777777-0000-4000-8000-000000000001", [
    reply("p1", "claude-opus-5-5", 3000),
  ]);
  await writeSession(userData, other, "77777777-0000-4000-8000-000000000002", [reply("p2", "claude-sonnet-5-5", 1000)]);
  await openProject(window);
  await window.locator("[data-component=UsageStatusItem]").click();
  await window.locator("[data-component=UsageLimitPopover]").getByRole("button", { name: "사용량 대시보드" }).click();
  const dashboard = window.locator("[data-component=UsageDashboard]");
  const total = dashboard.locator("[data-component=StatCard]").filter({ hasText: "총 토큰" });
  await expect(total).toContainText("4k", { timeout: 10_000 });
  const apiName = other.split("/").at(-1) ?? "";
  const rows = dashboard.locator("[data-component=ProjectUsageTable] tbody tr");
  await expect(rows).toHaveCount(2);

  // 행 클릭: 그 프로젝트만 (표는 다른 프로젝트로 옮겨 가도록 그대로 둘 다)
  await rows.filter({ hasText: apiName }).click();
  await expect(total).toContainText("1k");
  await expect(dashboard.locator("[data-component=ModelShare]")).toContainText("Sonnet");
  await expect(dashboard.locator("[data-component=ModelShare]")).not.toContainText("Opus");
  await expect(rows).toHaveCount(2);
  await expect(dashboard.getByRole("button", { name: `${apiName}만 보기` })).toHaveAttribute("aria-pressed", "true");
  const chip = dashboard.locator("[data-component=ProjectFilterChip]");
  await expect(chip).toHaveText(apiName);

  // 칩을 누르면 전체로
  await chip.click();
  await expect(chip).toHaveCount(0);
  await expect(total).toContainText("4k");
  await expect(dashboard.getByRole("button", { name: `${apiName}만 보기` })).toHaveAttribute("aria-pressed", "false");
});

// 목업 11-10 데이터 없음: 빈 상태 구조(아이콘·제목·설명) + 동작 하나 — 7일이면 "30일 보기", 30일에도 없으면 새 대화 안내
test("사용량 대시보드: 기록이 없으면 빈 상태와 30일 보기, 30일에도 없으면 새 대화 안내", async ({ window }) => {
  await openProject(window);
  await window.locator("[data-component=UsageStatusItem]").click();
  await window.locator("[data-component=UsageLimitPopover]").getByRole("button", { name: "사용량 대시보드" }).click();
  const empty = window.locator("[data-component=UsageEmpty]");
  await expect(empty.locator("[data-empty-title]")).toHaveText("최근 7일 동안 기록된 대화가 없습니다", {
    timeout: 10_000,
  });
  await empty.getByRole("button", { name: "30일 보기" }).click();
  await expect(empty.locator("[data-empty-title]")).toHaveText("최근 30일 동안 기록된 대화가 없습니다");
  await expect(empty.getByRole("button")).toHaveCount(0);
  await expect(empty).toContainText("새 대화");
  await expect(
    window.locator("[data-component=UsageDashboard]").getByRole("button", { name: "30일", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

// 목업 11-10 집계 중: 카드·차트 자리를 스켈레톤으로 잡고, 결과가 오면 같은 자리에 카드 (레이아웃이 흔들리지 않음)
test("사용량 대시보드: 처음 집계가 오래 걸리면 카드·차트 자리에 스켈레톤, 끝나면 같은 자리에 카드", async ({
  window,
  userData,
  projectDir,
}) => {
  await writeSession(userData, projectDir, "88888888-0000-4000-8000-000000000001", [
    {
      parentUuid: null,
      type: "assistant",
      uuid: "u-s1",
      timestamp: new Date().toISOString(),
      message: {
        id: "s1",
        role: "assistant",
        model: "claude-opus-5-5",
        content: [],
        usage: { input_tokens: 900, output_tokens: 100 },
      },
    },
  ]);
  // 설정 폴더는 기록을 쓰며 생김
  await writeFile(join(claudeConfigDir(userData), "ade-slow-usage"), "");
  await openProject(window);
  await window.locator("[data-component=UsageStatusItem]").click();
  await window.locator("[data-component=UsageLimitPopover]").getByRole("button", { name: "사용량 대시보드" }).click();
  const skeleton = window.locator("[data-component=UsageSkeleton]");
  await expect(skeleton).toBeVisible({ timeout: 5_000 });
  await expect(skeleton).toContainText("사용량 집계 중");
  const placeholder = await skeleton.locator("[data-skeleton]").first().boundingBox();
  const card = window.locator("[data-component=StatCard]").first();
  await expect(card).toBeVisible({ timeout: 10_000 });
  await expect(skeleton).toHaveCount(0);
  const real = await card.boundingBox();
  expect(Math.abs((real?.y ?? 0) - (placeholder?.y ?? 0))).toBeLessThan(1);
  expect(Math.abs((real?.height ?? 0) - (placeholder?.height ?? 0))).toBeLessThan(2);
});
