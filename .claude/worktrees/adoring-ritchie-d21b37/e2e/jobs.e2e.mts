import { expect, openProject, test } from "./fixtures/app.mts";

// 백그라운드 작업: 목록·상태 바 개수·출력 보기·중지 (M3-06, CH-14)
test("Claude가 실행한 백그라운드 작업을 작업 탭에서 보고, 끝난 작업 출력 확인, 실행 중 작업 중지", async ({
  app,
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("백그라운드로 dev 서버 띄워줘");
  await input.press("Enter");

  // 대화의 명령 카드: CLI 내부 문장(작업 ID·임시 출력 파일 경로) 대신 사람이 읽는 말, 누르면 작업 탭
  const devCard = window.locator("[data-component=ToolCard]", { hasText: "npm run dev" });
  await expect(devCard.locator("[data-component=BackgroundNote]")).toContainText("백그라운드로 실행함", {
    timeout: 10_000,
  });
  await expect(devCard).not.toContainText("Output is being written");
  await devCard.getByRole("button", { name: "작업 탭에서 보기" }).click();
  await expect(window.locator("[data-component=JobsTab]")).toBeVisible();

  // 상태 바 → 작업 탭
  const statusItem = window.getByRole("button", { name: /^백그라운드 작업 \d개$/ });
  await expect(statusItem).toBeVisible({ timeout: 10_000 });
  await statusItem.click();
  const tab = window.locator("[data-component=JobsTab]");
  const dev = tab.locator("[data-component=JobRow]").filter({ hasText: "npm run dev" });
  const sleep = tab.locator("[data-component=JobRow]").filter({ hasText: "sleep 1" });
  await expect(dev).toHaveAttribute("data-status", "running");
  // 실행 중인 개발 서버: 출력에서 찾은 주소 링크, 실행 중에도 출력 보기 (DS 11.22)
  await expect(dev.getByRole("link", { name: "localhost:5173/" })).toBeVisible({ timeout: 10_000 });
  // 누르면 기본 브라우저로 (루프백 http도 허용 — 막혀 있어 눌러도 아무 일 없었음). 실제 브라우저 대신 URL만 기록
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url) => {
      const store = globalThis as { opened?: string[] };
      store.opened = [...(store.opened ?? []), url];
    };
  });
  await dev.getByRole("link", { name: "localhost:5173/" }).click();
  await expect
    .poll(() => app.evaluate(() => (globalThis as { opened?: string[] }).opened ?? []))
    .toEqual(["http://localhost:5173/"]);
  await dev.getByRole("button", { name: "출력 보기" }).click();
  await expect(dev.locator("[data-component=JobOutput]")).toContainText("Local:");
  await dev.getByRole("button", { name: "출력 닫기" }).click();
  await expect(sleep).toHaveAttribute("data-status", "completed", { timeout: 5_000 });
  await expect(statusItem).toHaveAccessibleName("백그라운드 작업 1개");

  await sleep.getByRole("button", { name: "출력 보기" }).click();
  await expect(sleep.locator("[data-component=JobOutput]")).toHaveText(/done-bg/);

  // 대화 개요의 같은 작업: 작업 탭과 같은 한 줄("완료 · N초", 명령은 종류를 쓰지 않음), CLI 영어 요약은 보이지 않음
  await window.getByRole("button", { name: "대화 개요" }).click();
  const overviewSleep = window.locator("[data-component=OverviewJob]").filter({ hasText: "sleep 1" });
  await expect(overviewSleep).toContainText(/완료 · \d+초/);
  await expect(overviewSleep).not.toContainText("명령 ·");
  await expect(overviewSleep).not.toContainText("Background command");

  await dev.getByRole("button", { name: "중지" }).click();
  await expect(dev).toHaveAttribute("data-status", "stopped");
  // 다 끝나면 개요 머리는 "실행 중 0"이 아니라 끝난 수
  await expect(window.getByRole("region", { name: "백그라운드 작업" })).toContainText("2개 끝남");
  await expect(statusItem).toBeHidden();
});

// 목업 14-08: 실행 중 · 종료됨 묶음, 실패는 원인(종료 코드), [지우기]로 끝난 작업만 비움
test("작업 탭 묶음: 실행 중·종료됨으로 나누고, 실패 원인을 보이며, 지우기는 끝난 작업만", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("백그라운드 테스트 실패 보여줘");
  await input.press("Enter");
  await window.getByRole("button", { name: /^백그라운드 작업 \d개$/ }).click({ timeout: 10_000 });

  const tab = window.locator("[data-component=JobsTab]");
  const running = tab.getByRole("region", { name: "실행 중" });
  const finished = tab.getByRole("region", { name: "종료됨" });
  await expect(running.locator("[data-component=JobRow]")).toHaveCount(1);
  await expect(running).toContainText("npm run serve");
  const failed = finished.locator("[data-component=JobRow]").filter({ hasText: "npm test" });
  await expect(failed).toHaveAttribute("data-status", "failed", { timeout: 5_000 });
  await expect(failed).toContainText(/실패 · 종료 코드 1 · \d+초/);
  await expect(failed).not.toContainText("Background command");
  // 실행 중이 위
  await expect(tab.locator("[data-component=JobGroup]")).toHaveText([/^실행 중1/, /^종료됨1/]);

  await finished.getByRole("button", { name: "지우기" }).click();
  await expect(finished).toHaveCount(0);
  await expect(running.locator("[data-component=JobRow]")).toHaveCount(1);
});

// 작업이 없을 때 대화 개요와 작업 탭이 같은 안내 (Claude가 스스로 띄운 것과 사용자가 옮긴 것 둘 다)
// 목업 14-09: 대화의 백그라운드 명령 카드에도 개발 서버 주소 — 작업 탭을 열지 않아도 출력에서 찾는 대로 포트 링크
test("백그라운드 개발 서버 카드: 작업 탭을 열지 않아도 주소 링크가 카드에, 누르면 기본 브라우저", async ({
  app,
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("백그라운드로 dev 서버 띄워줘");
  await input.press("Enter");
  const devCard = window.locator("[data-component=ToolCard]", { hasText: "npm run dev" });
  const note = devCard.locator("[data-component=BackgroundNote]");
  await expect(note).toContainText("백그라운드로 실행함", { timeout: 10_000 });
  await expect(window.locator("[data-component=JobsTab]")).toHaveCount(0);
  const link = note.getByRole("link", { name: "localhost:5173/" });
  await expect(link).toBeVisible({ timeout: 10_000 });
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url) => {
      const store = globalThis as { opened?: string[] };
      store.opened = [...(store.opened ?? []), url];
    };
  });
  await link.click();
  await expect
    .poll(() => app.evaluate(() => (globalThis as { opened?: string[] }).opened ?? []))
    .toEqual(["http://localhost:5173/"]);
});

// 목업 05-06: 서브에이전트 안 도구 — 실행 중엔 최근 5개 + "이전 도구 N개", 끝나면 자식 목록은 접고 "도구 N개 보기"로 펼침
test("서브에이전트 자식 도구: 실행 중엔 최근 5개와 '이전 도구 2개', 끝나면 접히고 '도구 7개 보기'로 펼침", async ({
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("서브에이전트 도구 많이 써줘");
  await input.press("Enter");
  const children = window.locator("[data-component=SubagentChildren]");
  const lines = children.locator("[data-component=ToolLine]");
  await expect(children.getByRole("button", { name: "이전 도구 2개" })).toBeVisible({ timeout: 10_000 });
  await expect(lines).toHaveCount(5);

  // 끝나면 자식 줄은 접힘 (머리 줄의 도구 수·경과로 충분), 누르면 전부
  await expect(window.getByText("조사를 마쳤습니다.")).toBeVisible({ timeout: 10_000 });
  const show = children.getByRole("button", { name: "도구 7개 보기" });
  await expect(show).toBeVisible();
  await expect(lines).toHaveCount(0);
  await show.click();
  await expect(lines).toHaveCount(7);
  await children.getByRole("button", { name: "접기" }).click();
  await expect(lines).toHaveCount(0);
});

test("작업이 없으면 대화 개요와 작업 탭이 같은 안내를 보인다", async ({ window }) => {
  await openProject(window);
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toBeEnabled({ timeout: 10_000 });
  const text = 'Claude가 백그라운드로 실행했거나 "백그라운드로"를 눌러 옮긴 작업이 여기에 표시됩니다.';
  await window.getByRole("button", { name: "대화 개요" }).click();
  await expect(window.getByRole("region", { name: "백그라운드 작업" })).toContainText(text);
  await window.getByRole("button", { name: "하단 패널" }).click();
  await window.getByRole("tab", { name: /^작업/ }).click();
  await expect(window.locator("[data-component=JobsTab]")).toContainText(text);
});

// 목업 14-16 서브에이전트 카드: 종류 캡슐 + "도구 N회 · 경과" — 실행 중엔 흐르고, 턴이 끝나 작업 목록에서 빠져도 카드에 남음
test("서브에이전트 카드: 종류와 도구 수·경과, 끝난 뒤에도 남음", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("에이전트 실행해서 구조 조사해");
  await input.press("Enter");
  const stat = window.locator("[data-component=SubagentStat]").first();
  await expect(stat).toContainText("Explore", { timeout: 10_000 });
  await expect(stat).toContainText(/도구 \d+회 · \d+초/);
  // 턴이 끝난 뒤(포그라운드 작업은 목록에서 빠짐)에도 그대로
  await expect(window.getByRole("button", { name: "보내기" })).toBeVisible({ timeout: 30_000 });
  await expect(stat).toContainText(/도구 \d+회 · \d+초/);
});

// 목업 14-16 병렬 서브에이전트: 이웃한 카드 위 묶음 줄 "N개 병렬 실행 · M개 완료", 입력창 진행도 마지막 하나가 아니라 묶음
test("서브에이전트 여럿을 함께 띄우면 묶음 줄과 진행이 몇 개 중 몇 개 끝났는지 보인다", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("에이전트 여러 개로 나눠 조사해");
  await input.press("Enter");
  const group = window.locator("[data-component=SubagentGroup]");
  await expect(group).toHaveCount(1, { timeout: 10_000 });
  await expect(group).toContainText("서브에이전트 3개 병렬 실행");
  await expect(group).toContainText("1개 완료");
  await expect(window.locator("[data-component=TurnProgress]")).toContainText("서브에이전트 실행 중 · 3개 중 1개 완료");
  // 모두 끝나면 묶음 줄은 남고(기록), 진행은 사라짐
  await expect(window.getByRole("button", { name: "보내기" })).toBeVisible({ timeout: 30_000 });
  await expect(group).toContainText("3개 완료");
});
