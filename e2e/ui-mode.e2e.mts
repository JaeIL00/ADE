import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { ElectronApplication } from "@playwright/test";
import { expect, openProject, runMenuCommand, test } from "./fixtures/app.mts";

// 로그인 쿠키를 주는 dev 서버 흉내: /login이 HttpOnly 쿠키(Max-Age)를 줌, / 는 쿠키 유무를 보임
const PAGE = (loggedIn: boolean): string => `<!doctype html>
<html><body>
<p id="state">${loggedIn ? "LOGGED-IN" : "NO-COOKIE"}</p>
<button class="primary" onclick="fetch('/login').then(() => { document.getElementById('sent').textContent = 'LOGIN-SENT'; })">로그인</button>
<p id="sent"></p>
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
  // 보내면 겹친 대화가 펼쳐짐 → 가짜 Agent의 턴이 끝나면 자동 접힘 → 캡슐 "완료"
  const tabs = window.locator("[data-component=ChatTabs]");
  await expect(tabs).toHaveAttribute("data-overlay", /right|bottom/);
  await expect(tabs).toBeHidden({ timeout: 15_000 });
  const capsule = pane.locator("[data-component=OverlayCapsule]");
  await expect(capsule).toHaveAttribute("data-status", "done");

  // 캡슐을 눌러 펼치면 요청 블록(UI 선택) + 스크린샷 첨부
  await capsule.click();
  await expect(tabs).toBeVisible();
  const message = tabs
    .locator("[data-component=UserMessage]")
    .filter({ has: window.locator("[data-component=AutoRequestBlock]") });
  await expect(message.locator("[data-component=AutoRequestBlock]")).toContainText(/UI 선택 · <button>/, {
    timeout: 10_000,
  });
  await expect(message.locator("[data-component=SentAttachments] [data-component=AttachmentTile]")).toContainText(
    "ui-선택.png",
  );

  // 버튼에 소스 속성이 없음 → 연결 안내 → 연결 요청
  const header = pane.locator("[data-component=PreviewHeader]");
  await expect(header).toContainText("소스 위치 연결 안 됨");
  await header.getByRole("button", { name: "Claude에게 연결 요청" }).click();
  await expect(tabs).toBeVisible();
  await expect(tabs.locator("[data-component=AutoRequestBlock]").last()).toContainText("소스 위치 연결 · ADE 요청", {
    timeout: 10_000,
  });

  // ⌘⇧I로 나가면 대화 열이 돌아옴
  await runMenuCommand(app, "view.uiMode");
  await expect(pane).toHaveCount(0);
  await expect(tabs).toBeVisible();
  await expect(tabs).not.toHaveAttribute("data-overlay", /.*/);
  await expect(window.locator("[data-component=ChatTabStrip]")).toBeVisible();
});
