import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, openProject, runMenuCommand, test } from "./fixtures/app.mts";

// electron 패키지는 실제 실행 파일 경로를 내보냄 (.bin/electron 감싸개는 SIGKILL을 앱에 넘기지 않음)
const ELECTRON = createRequire(import.meta.url)("electron") as string;
const CDP_APP = join(import.meta.dirname, "fixtures", "cdp-app", "main.cjs");
const DEVTOOLS_LINE = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//;

type Point = { readonly x: number; readonly y: number };

// 이 테스트가 띄운 앱 프로세스 (실패해도 afterEach에서 정리)
const launched: ChildProcess[] = [];
const dataDirs: string[] = [];

/**
 * 테스트 앱 실행 (창은 띄우지 않음)
 * @param port - 디버깅 포트 (0이면 아무 빈 포트)
 * @returns 프로세스와 stderr에서 읽은 실제 포트
 */
const launchCdpApp = (
  port: number,
  userData: string,
): Promise<{ readonly child: ChildProcess; readonly port: number }> =>
  new Promise((resolve, reject) => {
    const child = spawn(ELECTRON, [CDP_APP, `--remote-debugging-port=${port}`], {
      env: { ...process.env, CDP_APP_USER_DATA: userData },
      stdio: ["ignore", "ignore", "pipe"],
    });
    launched.push(child);
    const seen = { text: "" };
    child.stderr?.on("data", (chunk: Buffer) => {
      seen.text += chunk.toString();
      const found = DEVTOOLS_LINE.exec(seen.text);
      found && resolve({ child, port: Number(found[1]) });
    });
    child.once("exit", (code) => reject(new Error(`테스트 앱이 포트를 알리기 전에 끝남 (${code}): ${seen.text}`)));
  });

const exited = (child: ChildProcess): Promise<void> =>
  child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve()
    : new Promise((resolve) => child.once("exit", () => resolve()));

test.afterEach(async () => {
  const children = launched.splice(0);
  children.forEach((child) => child.kill("SIGKILL"));
  await Promise.all(children.map(exited));
  await Promise.all(dataDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

// 테스트 자신의 CDP 연결로 앱 페이지에서 식 계산 (ADE와 따로 확인)
const appEval = async (port: number, expression: string): Promise<unknown> => {
  const list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as {
    readonly type: string;
    readonly webSocketDebuggerUrl: string;
  }[];
  const page = list.find((target) => target.type === "page");
  const socket = new WebSocket(page?.webSocketDebuggerUrl ?? "");
  const reply = await new Promise<unknown>((resolve, reject) => {
    socket.addEventListener("open", () =>
      socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true } })),
    );
    socket.addEventListener("message", (event) => resolve(JSON.parse(String(event.data))));
    socket.addEventListener("error", () => reject(new Error("CDP 연결 실패")));
  }).finally(() => socket.close());
  return (reply as { result?: { result?: { value?: unknown } } }).result?.result?.value;
};

// 실패(앱 재시작 중 등)는 null로 — poll이 다시 시도
const appValue = (port: number, expression: string): Promise<unknown> => appEval(port, expression).catch(() => null);

// 앱 요소 가운데 (앱 CSS 좌표)
const centerIn = async (port: number, selector: string): Promise<Point> =>
  (await appEval(
    port,
    `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
  )) as Point;

/**
 * 앱 요소를 프리뷰 캔버스에서 실제 마우스로 클릭 (축소·가운데 배치는 제품 규칙 그대로 계산)
 */
const clickInCanvas = async (window: Page, port: number, selector: string): Promise<void> => {
  const box = await window.locator("[data-component=PreviewScreencast]").boundingBox();
  const frame = (await appEval(port, "({ width: innerWidth, height: innerHeight })")) as {
    readonly width: number;
    readonly height: number;
  };
  const point = await centerIn(port, selector);
  const scale = box ? Math.min(1, box.width / frame.width, box.height / frame.height) : 0;
  const left = box ? box.x + (box.width - frame.width * scale) / 2 : 0;
  const top = box ? box.y + (box.height - frame.height * scale) / 2 : 0;
  await window.mouse.click(left + point.x * scale, top + point.y * scale);
};

// 설계 UI-MODE-ELECTRON: 포트로 붙기 → 화면 → 클릭·한글·<select> → 고르고 보내기 → 앱 재시작 뒤 다시 연결
test("UI 모드 Electron 앱: 디버깅 포트로 붙어 조작하고, 고른 요소를 보내고, 앱을 다시 켜면 다시 연결", async ({
  app,
  window,
}) => {
  test.setTimeout(120_000);
  const userData = await mkdtemp(join(tmpdir(), "ade-e2e-cdp-app-"));
  dataDirs.push(userData);
  const first = await launchCdpApp(0, userData);
  const port = first.port;
  await expect.poll(() => appValue(port, "document.readyState"), { timeout: 15_000 }).toBe("complete");

  await openProject(window);
  await expect(window.getByRole("textbox", { name: "메시지 입력" })).toBeEnabled({ timeout: 10_000 });

  // ⌘⇧I → 주소 칸에 디버깅 포트 → ⚡ 칩(창 제목) + 화면 크기
  await runMenuCommand(app, "view.uiMode");
  const pane = window.locator("[data-component=PreviewPane]");
  await expect(pane).toBeVisible();
  await pane.getByRole("button", { name: "주소 직접 입력" }).click();
  const address = pane.getByRole("textbox", { name: "프리뷰 주소" });
  await address.fill(String(port));
  await address.press("Enter");
  const header = pane.locator("[data-component=PreviewHeader]");
  const chip = header.getByRole("combobox", { name: "프리뷰 대상" });
  await expect(chip).toContainText("CDP 테스트 앱", { timeout: 15_000 });
  await expect(chip.locator("svg").first()).toBeVisible();
  // 크기 표시는 첫 프레임을 그린 뒤에 생김
  await expect(header).toContainText(/\d+×\d+ · \d+%/, { timeout: 10_000 });
  await expect(header).toContainText("클릭해 앱 조작");

  // 캔버스 클릭 → 앱 버튼 (앱 document.title이 바뀜)
  await clickInCanvas(window, port, "#rename");
  await expect.poll(() => appValue(port, "document.title")).toBe("바뀐 제목");
  await expect(pane.getByRole("textbox", { name: "앱 조작" })).toBeFocused();
  await expect(header).toContainText("키 입력 → 앱");

  // 입력칸 클릭 → 숨은 입력칸에 글자 넣기 → 앱 입력칸에 한글
  await clickInCanvas(window, port, "#text");
  await expect.poll(() => appValue(port, "document.activeElement?.id")).toBe("text");
  await window.keyboard.insertText("한글");
  await expect.poll(() => appValue(port, "document.getElementById('text').value")).toBe("한글");
  // 보통 키 입력은 keydown으로 앱에 (숨은 입력칸에는 남지 않음)
  await window.keyboard.type("ab");
  await expect.poll(() => appValue(port, "document.getElementById('text').value")).toBe("한글ab");
  await expect(pane.getByRole("textbox", { name: "앱 조작" })).toHaveValue("");

  // <select> 클릭 → ADE 목록에서 두 번째 → 앱 값 바뀜 (진짜 창 목록은 뜨지 않음)
  await clickInCanvas(window, port, "#pick");
  const options = window.getByRole("menu", { name: "옵션" });
  await expect(options).toBeVisible();
  await options.getByRole("menuitemradio", { name: "둘" }).click();
  await expect.poll(() => appValue(port, "document.getElementById('pick').value")).toBe("둘");
  await expect(options).toBeHidden();

  // ⌘⇧C + 버튼 클릭 → 그 자리 입력창 → 보내기 (선택 상태가 앱에 닿기 전 클릭이면 다시)
  await runMenuCommand(app, "preview.pick");
  await expect(header.getByRole("button", { name: "선택" })).toHaveAttribute("aria-pressed", "true");
  const pickInput = pane.locator("[data-component=PickInput]");
  await expect(async () => {
    await clickInCanvas(window, port, "#rename");
    await expect(pickInput).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await expect(pickInput).toContainText("<button>");
  const prompt = pickInput.getByRole("textbox", { name: "고칠 내용" });
  await expect(prompt).toBeFocused();
  await prompt.fill("더 크게");
  await prompt.press("Enter");
  await expect(pickInput).toBeHidden({ timeout: 10_000 });
  const tabs = window.locator("[data-component=ChatTabs]");
  await expect(tabs).toBeHidden({ timeout: 15_000 });
  await pane.locator("[data-component=OverlayCapsule]").click();
  await expect(tabs).toBeVisible();
  const message = tabs
    .locator("[data-component=UserMessage]")
    .filter({ has: window.locator("[data-component=AutoRequestBlock]") });
  const block = message.locator("[data-component=AutoRequestBlock]");
  await expect(block).toContainText(/UI 선택 · <button>/, { timeout: 10_000 });
  await expect(message.locator("[data-component=SentAttachments] [data-component=AttachmentTile]")).toContainText(
    "ui-선택.png",
  );
  await block.getByRole("button", { name: "요청 원문 보기" }).click();
  await expect(block.locator("pre")).toContainText("Electron 앱 · ");

  // 선택 상태를 끄고 (클릭이 다시 앱 조작이 되게)
  const pickButton = header.getByRole("button", { name: "선택" });
  (await pickButton.getAttribute("aria-pressed")) === "true" && (await runMenuCommand(app, "preview.pick"));
  await expect(pickButton).toHaveAttribute("aria-pressed", "false");

  // 앱 종료 → 다시 연결 중… → 같은 포트로 다시 실행 → 화면 복귀 (새 앱에도 클릭이 닿음)
  first.child.kill("SIGTERM");
  await exited(first.child);
  await expect(header.getByText("다시 연결 중…")).toBeVisible({ timeout: 5_000 });
  await launchCdpApp(port, userData);
  await expect(header.getByText("다시 연결 중…")).toBeHidden({ timeout: 15_000 });
  await expect(header).toContainText(/\d+×\d+ · \d+%/);
  await expect.poll(() => appValue(port, "document.readyState"), { timeout: 10_000 }).toBe("complete");
  await expect(async () => {
    await clickInCanvas(window, port, "#rename");
    await expect.poll(() => appValue(port, "document.title"), { timeout: 1_000 }).toBe("바뀐 제목");
  }).toPass({ timeout: 10_000 });
});

// 비어 있는 포트 하나 (잠깐 열었다 닫음)
const freePort = (): Promise<number> =>
  new Promise((resolve) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });

test("UI 모드 Electron 앱: 터미널에 디버깅 포트가 찍힐 때 아직 답이 없어도, 앱이 답하면 저절로 붙음", async ({
  app,
  window,
}) => {
  test.setTimeout(90_000);
  const userData = await mkdtemp(join(tmpdir(), "ade-e2e-cdp-app-"));
  dataDirs.push(userData);
  const port = await freePort();

  await openProject(window);
  await runMenuCommand(app, "view.uiMode");
  const pane = window.locator("[data-component=PreviewPane]");
  await expect(pane).toBeVisible();

  // 앱이 뜨기 전에 터미널에 DevTools 줄 (실제로는 앱 시작 중이라 첫 물음에 답이 없음)
  await window.getByRole("button", { name: "하단 패널" }).click();
  const terminal = window.locator("[data-component=TerminalPanel] .xterm").first();
  await expect(terminal).toBeVisible({ timeout: 10_000 });
  await terminal.click();
  await window.keyboard.type(`echo "DevTools listening on ws://127.0.0.1:${port}/devtools/browser/e2e"\n`);
  await expect(window.locator("[data-component=TerminalPanel] .xterm-rows").first()).toContainText(
    `127.0.0.1:${port}/devtools`,
    { timeout: 10_000 },
  );

  // 첫 물음이 실패한 뒤 앱이 뜸
  await window.waitForTimeout(3_000);
  await launchCdpApp(port, userData);

  const chip = pane.locator("[data-component=PreviewHeader]").getByRole("combobox", { name: "프리뷰 대상" });
  await expect(chip).toContainText("CDP 테스트 앱", { timeout: 15_000 });
  await expect(pane.locator("[data-component=PreviewHeader]")).toContainText(/\d+×\d+ · \d+%/, { timeout: 10_000 });
});
