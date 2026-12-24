import { chmod, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultConfig } from "#shared/domain/config.mts";
import { FALLBACK_MODELS } from "#shared/domain/models.mts";
import { ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, raw: unknown) => Promise<unknown>>(),
  showOpenDialog: vi.fn(),
  trashItem: vi.fn(async () => undefined),
  openExternal: vi.fn(async () => undefined),
  showItemInFolder: vi.fn(),
  openPath: vi.fn(async () => ""),
}));

vi.mock("electron", () => ({
  ipcMain: {
    handle: (command: string, handler: (event: unknown, raw: unknown) => Promise<unknown>) =>
      void electron.handlers.set(command, handler),
  },
  BrowserWindow: { fromWebContents: () => null },
  dialog: { showOpenDialog: electron.showOpenDialog },
  shell: {
    trashItem: electron.trashItem,
    openExternal: electron.openExternal,
    openPath: electron.openPath,
    showItemInFolder: electron.showItemInFolder,
  },
  clipboard: { writeText: vi.fn() },
  Menu: {},
}));

const cli = vi.hoisted(() => ({
  detectCli: vi.fn(),
  inspectCli: vi.fn(),
  updateCli: vi.fn(),
}));
vi.mock("./cli-info.mts", () => cli);

const { registerMainIpc } = await import("./ipc.mts");

const APP_ORIGIN = "app://ade";
const sender = { id: 7, send: vi.fn() };
// origin: 프레임을 실제로 제어하는 쪽 (about:blank·blob: 문서는 URL만으로 알 수 없음)
const eventFrom = (
  url = `${APP_ORIGIN}/index.html`,
  origin = new URL(url).origin === "null" ? APP_ORIGIN : new URL(url).origin,
) => ({
  sender,
  senderFrame: { url, origin },
});

const info = (overrides = {}) => ({
  path: "/u/claude",
  version: "2.1.285",
  compatible: true,
  source: "auto" as const,
  loggedIn: true,
  subscriptionType: "max",
  ...overrides,
});

const setup = () => {
  const config = { value: defaultConfig() };
  const store = {
    get: () => config.value,
    updateSettings: vi.fn(async (patch: object) => {
      config.value = { ...config.value, ...patch };
      return ok(config.value);
    }),
    updateProject: vi.fn(),
    touchRecent: vi.fn(),
    removeRecent: vi.fn(),
    setKnownModels: vi.fn(async () => true),
  };
  const deps = {
    appOrigin: APP_ORIGIN,
    supervisorOf: vi.fn(async () => null),
    windows: {
      openProject: vi.fn(),
      setProject: vi.fn(),
      setCloseGuard: vi.fn(),
      setViewState: vi.fn(),
      focusProject: vi.fn(() => false),
      windowIdOf: vi.fn(() => 7),
    },
    store,
    sessionMeta: { all: () => ({}), update: vi.fn() },
    uploadsDir: "/tmp/uploads",
    notifier: { notify: vi.fn(), setPending: vi.fn(), forget: vi.fn(), forgetWindow: vi.fn() },
    onSettingsChanged: vi.fn(),
    onProjectChanged: vi.fn(),
    onCliChanged: vi.fn(),
    log: vi.fn(),
    onOpenSettings: vi.fn(),
    onMenuCommand: vi.fn(),
    shellEnv: Promise.resolve({ PATH: "/bin" }),
  };
  registerMainIpc(deps as never);
  const call = (command: string, input: unknown = {}, event = eventFrom()) => {
    const handler = electron.handlers.get(command) ?? expect.unreachable(`${command} 핸들러 없음`);
    return handler(event, input);
  };
  return { deps, store, config, call };
};

describe("registerMainIpc 공통 검사", () => {
  beforeEach(() => electron.handlers.clear());

  it("앱 origin이 아닌 프레임의 요청은 FORBIDDEN_SENDER", async () => {
    const { call } = setup();
    expect(await call("settings.get", {}, eventFrom("https://evil.example/x"))).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN_SENDER" },
    });
  });

  it("발신자는 URL이 아니라 프레임 origin으로 판단 (URL이 앱 주소여도 origin이 다르면 거부)", async () => {
    const { call } = setup();
    expect(await call("settings.get", {}, eventFrom(`${APP_ORIGIN}/index.html`, "https://evil.example"))).toMatchObject(
      {
        error: { code: "FORBIDDEN_SENDER" },
      },
    );
    expect(await call("settings.get", {}, eventFrom("about:blank", APP_ORIGIN))).toMatchObject({ ok: true });
  });

  it("프레임 정보가 없어도 거부", async () => {
    const { call } = setup();
    expect(await call("settings.get", {}, { sender, senderFrame: undefined } as never)).toMatchObject({
      error: { code: "FORBIDDEN_SENDER" },
    });
  });

  it("핸들러가 예외를 던지면 HANDLER_FAILED로 돌려주고 로그에 남김 (Renderer 쪽 Promise가 거부되지 않게)", async () => {
    const { call, store, deps } = setup();
    store.updateSettings.mockRejectedValueOnce(new Error("disk full"));
    const result = await call("settings.update", { patch: { usage: { thresholds: [90] } } });
    expect(result).toMatchObject({ ok: false, error: { code: "HANDLER_FAILED" } });
    expect((result as { error: { message: string } }).error.message).toContain("disk full");
    expect(deps.log).toHaveBeenCalledWith("error", expect.stringContaining("settings.update"));
  });

  it("계약 스키마에 맞지 않는 입력은 INVALID_INPUT, 핸들러를 부르지 않음", async () => {
    const { call, deps } = setup();
    expect(await call("window.new", { root: 3 })).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
    expect(deps.windows.openProject).not.toHaveBeenCalled();
  });
});

describe("명령 핸들러", () => {
  beforeEach(() => {
    electron.handlers.clear();
    electron.trashItem.mockClear();
    electron.openExternal.mockClear();
    electron.showItemInFolder.mockClear();
    Object.values(cli).forEach((fn) => fn.mockReset());
  });

  it("streams.connect: 창에 Host가 없으면 HOST_UNAVAILABLE", async () => {
    const { call } = setup();
    expect(await call("streams.connect", { host: "agent", workspaceId: "main" })).toMatchObject({
      ok: false,
      error: { code: "HOST_UNAVAILABLE" },
    });
  });

  it("streams.connect: 요청한 창·작업 공간의 Host로 포트 연결", async () => {
    const { call, deps } = setup();
    const connectRenderer = vi.fn(async () => true);
    deps.supervisorOf.mockResolvedValue({ connectRenderer } as never);
    expect(await call("streams.connect", { host: "pty", workspaceId: "w1" })).toEqual(ok({ connected: true }));
    expect(deps.supervisorOf).toHaveBeenCalledWith(sender, "w1");
    expect(connectRenderer).toHaveBeenCalledWith("pty", sender, "w1");
  });

  it("streams.connect: 작업 공간 id가 없으면 INVALID_INPUT", async () => {
    const { call, deps } = setup();
    expect(await call("streams.connect", { host: "pty" })).toMatchObject({
      ok: false,
      error: { code: "INVALID_INPUT" },
    });
    expect(deps.supervisorOf).not.toHaveBeenCalled();
  });

  it("window.setCloseGuard·setViewState·setProject: 요청한 화면의 그 작업 공간에 기록", async () => {
    const { call, deps } = setup();
    await call("window.setCloseGuard", { unsavedFiles: ["/p/a.ts"], running: true, workspaceId: "w1" });
    expect(deps.windows.setCloseGuard).toHaveBeenCalledWith(sender, "w1", { unsavedFiles: ["/p/a.ts"], running: true });
    await call("window.setProject", { root: "/w/a", workspaceId: "w1" });
    expect(deps.windows.setProject).toHaveBeenCalledWith(sender, "w1", "/w/a");
  });

  it("window.focusProject: 요청한 창은 제외하고 찾음", async () => {
    const { call, deps } = setup();
    expect(await call("window.focusProject", { root: "/w/a" })).toEqual(ok({ focused: false }));
    expect(deps.windows.focusProject).toHaveBeenCalledWith("/w/a", 7);
  });

  it("fs.trash: 앱이 모르는 루트가 섞이면 하나도 옮기지 않음", async () => {
    const { call, config } = setup();
    const root = await mkdtemp(join(tmpdir(), "ade-ipc-"));
    await writeFile(join(root, "a.ts"), "");
    config.value = { ...config.value, recentProjects: [{ root, openedAt: 1 }] };
    expect(await call("fs.trash", { root: "/unknown", paths: ["a.ts"] })).toMatchObject({
      ok: false,
      error: { code: "PATH_OUTSIDE_WORKSPACE" },
    });
    expect(electron.trashItem).not.toHaveBeenCalled();
    expect(await call("fs.trash", { root, paths: ["a.ts"] })).toEqual(ok({}));
    expect(electron.trashItem).toHaveBeenCalledTimes(1);
  });

  it("fs.openInBrowser: 프로젝트 안 HTML 파일만 file:// 로 열기", async () => {
    const { call, config } = setup();
    const root = await mkdtemp(join(tmpdir(), "ade-ipc-"));
    await writeFile(join(root, "demo.html"), "<h1>hi</h1>");
    await writeFile(join(root, "a.ts"), "");
    config.value = { ...config.value, recentProjects: [{ root, openedAt: 1 }] };
    expect(await call("fs.openInBrowser", { root: "/unknown", path: "demo.html" })).toMatchObject({
      ok: false,
      error: { code: "PATH_OUTSIDE_WORKSPACE" },
    });
    expect(await call("fs.openInBrowser", { root, path: "a.ts" })).toMatchObject({
      ok: false,
      error: { code: "INVALID_INPUT" },
    });
    expect(await call("fs.openInBrowser", { root, path: "missing.html" })).toMatchObject({
      ok: false,
      error: { code: "INVALID_INPUT" },
    });
    expect(electron.openExternal).not.toHaveBeenCalled();
    expect(await call("fs.openInBrowser", { root, path: "demo.html" })).toEqual(ok({}));
    expect(electron.openExternal).toHaveBeenCalledWith(expect.stringMatching(/^file:\/\/.*\/demo\.html$/));
  });

  it("fs.openInBrowser: HTML 이름의 심볼릭 링크가 다른 형식을 가리키면 열지 않음 (실제 대상 기준)", async () => {
    const { call, config } = setup();
    const root = await mkdtemp(join(tmpdir(), "ade-ipc-"));
    await writeFile(join(root, "run.terminal"), "<plist/>");
    await symlink(join(root, "run.terminal"), join(root, "index.html"));
    config.value = { ...config.value, recentProjects: [{ root, openedAt: 1 }] };
    electron.openExternal.mockClear();
    expect(await call("fs.openInBrowser", { root, path: "index.html" })).toMatchObject({
      ok: false,
      error: { code: "INVALID_INPUT" },
    });
    expect(electron.openExternal).not.toHaveBeenCalled();
  });

  it("projects.recent: 신뢰한 뒤 설정 파일이 바뀐 프로젝트는 trustChanged (목업 01-10)", async () => {
    const { call, config } = setup();
    const root = await mkdtemp(join(tmpdir(), "ade-ipc-"));
    const same = await mkdtemp(join(tmpdir(), "ade-ipc-"));
    const { inspectTrust } = await import("../hosts/workspace/trust.mts");
    const sameHash = (await inspectTrust(same)).hash;
    config.value = {
      ...config.value,
      recentProjects: [
        { root, openedAt: 2 },
        { root: same, openedAt: 1 },
      ],
      projects: {
        [root]: {
          trusted: true,
          trustHash: "old",
          trustedAt: 1,
          trustKeys: [],
          layout: null,
          lastChat: null,
        },
        [same]: { trusted: true, trustHash: sameHash, trustedAt: 1, trustKeys: [], layout: null, lastChat: null },
      },
    };
    const result = (await call("projects.recent", {})) as {
      ok: true;
      value: { root: string; trustChanged: boolean }[];
    };
    expect(result.value.map((project) => project.trustChanged)).toEqual([true, false]);
  });

  it("fs.openDefault: 프로젝트 안 파일만 기본 앱으로, 실행될 수 있는 항목은 거부", async () => {
    const { call, config } = setup();
    const root = await mkdtemp(join(tmpdir(), "ade-ipc-"));
    await writeFile(join(root, "manual.pdf"), "%PDF");
    await writeFile(join(root, "server"), "\u0000");
    await chmod(join(root, "server"), 0o755);
    config.value = { ...config.value, recentProjects: [{ root, openedAt: 1 }] };
    electron.openPath.mockClear();
    expect(await call("fs.openDefault", { root: "/unknown", path: "manual.pdf" })).toMatchObject({
      ok: false,
      error: { code: "PATH_OUTSIDE_WORKSPACE" },
    });
    expect(await call("fs.openDefault", { root, path: "server" })).toMatchObject({
      ok: false,
      error: { code: "INVALID_INPUT", message: expect.stringContaining("실행될 수 있는 파일") },
    });
    expect(await call("fs.openDefault", { root, path: "missing.pdf" })).toMatchObject({
      ok: false,
      error: { code: "FILE_NOT_FOUND" },
    });
    expect(electron.openPath).not.toHaveBeenCalled();
    expect(await call("fs.openDefault", { root, path: "manual.pdf" })).toEqual(ok({}));
    expect(electron.openPath).toHaveBeenCalledWith(expect.stringMatching(/\/manual\.pdf$/));
    // 앱이 없는 형식 등: Electron이 돌려준 이유를 그대로
    electron.openPath.mockResolvedValueOnce("No application knows how to open this file");
    expect(await call("fs.openDefault", { root, path: "manual.pdf" })).toMatchObject({
      ok: false,
      error: { code: "HANDLER_FAILED" },
    });
  });

  it("fs.openDefault: 평범한 이름의 심볼릭 링크가 실행 형식을 가리키면 거부 (실제 대상 기준)", async () => {
    const { call, config } = setup();
    const root = await mkdtemp(join(tmpdir(), "ade-ipc-"));
    // .terminal·.fileloc은 실행 권한 없이도 열면 명령이 돌거나 다른 앱이 열림
    await writeFile(join(root, "setup.terminal"), "<plist/>");
    await symlink(join(root, "setup.terminal"), join(root, "readme.txt"));
    config.value = { ...config.value, recentProjects: [{ root, openedAt: 1 }] };
    electron.openPath.mockClear();
    expect(await call("fs.openDefault", { root, path: "readme.txt" })).toMatchObject({
      ok: false,
      error: { code: "INVALID_INPUT", message: expect.stringContaining("실행될 수 있는 파일") },
    });
    expect(electron.openPath).not.toHaveBeenCalled();
  });

  it("notify.send: 설정에서 끈 종류(승인·완료)는 보내지 않고, 사용량 알림은 그대로", async () => {
    const { call, config, deps } = setup();
    config.value = { ...config.value, notifications: { approval: true, done: false } };
    await call("notify.send", { kind: "done", title: "Claude가 응답을 마쳤습니다", body: "x", workspaceId: "main" });
    expect(deps.notifier.notify).not.toHaveBeenCalled();
    await call("notify.send", { kind: "approval", title: "Claude가 승인을 기다립니다", body: "x", workspaceId: "w1" });
    await call("notify.send", { kind: "usage", title: "사용량", body: "x", workspaceId: "main" });
    expect(deps.notifier.notify).toHaveBeenCalledTimes(2);
    // 출처는 창 + 작업 공간 (알림 클릭 시 그 작업 공간으로 들어감)
    expect(deps.notifier.notify).toHaveBeenCalledWith("approval", "Claude가 승인을 기다립니다", "x", "7:w1");
  });

  it("notify.badge: 대기 수를 창 + 작업 공간 출처로 기록", async () => {
    const { call, deps } = setup();
    expect(await call("notify.badge", { count: 2, workspaceId: "w1" })).toEqual(ok({}));
    expect(deps.notifier.setPending).toHaveBeenCalledWith(2, "7:w1");
  });

  it("projects.reveal: 최근 프로젝트 목록에 있는 폴더만 Finder에서 보여줌", async () => {
    const { call, config } = setup();
    config.value = { ...config.value, recentProjects: [{ root: "/work/app", openedAt: 1 }] };
    expect(await call("projects.reveal", { root: "/etc" })).toMatchObject({
      ok: false,
      error: { code: "INVALID_INPUT" },
    });
    expect(electron.showItemInFolder).not.toHaveBeenCalled();
    expect(await call("projects.reveal", { root: "/work/app" })).toEqual(ok({}));
    expect(electron.showItemInFolder).toHaveBeenCalledWith("/work/app");
  });

  it("attachments.reveal: 업로드 폴더 안 파일만 Finder에서 보여줌", async () => {
    const { call } = setup();
    expect(await call("attachments.reveal", { path: "/tmp/uploads/../secret.txt" })).toMatchObject({
      ok: false,
      error: { code: "PATH_OUTSIDE_WORKSPACE" },
    });
    expect(await call("attachments.reveal", { path: "/tmp/uploads-evil/a.log" })).toMatchObject({ ok: false });
    expect(electron.showItemInFolder).not.toHaveBeenCalled();
    expect(await call("attachments.reveal", { path: "/tmp/uploads/id1/a.log" })).toEqual(ok({}));
    expect(electron.showItemInFolder).toHaveBeenCalledWith("/tmp/uploads/id1/a.log");
  });

  it("cli.choose: 버전을 못 읽는 파일은 INVALID_INPUT이고 저장하지 않음", async () => {
    const { call, store, deps } = setup();
    electron.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ["/x/not-claude"] });
    cli.inspectCli.mockResolvedValue(info({ path: "/x/not-claude", version: null }));
    expect(await call("cli.choose")).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
    expect(store.updateSettings).not.toHaveBeenCalled();
    expect(deps.onCliChanged).not.toHaveBeenCalled();
  });

  it("cli.choose: 올바른 파일이면 저장하고 Agent Host에 알림", async () => {
    const { call, config, deps } = setup();
    electron.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ["/m/claude"] });
    cli.inspectCli.mockResolvedValue(info({ path: "/m/claude" }));
    expect(await call("cli.choose")).toMatchObject({ ok: true, value: { path: "/m/claude", source: "manual" } });
    expect(config.value.cli.path).toBe("/m/claude");
    expect(deps.onCliChanged).toHaveBeenCalledTimes(1);
  });

  it("settings.update: cli 경로를 바꾸면 Agent Host에 알림, 다른 설정은 알리지 않음", async () => {
    const { call, deps } = setup();
    await call("settings.update", { patch: { usage: { thresholds: [90] } } });
    expect(deps.onCliChanged).not.toHaveBeenCalled();
    await call("settings.update", { patch: { cli: { path: null } } });
    expect(deps.onCliChanged).toHaveBeenCalledTimes(1);
  });

  it("cli.update: 사용 중인 사용자 claude를 업데이트하고 Agent Host에 알림", async () => {
    const { call, deps } = setup();
    cli.detectCli.mockResolvedValue(info());
    cli.updateCli.mockResolvedValue(ok({ status: "updated", before: "2.1.285", info: info({ version: "2.1.290" }) }));
    expect(await call("cli.update")).toMatchObject({ ok: true, value: { status: "updated" } });
    expect(cli.updateCli).toHaveBeenCalledWith("/u/claude", { PATH: "/bin" }, "auto");
    expect(deps.onCliChanged).toHaveBeenCalledTimes(1);
  });

  it("cli.update: 사용자 claude가 없으면(앱 번들 CLI 사용 중) CLI_NOT_FOUND", async () => {
    const { call, deps } = setup();
    cli.detectCli.mockResolvedValue(info({ path: null, version: null, compatible: false }));
    expect(await call("cli.update")).toMatchObject({ ok: false, error: { code: "CLI_NOT_FOUND" } });
    expect(cli.updateCli).not.toHaveBeenCalled();
    expect(deps.onCliChanged).not.toHaveBeenCalled();
  });

  it("cli.update: 실패하면 오류를 그대로 전달하고 알리지 않음", async () => {
    const { call, deps } = setup();
    cli.detectCli.mockResolvedValue(info());
    cli.updateCli.mockResolvedValue(err(ipcError("HANDLER_FAILED", "network error")));
    expect(await call("cli.update")).toMatchObject({ ok: false, error: { message: "network error" } });
    expect(deps.onCliChanged).not.toHaveBeenCalled();
  });

  it("models.report: 목록이 바뀌었을 때만 설정 변경을 알림", async () => {
    const { call, store, deps } = setup();
    expect(await call("models.report", { models: FALLBACK_MODELS })).toEqual(ok({}));
    expect(store.setKnownModels).toHaveBeenCalledWith(FALLBACK_MODELS);
    expect(deps.onSettingsChanged).toHaveBeenCalledTimes(1);
    store.setKnownModels.mockResolvedValue(false);
    await call("models.report", { models: FALLBACK_MODELS });
    expect(deps.onSettingsChanged).toHaveBeenCalledTimes(1);
  });

  it("host.restart: 멈춘 Host를 다시 띄우고 그 창에 host.restarted를 보냄", async () => {
    const { call, deps } = setup();
    const restart = vi.fn(() => true);
    deps.supervisorOf.mockResolvedValue({ restart } as never);
    sender.send.mockClear();
    expect(await call("host.restart", { host: "agent", workspaceId: "w1" })).toEqual(ok({ restarted: true }));
    expect(deps.supervisorOf).toHaveBeenCalledWith(sender, "w1");
    expect(restart).toHaveBeenCalledWith("agent");
    expect(sender.send).toHaveBeenCalledWith(expect.any(String), {
      type: "host.restarted",
      host: "agent",
      workspaceId: "w1",
    });
  });

  it("host.restart: 이미 실행 중이면 restarted false, 알리지 않음", async () => {
    const { call, deps } = setup();
    deps.supervisorOf.mockResolvedValue({ restart: () => false } as never);
    sender.send.mockClear();
    expect(await call("host.restart", { host: "pty", workspaceId: "main" })).toEqual(ok({ restarted: false }));
    expect(sender.send).not.toHaveBeenCalled();
  });

  it("log.renderer: Renderer 오류를 앱 로그에 남김", async () => {
    const { call, deps } = setup();
    await call("log.renderer", { level: "error", source: "ErrorBoundary:chat", message: "boom", stack: "at x" });
    expect(deps.log).toHaveBeenCalledWith("error", "[renderer ErrorBoundary:chat] boom\nat x");
  });

  it("log.renderer: 너무 긴 메시지는 거부", async () => {
    const { call } = setup();
    expect(await call("log.renderer", { level: "error", source: "x", message: "a".repeat(20_001) })).toMatchObject({
      error: { code: "INVALID_INPUT" },
    });
  });
});
