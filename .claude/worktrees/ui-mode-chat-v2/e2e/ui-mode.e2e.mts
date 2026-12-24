import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { ElectronApplication, Page } from "@playwright/test";
import { expect, openProject, runMenuCommand, test } from "./fixtures/app.mts";

// 로그인 쿠키를 주는 dev 서버 흉내: /login이 HttpOnly 쿠키(Max-Age)를 줌, / 는 쿠키 유무를 보임
const PAGE = (loggedIn: boolean): string => `<!doctype html>
<html><body>
<p id="state">${loggedIn ? "LOGGED-IN" : "NO-COOKIE"}</p>
<button class="primary" onclick="fetch('/login').then(() => { document.getElementById('sent').textContent = 'LOGIN-SENT'; })">로그인</button>
<p id="sent"></p>
<button class="far" style="position: fixed; right: 24px; top: 160px">오른쪽 버튼</button>
</body></html>`;

const server: { current: Server | null; port: number } = { current: null, port: 0 };

test.beforeAll(async () => {
  const next = createServer((req, res) => {
    const login = req.url === "/login";
    const loggedIn = (req.headers.cookie ?? "").includes("session=ok");
    res.writeHead(200, {
      "Content-Type": login ? "text/plain" : "text/html; charset=utf-8",
      ...(login ? { "Set-Cookie": "session=ok; HttpOnly; Max-Age=3600; Path=/" } : {}),
    });
    res.end(login ? "ok" : PAGE(loggedIn));
  });
  // 루프백에만 열어 방화벽 확인 창이 뜨지 않게
  await new Promise<void>((resolve) => next.listen(0, "127.0.0.1", resolve));
  server.current = next;
  server.port = (next.address() as AddressInfo).port;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => (server.current ? server.current.close(() => resolve()) : resolve()));
});

// 프리뷰 guest(webview) 안에서 JS 실행 (없으면 null)
const guestEval = (app: ElectronApplication, code: string): Promise<unknown> =>
  app.evaluate(async ({ webContents }, js) => {
    const guest = webContents.getAllWebContents().find((wc) => wc.getType() === "webview" && !wc.isDestroyed());
    return guest ? guest.executeJavaScript(js).catch(() => null) : null;
  }, code);

// guest 안 요소 가운데를 실제 마우스 입력으로 클릭 (선택 preload는 신뢰된 포인터 이벤트를 받음)
const clickInGuest = (app: ElectronApplication, selector: string): Promise<void> =>
  app.evaluate(async ({ webContents }, sel) => {
    const guest = webContents.getAllWebContents().find((wc) => wc.getType() === "webview" && !wc.isDestroyed());
    const point = (await guest?.executeJavaScript(
      `(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`,
    )) as { x: number; y: number } | undefined;
    point && guest?.sendInputEvent({ type: "mouseMove", ...point });
    point && guest?.sendInputEvent({ type: "mouseDown", ...point, button: "left", clickCount: 1 });
    point && guest?.sendInputEvent({ type: "mouseUp", ...point, button: "left", clickCount: 1 });
  }, selector);

// guest 안 요소 가운데의 창 좌표 (호스트 마우스로 누를 자리 — 겹친 대화를 거쳐 가는지 봄)
const hostPointOf = async (
  app: ElectronApplication,
  window: Page,
  selector: string,
): Promise<{ x: number; y: number }> => {
  const inner = (await guestEval(
    app,
    `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
  )) as { x: number; y: number };
  const box = await window.locator("[data-component=PreviewPane] webview").boundingBox();
  return { x: (box?.x ?? 0) + inner.x, y: (box?.y ?? 0) + inner.y };
};

const pageState = (app: ElectronApplication): Promise<unknown> =>
  guestEval(app, "document.getElementById('state')?.textContent ?? null");

// 설계 UI-MODE-PREVIEW: 로그인 유지 → 요소 선택 → Claude 요청 → 겹친 대화·캡슐 → 소스 연결 요청 → 나가기
test("UI 모드: 프리뷰 로그인 유지, 요소를 골라 요청하면 대화에 UI 선택 요청과 스크린샷", async ({ app, window }) => {
  test.setTimeout(90_000);
  await openProject(window);
  const composer = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(composer).toBeEnabled({ timeout: 10_000 });

  // ⌘⇧I → dev 서버가 없으니 배너 → 주소 직접 입력
  await runMenuCommand(app, "view.uiMode");
  const pane = window.locator("[data-component=PreviewPane]");
  await expect(pane).toBeVisible();
  await pane.getByRole("button", { name: "주소 직접 입력" }).click();
  const address = pane.getByRole("textbox", { name: "프리뷰 주소" });
  await expect(address).toBeFocused();
  await address.fill(`localhost:${server.port}`);
  await address.press("Enter");
  await expect.poll(() => pageState(app), { timeout: 15_000 }).toBe("NO-COOKIE");

  // 선택 상태가 아니면 클릭은 앱 조작 → 로그인 → ⟳ 뒤에도 쿠키 유지
  await clickInGuest(app, "button.primary");
  await expect.poll(() => guestEval(app, "document.getElementById('sent').textContent")).toBe("LOGIN-SENT");
  await pane.locator("[data-component=PreviewHeader]").getByRole("button", { name: "새로고침" }).click();
  await expect.poll(() => pageState(app), { timeout: 10_000 }).toBe("LOGGED-IN");

  // ⌘⇧C → 버튼 클릭 = 요소 선택 → 그 자리 입력창 (선택 상태가 guest에 닿기 전 클릭이면 다시)
  await runMenuCommand(app, "preview.pick");
  await expect(pane.getByRole("button", { name: "선택" })).toHaveAttribute("aria-pressed", "true");
  const pickInput = pane.locator("[data-component=PickInput]");
  await expect(async () => {
    await clickInGuest(app, "button.primary");
    await expect(pickInput).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await expect(pickInput).toContainText("<button>");
  const prompt = pickInput.getByRole("textbox", { name: "고칠 내용" });
  await expect(prompt).toBeFocused();
  await prompt.fill("더 크게, 주황색으로");
  await prompt.press("Enter");
  await expect(pickInput).toBeHidden({ timeout: 10_000 });
  // 보내면 겹친 대화가 펼쳐지고, 턴이 끝나도 펼친 채 (V2 C16 자동 접힘 없음)
  const tabs = window.locator("[data-component=ChatTabs]");
  await expect(tabs).toHaveAttribute("data-overlay", /right|bottom/);
  await expect(tabs).toBeVisible();

  // 머리 한 줄 (V2 C5): 겹친 대화 머리가 보이고 대화 머리는 숨김
  await expect(tabs.locator("[data-component=OverlayChatHeader]")).toBeVisible();
  await expect(tabs.locator("[data-component=ChatHeader]").first()).toBeHidden();

  // 폭 핸들 (V2 C1): ← 한 번이면 16px 넓어짐
  const handle = tabs.getByRole("separator", { name: "대화 폭" });
  const before = Number(await handle.getAttribute("aria-valuenow"));
  await handle.focus();
  await handle.press("ArrowLeft");
  await expect(handle).toHaveAttribute("aria-valuenow", String(before + 16));

  // 선택 중 투과 (V2 C3): 펼친 대화 아래 버튼을 호스트 마우스로 눌러도 골라짐, 입력창은 대화 위
  await expect(tabs).toHaveAttribute("data-overlay", "right");
  await runMenuCommand(app, "preview.pick");
  await expect(tabs).toHaveAttribute("data-see-through", "true");
  const far = await hostPointOf(app, window, "button.far");
  const overlayBox = await tabs.boundingBox();
  expect(far.x).toBeGreaterThan(overlayBox?.x ?? Infinity);
  await expect(async () => {
    await window.mouse.click(far.x, far.y);
    await expect(pickInput).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await expect(pickInput).toContainText("<button>");
  await expect(tabs).toHaveAttribute("data-see-through", "true");
  await pickInput.getByRole("textbox", { name: "고칠 내용" }).press("Escape");
  await expect(pickInput).toBeHidden();
  await expect(tabs).not.toHaveAttribute("data-see-through", /.*/);

  // 요청 블록(UI 선택) + 보낸 UI 대상 타일 (스크린샷, 이름은 칩 글)
  const message = tabs
    .locator("[data-component=UserMessage]")
    .filter({ has: window.locator("[data-component=AutoRequestBlock]") });
  await expect(message.locator("[data-component=AutoRequestBlock]")).toContainText(/UI 선택 · <button>/, {
    timeout: 10_000,
  });
  await expect(
    message.locator("[data-component=SentAttachments] [data-component=AttachmentTile][data-kind=uiTarget]"),
  ).toContainText("<button>");

  // 버튼에 소스 속성이 없음 → 연결 안내 → 연결 요청
  const header = pane.locator("[data-component=PreviewHeader]");
  await expect(header).toContainText("소스 위치 연결 안 됨");
  await header.getByRole("button", { name: "Claude에게 연결 요청" }).click();
  await expect(tabs).toBeVisible();
  await expect(tabs.locator("[data-component=AutoRequestBlock]").last()).toContainText("소스 위치 연결 · ADE 요청", {
    timeout: 10_000,
  });

  // 겹친 대화 머리 제목 → 대화 목록 팝오버, 검색 필드에 포커스, Esc로 닫힘 (V2 C7)
  await tabs
    .locator("[data-component=OverlayChatHeader]")
    .getByRole("button", { name: /^대화 목록 · 지금:/ })
    .click();
  const sessionsPopover = window.locator("[data-component=SessionsPopover]");
  await expect(sessionsPopover).toBeVisible();
  await expect(sessionsPopover.getByRole("searchbox", { name: "대화 검색" })).toBeFocused();
  await window.keyboard.press("Escape");
  await expect(sessionsPopover).toBeHidden();

  // 대화에 붙이기 (V2 C10·C11): 요소를 골라 ⌘⏎ → 컴포저에 UI 대상 칩, 입력창 닫힘
  await runMenuCommand(app, "preview.pick");
  await expect(async () => {
    await clickInGuest(app, "button.primary");
    await expect(pickInput).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await pickInput.getByRole("textbox", { name: "고칠 내용" }).press("Meta+Enter");
  await expect(pickInput).toBeHidden({ timeout: 10_000 });
  await expect(
    tabs.locator(
      "[data-component=AttachmentTray][data-mode=draft] [data-component=AttachmentCard][data-kind=uiTarget]",
    ),
  ).toContainText("<button>");

  // 두 번째 대상(대화 아래 버튼)을 메모와 함께 붙이고, 칩에 hover하면 위치 안내, 컴포저에서 함께 보냄 (C12~C15)
  const draftCards = tabs.locator(
    "[data-component=AttachmentTray][data-mode=draft] [data-component=AttachmentCard][data-kind=uiTarget]",
  );
  await runMenuCommand(app, "preview.pick");
  await expect(async () => {
    const point = await hostPointOf(app, window, "button.far");
    await window.mouse.click(point.x, point.y);
    await expect(pickInput).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await expect(pickInput).toContainText("대상 1개 모음");
  await pickInput.getByRole("textbox", { name: "고칠 내용" }).fill("오른쪽 버튼도 같은 크기로");
  await pickInput.getByRole("textbox", { name: "고칠 내용" }).press("Meta+Enter");
  await expect(pickInput).toBeHidden({ timeout: 10_000 });
  await expect(draftCards).toHaveCount(2);
  await expect(draftCards.nth(1)).toContainText("오른쪽 버튼도 같은 크기로");
  await draftCards.nth(0).hover();
  // Base UI 툴팁은 role="tooltip"이 없어 글로 찾음 (점선 핀은 프리뷰의 닫힌 shadow DOM이라 pick-core 단위 테스트가 봄)
  await expect(window.getByText("붙일 때 위치")).toBeVisible();
  await composer.fill("두 버튼 크기를 맞춰 주세요");
  await composer.press("Enter");
  await expect(tabs.locator("[data-component=AutoRequestBlock]").last()).toContainText("UI 선택 2개", {
    timeout: 10_000,
  });
  await expect(draftCards).toHaveCount(0);

  // ⌘⇧I로 나가면 대화 열이 돌아옴
  await runMenuCommand(app, "view.uiMode");
  await expect(pane).toHaveCount(0);
  await expect(tabs).toBeVisible();
  await expect(tabs).not.toHaveAttribute("data-overlay", /.*/);
  await expect(window.locator("[data-component=ChatTabStrip]")).toBeVisible();
});
