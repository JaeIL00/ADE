import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, type Page, type TestInfo, _electron, test as base } from "@playwright/test";

type AppFixtures = {
  // 테스트 전용 앱 데이터 폴더
  userData: string;
  // fixture 프로젝트 복사본 (테스트가 자유롭게 수정)
  projectDir: string;
  app: ElectronApplication;
  window: Page;
};

const FIXTURE_PROJECT = join(import.meta.dirname, "projects", "basic");

// 테스트용 Claude 설정 폴더 (대화 JSONL 위치)
export const claudeConfigDir = (userData: string): string => join(userData, "claude");

/**
 * 지난 대화 JSONL을 테스트 Claude 설정 폴더에 기록 (SDK와 같은 폴더 이름 규칙)
 * @param lines - JSONL 한 줄씩 (sessionId·cwd는 자동으로 채움)
 */
export const writeSession = async (
  userData: string,
  projectDir: string,
  sessionId: string,
  lines: readonly Record<string, unknown>[],
): Promise<void> => {
  const dir = join(claudeConfigDir(userData), "projects", projectDir.replace(/[^a-zA-Z0-9]/g, "-"));
  await mkdir(dir, { recursive: true });
  const body = lines
    .map((line) => JSON.stringify({ sessionId, cwd: projectDir, isSidechain: false, ...line }))
    .join("\n");
  await writeFile(join(dir, `${sessionId}.jsonl`), `${body}\n`);
};

/**
 * build:e2e 산출물로 앱 실행 (재실행 시나리오에서 같은 userData로 다시 띄울 때도 사용)
 * @param logPath - Main 표준 출력 기록 파일
 * @param extraEnv - 추가 환경 변수 (예: ADE_E2E_BIN_DIR 가짜 CLI 폴더)
 */
export const launchApp = async (
  userData: string,
  logPath?: string,
  extraEnv: Readonly<Record<string, string>> = {},
): Promise<ElectronApplication> => {
  const app = await _electron.launch({
    // -ApplePersistenceIgnoreState: 강제 종료 이력으로 인한 창 복원 모달 방지 (16.3 I13)
    args: [join(import.meta.dirname, "..", "..", "out", "main", "index.js"), "-ApplePersistenceIgnoreState", "YES"],
    // CLAUDE_CONFIG_DIR: 대화 목록(SDK listSessions)이 실제 ~/.claude 대신 테스트 폴더를 읽음
    env: {
      ...process.env,
      ADE_USER_DATA: userData,
      ADE_FAKE_AGENT: "1",
      CLAUDE_CONFIG_DIR: claudeConfigDir(userData),
      // 작업 공간(worktree) 폴더도 테스트 폴더 아래로
      ADE_E2E_HOME: userData,
      ...extraEnv,
    },
  });
  // Main 표준 출력을 파일로 (실패 진단, ADE_TRACE=1이면 기동 단계 시간 포함)
  const log = logPath ? createWriteStream(logPath, { flags: "a" }) : null;
  log && app.process().stdout?.pipe(log);
  log && app.process().stderr?.pipe(log);
  // Main 클립보드를 앱마다 메모리로: 병렬 테스트끼리 시스템 클립보드를 덮어 서로 실패하던 문제
  // + e2e 중에도 다른 작업을 하는 사용자의 클립보드를 건드리지 않음 (테스트는 그대로 clipboard.readText로 확인)
  await app.evaluate(({ clipboard }) => {
    const buffer = { text: "" };
    Object.assign(clipboard, {
      writeText: (text: string) => void (buffer.text = text),
      readText: () => buffer.text,
    });
  });
  return app;
};

// 앱 종료 대기 상한: 넘기면 강제 종료하고 결과에 주석을 남김 (부하가 심할 때 Electron 종료가 30초 넘게 걸려
// 테스트 본문은 통과했는데 teardown만 시간 초과로 실패하던 문제. 종료 정리 자체는 orphans.e2e가 직접 검증)
const CLOSE_TIMEOUT_MS = 10_000;

/**
 * 앱 종료 (제한 시간 안에 안 끝나면 SIGKILL)
 * @returns 제한 시간 안에 정상 종료했는지
 */
export const closeApp = async (app: ElectronApplication, testInfo?: TestInfo): Promise<boolean> => {
  const timer = { id: undefined as ReturnType<typeof setTimeout> | undefined };
  const closed = await Promise.race([
    app.close().then(() => true),
    new Promise<false>((resolve) => {
      timer.id = setTimeout(() => resolve(false), CLOSE_TIMEOUT_MS);
    }),
  ]);
  clearTimeout(timer.id);
  closed || app.process().kill("SIGKILL");
  closed || console.warn(`[slow-quit] ${testInfo?.title ?? "앱"}: 종료가 ${CLOSE_TIMEOUT_MS}ms를 넘겨 강제 종료함`);
  closed ||
    testInfo?.annotations.push({
      type: "slow-quit",
      description: `앱 종료가 ${CLOSE_TIMEOUT_MS}ms를 넘겨 강제 종료함`,
    });
  return closed;
};

export const test = base.extend<AppFixtures>({
  // fixture 프로젝트를 최근 목록에 넣은 설정으로 시작 (폴더 대화상자 없이 열기)
  userData: async ({ projectDir }, use) => {
    const dir = await mkdtemp(join(tmpdir(), "ade-e2e-data-"));
    const config = { recentProjects: [{ root: projectDir, openedAt: Date.now() }] };
    await writeFile(join(dir, "config.json"), JSON.stringify(config));
    await use(dir);
    await rm(dir, { recursive: true, force: true });
  },
  projectDir: async ({}, use) => {
    // 실제 경로로 기록 (/var ↔ /private/var)
    const dir = join(await realpath(await mkdtemp(join(tmpdir(), "ade-e2e-project-"))), "basic");
    await cp(FIXTURE_PROJECT, dir, { recursive: true });
    await use(dir);
    await rm(dir, { recursive: true, force: true });
  },
  app: async ({ userData }, use, testInfo) => {
    const app = await launchApp(userData, testInfo.outputPath("main.log"));
    // 경로 복사 같은 테스트가 사용자의 실제 클립보드를 덮어쓰지 않게 텍스트를 보관했다 되돌림
    const clipboard = await app.evaluate((electron) => electron.clipboard.readText()).catch(() => null);
    await use(app);
    clipboard !== null &&
      (await app.evaluate((electron, text) => electron.clipboard.writeText(text), clipboard).catch(() => undefined));
    await closeApp(app, testInfo);
  },
  window: async ({ app }, use) => {
    const window = await app.firstWindow();
    await window.waitForLoadState("domcontentloaded");
    await use(window);
  },
});

export { expect } from "@playwright/test";

/**
 * 창을 주 디스플레이 작업 영역 전체로 (화면 캡처용). macOS 전체 화면 모드는 Space 전환 애니메이션이 있어 쓰지 않음
 */
export const fillScreen = async (app: ElectronApplication): Promise<void> => {
  await app.evaluate(({ BrowserWindow, screen }) =>
    BrowserWindow.getAllWindows()[0]?.setBounds(screen.getPrimaryDisplay().workArea),
  );
};

// 시작 화면의 최근 프로젝트에서 fixture 프로젝트 열기 (신뢰 확인 대상 없음 → 바로 열림)
export const openProject = async (window: Page): Promise<void> => {
  await window.locator("[data-component=RecentProjectRow] button").first().click();
  await window.locator("[data-component=AppShell]").waitFor({ timeout: 15_000 });
};

// 패널 너비(px)
export const paneWidth = async (window: Page, id: string): Promise<number> =>
  Math.round((await window.locator(`[data-panel][id="${id}"]`).boundingBox())?.width ?? -1);

// 앱 메뉴 명령 실행 (Playwright 합성 키 입력은 메뉴 단축키를 거치지 않음)
export const runMenuCommand = (app: ElectronApplication, id: string): Promise<void> =>
  app.evaluate(({ Menu }, itemId) => {
    Menu.getApplicationMenu()?.getMenuItemById(itemId)?.click();
  }, id);
