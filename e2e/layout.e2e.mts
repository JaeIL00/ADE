import { expect, openProject, paneWidth, runMenuCommand, test } from "./fixtures/app.mts";

test("스플리터 방향키: 16px, ⇧와 함께 64px (DS 10.5)", async ({ window }) => {
  await openProject(window);
  const start = await paneWidth(window, "side");
  await window.getByRole("separator", { name: "사이드 패널 크기" }).focus();
  await window.keyboard.press("ArrowRight");
  expect(await paneWidth(window, "side")).toBe(start + 16);
  await window.keyboard.press("Shift+ArrowLeft");
  expect(await paneWidth(window, "side")).toBe(start + 16 - 64);

  // 검토 패널은 비어 있으면 접힌 채 시작 (DS 10.1) → 펼친 뒤 측정
  await window.getByRole("button", { name: "검토 패널" }).click();
  await expect.poll(() => paneWidth(window, "review")).toBeGreaterThan(300);
  const review = await paneWidth(window, "review");
  await window.getByRole("separator", { name: "검토 패널 크기" }).focus();
  await window.keyboard.press("ArrowLeft");
  expect(await paneWidth(window, "review")).toBe(review + 16);
});

// 목업 02-03: 끄는 동안 커서 옆에 양쪽 크기, 최소에 닿으면 "(최소)", 더블클릭하면 기본값 (안내가 없으면 찾을 수 없던 동작)
test("스플리터를 끄는 동안 양쪽 크기 툴팁, 더블클릭하면 기본 크기로", async ({ window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "검토 패널" }).click();
  await expect.poll(() => paneWidth(window, "review")).toBeGreaterThan(300);
  const initial = await paneWidth(window, "review");
  const splitter = window.getByRole("separator", { name: "검토 패널 크기" });
  const box = await splitter.boundingBox();
  const x = (box?.x ?? 0) + (box?.width ?? 0) / 2;
  const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;
  const tip = window.locator("[data-component=SplitterSizeTip]");
  await expect(tip).toHaveCount(0);

  await window.mouse.move(x, y);
  await window.mouse.down();
  await window.mouse.move(x - 80, y, { steps: 6 });
  await expect(tip).toContainText(/^대화 \d+px · 검토 \d+px/);
  await expect(tip).toContainText("더블클릭 = 기본값");
  // 툴팁 숫자 = 실제 폭
  const shown = Number(/검토 (\d+)px/.exec((await tip.textContent()) ?? "")?.[1]);
  expect(Math.abs(shown - (await paneWidth(window, "review")))).toBeLessThanOrEqual(1);
  // 대화가 최소에 닿으면 더 끌어도 멈추는 이유
  await window.mouse.move(x - 1200, y, { steps: 8 });
  await expect(tip).toContainText("대화 420px (최소)");
  // 커서가 창 밖으로 나가도 툴팁은 멈춘 경계 바로 옆·창 안 (목업 02-03)
  const edge = await splitter.boundingBox();
  const tipBox = await tip.boundingBox();
  const gap = (tipBox?.x ?? -1) - ((edge?.x ?? 0) + (edge?.width ?? 0));
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(30);
  await window.mouse.up();
  await expect(tip).toHaveCount(0);
  expect(await paneWidth(window, "review")).toBeGreaterThan(initial);

  // 더블클릭: 기본 크기(500)로 — 처음 펼친 폭과 간격 반올림만큼 다를 수 있어 몇 px 허용
  await splitter.dblclick();
  await expect.poll(async () => Math.abs((await paneWidth(window, "review")) - initial)).toBeLessThanOrEqual(4);
});

// 목업 02-05 ④: 최소에 닿은 뒤 더 끌면 곧 접힐 패널이 흐려지고 툴팁이 "더 끌면 접힘" — 갑자기 사라지지 않게 예고
test("스플리터: 최소에서 더 끌면 접힘 예고, 더 끌면 접히고 예고는 사라진다", async ({ window }) => {
  await openProject(window);
  await expect.poll(() => paneWidth(window, "side")).toBeGreaterThan(200);
  const start = await paneWidth(window, "side");
  const splitter = window.getByRole("separator", { name: "사이드 패널 크기" });
  const box = await splitter.boundingBox();
  const x = (box?.x ?? 0) + (box?.width ?? 0) / 2;
  const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;
  const side = window.locator('[data-panel][id="side"]');
  const tip = window.locator("[data-component=SplitterSizeTip]");
  // 최소(180)까지 줄이는 동안은 예고 없음
  const toMin = start - 180;
  await window.mouse.move(x, y);
  await window.mouse.down();
  await window.mouse.move(x - toMin, y, { steps: 6 });
  await expect(tip).toContainText("사이드 180px (최소)");
  await expect(side).not.toHaveAttribute("data-collapse-hint");
  await expect(tip).toContainText("더블클릭 = 기본값");
  // 최소에서 40px 더 → 흐림 + 말
  await window.mouse.move(x - toMin - 40, y, { steps: 4 });
  await expect(side).toHaveAttribute("data-collapse-hint", "");
  await expect(tip.locator("[data-component=SplitterCollapseHint]")).toHaveText("더 끌면 접힘");
  await expect.poll(() => side.evaluate((el) => getComputedStyle(el.firstElementChild as Element).opacity)).toBe("0.7");
  // 접히는 지점(최소의 절반)을 넘으면 접히고 예고는 사라짐
  await window.mouse.move(x - toMin - 130, y, { steps: 4 });
  await expect.poll(() => paneWidth(window, "side")).toBe(0);
  await expect(window.locator("[data-collapse-hint]")).toHaveCount(0);
  await window.mouse.up();
  await expect(tip).toHaveCount(0);
});

test("패널 토글: 검토 패널은 접힌 채 시작, 사이드·검토 접기/펼치기 (LY-02·04, DS 10.1)", async ({ window }) => {
  await openProject(window);
  await expect.poll(() => paneWidth(window, "review")).toBe(0);
  await window.getByRole("button", { name: "검토 패널" }).click();
  await expect.poll(() => paneWidth(window, "review")).toBeGreaterThan(300);
  await window.getByRole("button", { name: "검토 패널" }).click();
  await expect.poll(() => paneWidth(window, "review")).toBe(0);
  await window.getByRole("button", { name: "사이드 패널" }).click();
  await expect.poll(() => paneWidth(window, "side")).toBe(0);
});

// 탭 없이 터미널만 열면 빈 에디터 영역을 남기지 않음 (디자인 개선 P0-2, DS 10.1)
test("빈 검토 패널: 탭 없이 하단만 열면 에디터 접힘·검토 최소 너비, 파일을 열면 에디터 펼침", async ({ window }) => {
  await openProject(window);
  const editorHeight = async (): Promise<number> =>
    Math.round((await window.locator('[data-panel][id="editor"]').boundingBox())?.height ?? -1);
  await window.getByRole("button", { name: "하단 패널" }).click();
  // 패널 측정값은 그룹 반올림으로 1~2px 차이 (기본 500도 502로 잼)
  await expect.poll(async () => Math.abs((await paneWidth(window, "review")) - 360)).toBeLessThanOrEqual(4);
  await expect.poll(editorHeight).toBe(0);
  // 0 높이 패널 안에서 잘린 빈 상태는 Playwright가 보이는 것으로 판정하므로, 하단 패널이 열 전체를 쓰는지로 확인
  const height = async (id: string): Promise<number> =>
    Math.round((await window.locator(`[data-panel][id="${id}"]`).boundingBox())?.height ?? -1);
  await expect.poll(async () => (await height("review")) - (await height("bottom"))).toBeLessThanOrEqual(2);

  await window
    .locator("[data-component=ExplorerPanel]")
    .getByRole("treeitem", { name: /README/ })
    .click();
  await expect.poll(editorHeight).toBeGreaterThan(200);
  await expect.poll(() => paneWidth(window, "review")).toBeGreaterThan(400);
});

// 검토 패널만 직접 열면 빈 상태 안내 (DS 11.18)
test("검토 패널만 열면 빈 상태 안내와 빠른 열기", async ({ window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "검토 패널" }).click();
  const empty = window.locator("[data-component=EditorEmpty]");
  await expect(empty).toBeVisible();
  await expect(empty.getByRole("button", { name: /빠른 열기/ })).toBeVisible();
});

test("1024~1279px: 사이드 패널 자동 접힘 → 오버레이로 열림, Esc로 닫힘, 넓히면 복원 (DS 10.2)", async ({
  app,
  window,
}) => {
  await openProject(window);
  await expect.poll(() => paneWidth(window, "side")).toBeGreaterThan(100);
  const resize = (width: number) =>
    app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setSize(size, 820), width);

  await resize(1100);
  await expect(window.locator("[data-component=AppShell]")).toHaveAttribute("data-responsive", "compact");
  await expect.poll(() => paneWidth(window, "side")).toBe(0);
  const overlay = window.locator("[data-component=SidePanel][data-overlay]");
  await expect(overlay).toHaveCount(0);

  const toggle = window.getByRole("button", { name: "사이드 패널", exact: true });
  await toggle.click();
  await expect(overlay).toBeVisible();
  await expect(overlay.getByRole("tree", { name: "파일" })).toBeVisible();
  // 열면 안으로 포커스 (플라이아웃 관례 — 머리 버튼보다 트리)
  await expect(overlay.getByRole("tree", { name: "파일" })).toBeFocused();
  // 오버레이는 대화 패널을 밀지 않음
  expect(await paneWidth(window, "side")).toBe(0);
  await window.keyboard.press("Escape");
  await expect(overlay).toHaveCount(0);
  // 닫히면 연 자리로 (포커스가 body로 사라지지 않음)
  await expect(toggle).toBeFocused();
  // 키보드로 열고 닫아도 같음
  await window.keyboard.press("Enter");
  await expect(overlay.getByRole("tree", { name: "파일" })).toBeFocused();
  await window.keyboard.press("Escape");
  await expect(toggle).toBeFocused();

  await resize(1440);
  await expect(window.locator("[data-component=AppShell]")).toHaveAttribute("data-responsive", "wide");
  await expect.poll(() => paneWidth(window, "side")).toBeGreaterThan(100);
});

test("오버레이 스크롤바: 스크롤 중에만 data-scrolling, 잠시 뒤 해제 (UX 6)", async ({ window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("긴 응답 보여줘");
  await input.press("Enter");
  const scroller = window.locator("[data-component=ChatScroll]");
  // 긴 응답 시나리오는 중단 전까지 끝나지 않음: 턴 종료("보내기")가 아니라 마지막 문단이 그려질 때까지
  // (예전에는 턴이 시작되기 전 "보내기"를 보고 통과하는 경쟁 조건이라 간헐 실패)
  await expect(scroller.getByText("문단 40.", { exact: false })).toBeVisible({ timeout: 15_000 });
  await expect(scroller).not.toHaveAttribute("data-scrolling", { timeout: 3_000 });
  await scroller.evaluate((el) => el.scrollTo({ top: 0 }));
  await expect(scroller).toHaveAttribute("data-scrolling", "");
  await expect(scroller).not.toHaveAttribute("data-scrolling", { timeout: 3_000 });
});

// 응답 중 진행 글("서브에이전트 · 코드 구조 조사 · 3초")이 대화 설정 캡슐과 자리를 다투면 캡슐이 두 줄로 접혔음 → 진행 글이 먼저 줄어듦
test("응답 중 긴 진행 글이 있어도 입력창 아래 대화 설정은 한 줄", async ({ app, window }) => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
  await openProject(window);
  await window.getByRole("treeitem", { name: /README\.md/ }).click();
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("에이전트 실행해서 구조 조사해");
  await input.press("Enter");
  const progress = window.locator("[data-component=TurnProgress]");
  await expect(progress).toContainText("서브에이전트", { timeout: 10_000 });
  const bar = window.locator("[data-component=ConfigBar]");
  const group = bar.getByRole("group", { name: "대화 설정" });
  const [barBox, groupBox] = await Promise.all([bar.boundingBox(), group.boundingBox()]);
  expect(barBox?.height ?? 0).toBeLessThanOrEqual((groupBox?.height ?? 0) + 1);
});

// LY-05 (목업 12-10): 보기 메뉴의 프리셋은 접힘만이 아니라 폭까지 — 검토 집중은 대화 최소 420, 균형·초기화는 기본 500
test("레이아웃 프리셋·초기화: 검토 집중은 대화를 최소로, 균형은 기본 폭, 초기화는 사이드를 펼치고 기본 폭으로", async ({
  app,
  window,
}) => {
  await openProject(window);
  const review = window.locator("[data-component=EditorArea]");
  const side = window.locator("[data-component=ExplorerPanel]");
  const width = async (): Promise<number> => Math.round((await review.boundingBox())?.width ?? 0);
  const innerWidth = await window.evaluate(() => globalThis.innerWidth);

  await runMenuCommand(app, "view.layoutReview");
  await expect(review).toBeVisible();
  // 사이드 240 · 대화 최소 420을 뺀 나머지 (패널 사이 간격만큼 오차)
  await expect.poll(width).toBeGreaterThan(innerWidth - 44 - 240 - 420 - 24);
  // 대화가 최소 폭이어도 입력창 설정 캡슐은 한 줄 (글이 두 줄로 깨지지 않게 thinking은 아이콘만)
  const settingsGroup = window.getByRole("group", { name: "대화 설정" });
  // 버튼 높이는 고정이라 글이 두 줄로 넘치면 내용 높이만 커짐 → 넘치는 버튼이 없어야 함
  await expect
    .poll(() =>
      settingsGroup.evaluate(
        (group) =>
          [...group.querySelectorAll("button")].filter((button) => button.scrollHeight > button.clientHeight + 1)
            .length,
      ),
    )
    .toBe(0);
  await expect(settingsGroup.getByRole("button", { name: "thinking" })).toBeVisible();

  await runMenuCommand(app, "view.layoutBalanced");
  await expect.poll(async () => Math.abs((await width()) - 500)).toBeLessThan(16);

  // 사이드를 접고 검토를 넓힌 뒤 초기화 → 사이드 펼침 · 검토 기본 폭
  await runMenuCommand(app, "view.layoutReview");
  await runMenuCommand(app, "view.toggleSide");
  await expect(side).toBeHidden();
  await runMenuCommand(app, "view.resetLayout");
  await expect(side).toBeVisible();
  await expect.poll(async () => Math.abs((await width()) - 500)).toBeLessThan(16);
});

// 설정 › 레이아웃 (목업 12-10): 파일을 열어도 검토를 펼치지 않게 · 기본 프리셋 "검토 집중"은 처음 펼칠 때 최대 폭
test("설정 › 레이아웃: 검토 자동 펼침을 끄면 파일을 열어도 접힌 채, 기본 프리셋 검토 집중은 처음 펼칠 때 넓게", async ({
  app,
  window,
}) => {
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
  await settings.getByRole("navigation", { name: "설정 항목" }).getByRole("button", { name: "레이아웃" }).click();
  await settings.getByRole("switch", { name: "파일을 열면 검토 패널 펼치기" }).click();

  const tree = window.getByRole("tree", { name: "파일" });
  const review = window.locator("[data-component=EditorArea]");
  await tree.getByRole("treeitem", { name: /README\.md/ }).dblclick();
  await expect(window.getByRole("tab", { name: /README\.md/ })).toHaveCount(1);
  await expect(review).toBeHidden();

  // 다시 켜고 기본 프리셋 "검토 집중" → 이 창에서 처음 펼칠 때 최대 폭
  await settings.getByRole("switch", { name: "파일을 열면 검토 패널 펼치기" }).click();
  const preset = settings.getByRole("radio", { name: /검토 집중/ });
  await preset.click();
  await expect(preset).toHaveAttribute("aria-checked", "true");
  await tree.getByRole("treeitem", { name: /package\.json/ }).dblclick();
  await expect(review).toBeVisible();
  const innerWidth = await window.evaluate(() => globalThis.innerWidth);
  await expect
    .poll(async () => Math.round((await review.boundingBox())?.width ?? 0))
    .toBeGreaterThan(innerWidth - 44 - 240 - 420 - 24);
});

// GX 최소 폭 감사: 대화 420px에서 diff 기호 칸(4px)이 기호보다 좁아 "+export"처럼 코드에 붙었고, 진행 글은 "승" 한 글자 조각으로 잘렸음
test("대화 최소 폭: diff 기호는 코드와 떨어지고, 진행 글은 조각으로 잘리지 않으며 넓히면 단계 글이 보임", async ({
  app,
  window,
}) => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
  await openProject(window);
  await runMenuCommand(app, "view.layoutReview");
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("로그인 폼 만들어줘");
  await input.press("Enter");
  const signs = window.locator("[data-component=DiffPreview] span[aria-hidden]");
  await expect(signs.first()).toBeVisible({ timeout: 10_000 });
  // 기호 글자가 칸보다 넓으면 옆 코드 쪽으로 넘침
  expect(
    await signs.evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).length),
  ).toBe(0);

  const progress = window.locator("[data-component=TurnProgress]");
  await expect(progress).toContainText("승인 대기", { timeout: 10_000 });
  // 보이는 진행 글은 잘림 없이 온전해야 함 (자리가 없으면 아예 숨김). 단계 글 속 글자만 말줄임 허용
  const clipped = (): Promise<number> =>
    progress.evaluate(
      (node) =>
        [node, ...node.querySelectorAll("span")].filter(
          (span) =>
            span.clientWidth > 0 &&
            span.scrollWidth > span.clientWidth + 1 &&
            !span.parentElement?.hasAttribute("data-turn-progress-step"),
        ).length,
    );
  expect(await clipped()).toBe(0);
  await expect(progress.locator("[data-turn-progress-step]")).toBeHidden();

  // 검토 패널을 줄여 대화를 넓히면 단계 글("승인 대기")이 경과 초와 함께 보임
  await window.getByRole("separator", { name: "검토 패널 크기" }).focus();
  await window.keyboard.press("Shift+ArrowRight", { delay: 30 });
  await window.keyboard.press("Shift+ArrowRight", { delay: 30 });
  await window.keyboard.press("Shift+ArrowRight", { delay: 30 });
  await window.keyboard.press("Shift+ArrowRight", { delay: 30 });
  await expect(progress.locator("[data-turn-progress-step]")).toBeVisible();
  await expect(progress.locator("[data-turn-progress-step]")).toContainText("승인 대기");
  expect(await clipped()).toBe(0);
});

// 목업 09-04: 하단 패널 최대화 — 에디터 카드를 접어 터미널이 검토 열 전체, 다시 누르면(또는 탭 바 두 번 클릭) 복원,
// 최대화한 채 파일을 열면 풀어서 편집기를 보임
test("하단 패널 최대화: 버튼·탭 바 두 번 클릭으로 토글, 파일을 열면 풀림", async ({ window }) => {
  await openProject(window);
  const tree = window.getByRole("tree", { name: "파일" });
  await tree.getByRole("treeitem", { name: /README\.md/ }).dblclick();
  await window.getByRole("button", { name: "하단 패널", exact: true }).click();
  const editor = window.getByRole("region", { name: "검토" });
  const bottom = window.getByRole("region", { name: "하단 패널" });
  await expect(bottom).toBeVisible();
  const height = async (locator: typeof editor): Promise<number> => (await locator.boundingBox())?.height ?? 0;
  const normalBottom = await height(bottom);

  await window.getByRole("button", { name: "패널 최대화" }).click();
  await expect.poll(() => height(editor)).toBeLessThan(2);
  await expect.poll(() => height(bottom)).toBeGreaterThan(normalBottom * 1.5);
  await window.getByRole("button", { name: "패널 복원" }).click();
  await expect.poll(() => height(editor)).toBeGreaterThan(100);

  // 탭 바 빈 자리 두 번 클릭 (탭 위가 아닌 곳)
  const bar = bottom.locator("[data-component=BottomPanel] > div").first();
  const box = await bar.boundingBox();
  await window.mouse.dblclick((box?.x ?? 0) + (box?.width ?? 0) * 0.45, (box?.y ?? 0) + (box?.height ?? 0) / 2);
  await expect.poll(() => height(editor)).toBeLessThan(2);

  // 최대화한 채 파일을 열면 풀림
  await tree.getByRole("treeitem", { name: /package\.json/ }).dblclick();
  await expect.poll(() => height(editor)).toBeGreaterThan(100);
  await expect(window.getByRole("button", { name: "패널 최대화" })).toBeVisible();
});

// 대화 개요는 지금 대화 하나의 정보라 액티비티 바(프로젝트 도구)가 아니라 대화 헤더 버튼 → 대화 오른쪽 열
test("대화 개요: 대화 헤더 버튼과 ⌘⇧O로 대화 오른쪽 열을 여닫고, 액티비티 바에는 없다", async ({ app, window }) => {
  await openProject(window);
  const activityBar = window.locator("[data-component=ActivityBar]");
  await expect(activityBar.getByRole("button", { name: "Git" })).toBeVisible();
  await expect(activityBar.getByRole("button", { name: "대화 개요" })).toHaveCount(0);

  const toggle = window.locator("[data-component=ChatHeader]").getByRole("button", { name: "대화 개요" });
  const column = window.locator("[data-component=ChatArea] [data-component=ChatOverview]");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(column.locator("[data-component=OverviewPanel]")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  // 사이드 패널은 그대로 (개요가 사이드 패널을 차지하지 않음)
  await expect(window.locator("[data-component=ExplorerPanel]")).toBeVisible();
  // 대화 오른쪽에 붙음
  const [chatBox, columnBox] = await Promise.all([
    window.locator("[data-component=ChatPanel]").boundingBox(),
    column.boundingBox(),
  ]);
  expect(columnBox && chatBox && columnBox.x >= chatBox.x + chatBox.width - 1).toBe(true);

  await column.getByRole("button", { name: "개요 닫기" }).click();
  await expect(column).toHaveCount(0);
  await runMenuCommand(app, "view.overview");
  await expect(column).toBeVisible();
  await runMenuCommand(app, "view.overview");
  await expect(column).toHaveCount(0);
});
