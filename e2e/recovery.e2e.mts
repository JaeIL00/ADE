import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ElectronApplication, Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { closeApp, expect, launchApp, openProject, test } from "./fixtures/app.mts";

// 장애 대비 (1순위): 앱 로그 · 영역 오류 경계 · Renderer 크래시 복구 · Host 재시작과 재동기화

// 값이 없으면 테스트 실패
const fail = (message: string): never => {
  throw new Error(message);
};
const must = <T,>(value: T | undefined, message: string): T => value ?? fail(message);

const logFile = (userData: string): string => join(userData, "logs", "main.log");
const readLog = (userData: string): Promise<string> => readFile(logFile(userData), "utf8").catch(() => "");

// 첫 창의 Host PID (e2e 빌드 전용 전역)
const hostPid = (app: ElectronApplication, host: string): Promise<number | undefined> =>
  app.evaluate(
    async (_electron, name) =>
      (globalThis as { __adeHostPid?: (host: string) => Promise<number | undefined> }).__adeHostPid?.(name),
    host,
  );

// Host 프로세스를 강제 종료하고 새 PID로 바뀔 때까지 대기 (재시작하지 않으면 undefined)
const killHost = async (app: ElectronApplication, host: string): Promise<void> => {
  const pid = must(await hostPid(app, host), `${host} Host PID 없음`);
  process.kill(pid, "SIGKILL");
  // 재시작 대기(500ms) 중에는 PID가 없으므로 새 PID가 생길 때까지
  await expect
    .poll(
      async () => {
        const next = await hostPid(app, host);
        return next !== undefined && next !== pid;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
};

const tree = (window: Page) => window.getByRole("tree", { name: "파일" });

// MQ: 터미널 프로세스(pty Host)가 죽으면 열린 탭의 셸도 끝남 — 입력을 받지 않는 탭 대신 끝남 표시와 다시 시작
test("터미널 프로세스가 죽으면 탭을 끝남으로 표시하고, 다시 시작하면 새 셸", async ({ app, window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  const panel = window.locator("[data-component=TerminalPanel]");
  await expect(panel.locator(".xterm-rows").first()).not.toHaveText("", { timeout: 10_000 });
  const tabs = window.getByRole("tablist", { name: "터미널" }).getByRole("tab");
  await expect(tabs).toHaveCount(1);

  await killHost(app, "pty");
  const bar = window.locator("[data-component=TerminalExitBar]");
  await expect(bar).toContainText("터미널 프로세스가 종료됨", { timeout: 15_000 });
  await expect(bar).toContainText("다시 시작하면 새 셸을 엽니다.");
  await expect(tabs.first().locator("[data-component=TerminalExited]")).toHaveCount(1);

  await bar.getByRole("button", { name: "다시 시작" }).click();
  await expect(bar).toHaveCount(0, { timeout: 10_000 });
  await expect(tabs).toHaveCount(1);
  await expect(tabs.first().locator("[data-component=TerminalExited]")).toHaveCount(0);
  await expect(window.locator("[data-component=TerminalPanel] .xterm-rows").first()).not.toHaveText("", {
    timeout: 10_000,
  });
});

// MP (목업 05 "안내 / 프로세스 종료"): 응답 중 Claude 프로세스가 죽으면 "중단됨"(사용자 중단) 대신 이유와 이어 가는 법
test("응답 중 Claude 프로세스가 죽으면 '중단됨' 대신 종료 안내, 다음 메시지로 같은 대화가 이어짐", async ({
  app,
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("멈추지 않는 명령 실행해줘");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  await expect(chat.locator("[data-component=ToolCard]").filter({ hasText: "npm run watch" })).toBeVisible({
    timeout: 10_000,
  });

  await killHost(app, "agent");
  const notice = chat.locator("[data-component=HostCrashNotice]");
  await expect(notice).toContainText("Claude 프로세스가 종료되어 이 응답이 멈췄습니다", { timeout: 10_000 });
  await expect(notice).toContainText("다음 메시지를 보내면 같은 대화로 이어집니다.");
  await expect(chat.locator("[data-component=InterruptDivider]")).toHaveCount(0);

  // 다시 뜬 Host로 이어서 보냄 — 앞 턴과 안내는 그대로 남고 새 턴이 붙음
  await expect(input).toBeEnabled({ timeout: 15_000 });
  await input.fill("안녕");
  await input.press("Enter");
  await expect(chat.locator("[data-component=AssistantTurn]")).toHaveCount(2, { timeout: 15_000 });
  await expect(notice).toBeVisible();
});

test("Claude 프로세스가 죽으면 시작하지 않은 메시지를 입력창으로 되돌리고 쓰던 글도 남긴다", async ({
  app,
  window,
}) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("멈추지 않는 명령 실행해줘");
  await input.press("Enter");
  await expect(window.locator("[data-component=ToolCard]").filter({ hasText: "npm run watch" })).toBeVisible({
    timeout: 10_000,
  });
  await input.fill("다음 할 일");
  await input.press("Enter");
  const queued = window.locator("[data-component=QueuedMessage]");
  await expect(queued).toContainText("다음 할 일");
  await input.fill("쓰던 글");

  await killHost(app, "agent");
  await expect(input).toHaveValue("다음 할 일\n\n쓰던 글", { timeout: 10_000 });
  await expect(queued).toHaveCount(0);
});

test("Host 표준 출력이 앱 로그 파일에 남는다 (2순위 관찰성)", async ({ window, userData }) => {
  await openProject(window);
  await expect.poll(() => readLog(userData), { timeout: 10_000 }).toContain("[workspace-host] 시작");
  expect(await readLog(userData)).toContain("[agent-host] 시작");
});

test("한 영역이 렌더 중 오류를 내도 나머지는 그대로, 오류는 로그에, 다시 시도로 복구", async ({ window, userData }) => {
  await openProject(window);
  await window.evaluate(() => globalThis.dispatchEvent(new CustomEvent("ade:crash", { detail: "사이드 패널" })));

  const error = window.locator("[data-component=PanelError]");
  await expect(error).toContainText("사이드 패널 영역을 표시하지 못했습니다.");
  await expect(error).toContainText("E2E 강제 오류: 사이드 패널");
  // 진행 불가 = 오류·차단 아이콘 (DS 9.4 — circle-x는 도구 실행 결과 실패)
  await expect(error.locator("[data-icon]").first()).toHaveAttribute("data-icon", "blocked");
  // 다른 영역(대화 입력)은 계속 동작
  await expect(window.locator("[data-component=AppShell]")).toBeVisible();
  await expect(window.getByRole("textbox").first()).toBeVisible();
  await expect.poll(() => readLog(userData), { timeout: 5_000 }).toContain("ErrorBoundary:사이드 패널");

  await error.getByRole("button", { name: "다시 시도" }).click();
  await expect(error).toHaveCount(0);
  await expect(tree(window)).toBeVisible();
});

test("Renderer 프로세스가 죽으면 창을 다시 불러온다", async ({ app, window, userData }) => {
  await openProject(window);
  // 프로젝트를 여느라 바쁜 Renderer가 Playwright의 핸들 해제(waitFor 정리)에 아직 답하지 않았으면
  // 크래시가 그 요청을 "Target crashed"로 실패시켜 테스트 오류가 됨 → 왕복 한 번으로 앞선 요청을 비움 (같은 세션은 순서대로 처리)
  await window.evaluate(() => document.readyState);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.forcefullyCrashRenderer());
  // 강제 종료는 reason "killed" (clean-exit가 아니면 모두 복구 대상)
  await expect.poll(() => readLog(userData), { timeout: 10_000 }).toMatch(/Renderer 종료: (crashed|killed)/);
  // 다시 불러온 문서가 그려짐 (빈 창으로 남지 않음)
  await expect
    .poll(
      () =>
        app.evaluate(async ({ BrowserWindow }) => {
          const contents = BrowserWindow.getAllWindows()[0]?.webContents;
          return contents && !contents.isCrashed()
            ? ((await contents.executeJavaScript("document.getElementById('root')?.childElementCount ?? 0")) as number)
            : 0;
        }),
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);
});

test("Workspace Host가 죽었다 다시 뜨면 프로젝트를 다시 열어 파일 트리가 계속 갱신된다", async ({
  app,
  window,
  projectDir,
}) => {
  await openProject(window);
  await expect(tree(window).getByRole("treeitem").first()).toBeVisible();
  await killHost(app, "workspace");

  // 새 Host가 루트를 모르면 파일 변경이 트리에 반영되지 않음
  await writeFile(join(projectDir, "after-restart.ts"), "export {};\n");
  await expect(tree(window).getByRole("treeitem", { name: /after-restart\.ts/ })).toBeVisible({ timeout: 15_000 });
});

// 10초 안에 네 번 죽여 재시작을 멈추게 함
const crashUntilStopped = async (app: ElectronApplication, host: string): Promise<void> => {
  await killHost(app, host);
  await killHost(app, host);
  await killHost(app, host);
  process.kill(must(await hostPid(app, host), "PID 없음"), "SIGKILL");
  await expect.poll(() => hostPid(app, host), { timeout: 5_000 }).toBeUndefined();
};

test("Workspace Host가 계속 죽으면 빈 창 대신 안내, 다시 시작하면 프로젝트를 다시 연다", async ({
  app,
  window,
  projectDir,
}) => {
  await openProject(window);
  await crashUntilStopped(app, "workspace");

  const notice = window.locator("[data-component=WorkspaceStopped]");
  await expect(notice).toContainText("파일·Git 프로세스가 계속 종료되어 멈췄습니다.", { timeout: 5_000 });
  await expect(window.getByText("파일·Git 프로세스가 계속 종료되어 멈췄습니다", { exact: true })).toBeVisible();

  await notice.getByRole("button", { name: "다시 시작" }).click();
  await expect(notice).toHaveCount(0, { timeout: 10_000 });
  await writeFile(join(projectDir, "after-manual-restart.ts"), "export {};\n");
  await expect(tree(window).getByRole("treeitem", { name: /after-manual-restart\.ts/ })).toBeVisible({
    timeout: 15_000,
  });
});

// Host가 다시 뜨는 동안의 상태 바 항목: 내부 이름·오류 코드("pty: 재연결 중") 대신 "터미널 · 다시 연결하는 중…"
test("터미널 Host는 처음 터미널을 열 때 뜸 (작업 공간마다 셸 Host를 미리 띄우지 않음, 설계 8.2)", async ({
  app,
  window,
}) => {
  await openProject(window);
  await expect.poll(() => hostPid(app, "agent"), { timeout: 10_000 }).toEqual(expect.any(Number));
  expect(await hostPid(app, "pty")).toBeUndefined();
  // 아직 띄우지 않은 터미널 Host는 상태 바 경고가 아님
  await expect(window.locator("[data-status-item=pty]")).toHaveCount(0);
  await window.getByRole("button", { name: "하단 패널" }).click();
  await expect.poll(() => hostPid(app, "pty"), { timeout: 10_000 }).toEqual(expect.any(Number));
});

test("Host 재연결 중 상태 바는 사용자 말로 (내부 이름·오류 코드를 보이지 않음)", async ({ app, window }) => {
  await openProject(window);
  // 터미널 Host는 처음 열 때 뜸
  await window.getByRole("button", { name: "하단 패널" }).click();
  await expect.poll(() => hostPid(app, "pty"), { timeout: 10_000 }).toEqual(expect.any(Number));
  // 짧은 재연결 동안 그려진 글을 놓치지 않게 상태 바 변화를 기록
  await window.evaluate(() => {
    const seen: string[] = [];
    (globalThis as { __statusSeen?: string[] }).__statusSeen = seen;
    new MutationObserver(() => {
      document.querySelectorAll("[data-status-item=pty]").forEach((item) => seen.push(item.textContent ?? ""));
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await killHost(app, "pty");
  await expect
    .poll(() => window.evaluate(() => (globalThis as { __statusSeen?: string[] }).__statusSeen ?? []), {
      timeout: 10_000,
    })
    .toContainEqual(expect.stringMatching(/^터미널 · /));
  const seen = await window.evaluate(() => (globalThis as { __statusSeen?: string[] }).__statusSeen ?? []);
  expect(seen.filter((text) => /^(agent|workspace|pty):/.test(text))).toEqual([]);
});

test("터미널 Host가 계속 죽으면 상태 바에서 다시 시작한다", async ({ app, window }) => {
  await openProject(window);
  await window.getByRole("button", { name: "하단 패널" }).click();
  await expect.poll(() => hostPid(app, "pty"), { timeout: 10_000 }).toEqual(expect.any(Number));
  await crashUntilStopped(app, "pty");

  const stopped = window.locator("[data-status-item=stopped-pty]");
  await expect(stopped).toContainText("터미널 멈춤 · 다시 시작", { timeout: 5_000 });
  await stopped.getByRole("button").click();
  await expect(stopped).toHaveCount(0, { timeout: 10_000 });
  await expect.poll(() => hostPid(app, "pty"), { timeout: 10_000 }).toEqual(expect.any(Number));
});

// Agent Host가 죽어도 화면의 앞 턴과 Claude의 기억이 어긋나지 않게: 다음 메시지는 같은 대화를 이어서 시작
test("Agent Host가 죽었다 다시 뜨면 다음 메시지는 같은 대화를 이어서 시작한다", async ({ app, window }) => {
  await openProject(window);
  const input = window.getByRole("textbox", { name: "메시지 입력" });
  await expect(input).toBeEnabled({ timeout: 10_000 });
  await input.fill("세션 확인");
  await input.press("Enter");
  const chat = window.locator("[data-component=ChatPanel]");
  const first = chat.getByText(/받은 메시지: 세션 \S+/).first();
  await expect(first).toBeVisible({ timeout: 10_000 });
  const before = must((await first.textContent())?.match(/세션 (\S+)/)?.[1], "세션 id 없음");

  await killHost(app, "agent");
  await expect(input).toBeEnabled({ timeout: 15_000 });
  await input.fill("세션 확인 다시");
  await input.press("Enter");
  await expect(chat.getByText(`받은 메시지: 세션 ${before}`)).toHaveCount(2, { timeout: 15_000 });
});

// 이 프로세스의 직접 자식 PID (없으면 빈 목록)
const childPids = (pid: number): readonly number[] => {
  try {
    return execFileSync("pgrep", ["-P", String(pid)], { encoding: "utf8" })
      .split("\n")
      .map(Number)
      .filter((child) => child > 0);
  } catch {
    return [];
  }
};
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("창을 다시 불러오면 이전 화면의 셸을 정리 (새 화면이 모르는 셸이 남지 않음)", async ({ userData }, testInfo) => {
  const app = await launchApp(userData, testInfo.outputPath("main.log"), { ADE_ORPHAN_GRACE_MS: "2000" });
  try {
    const window = await app.firstWindow();
    await openProject(window);
    await window.getByRole("button", { name: "하단 패널" }).click();
    await expect(window.locator("[data-component=TerminalPanel] .xterm-rows").first()).not.toHaveText("", {
      timeout: 10_000,
    });
    const ptyPid = must(await hostPid(app, "pty"), "pty Host PID 없음");
    const shells = childPids(ptyPid);
    expect(shells.length).toBeGreaterThan(0);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.reload());
    await expect.poll(() => shells.filter(alive), { timeout: 15_000 }).toEqual([]);
  } finally {
    await closeApp(app, testInfo);
  }
});
