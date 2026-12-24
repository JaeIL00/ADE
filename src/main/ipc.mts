import type { ShortcutId } from "#shared/shortcuts.mts";
import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { basename, join, resolve, sep } from "node:path";
import { branchFromHead, gitDirFromFile } from "#shared/domain/branch.mts";
import { pathToFileURL } from "node:url";
import {
  BrowserWindow,
  type IpcMainInvokeEvent,
  type WebContents,
  type OpenDialogOptions,
  type SaveDialogOptions,
  clipboard,
  dialog,
  ipcMain,
  session,
  shell,
  webContents,
} from "electron";
import type { z } from "zod";
import { MAIN_EVENT_CHANNEL, type MainCommands, mainCommands } from "#shared/ipc/main.contract.mts";
import { type CommandOutput, HOST_LABEL, type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import type { AppConfig, SettingsScope } from "#shared/domain/config.mts";
import { isHtmlPath } from "#shared/domain/html-preview.mts";
import { PREVIEW_PARTITION } from "#shared/domain/preview.mts";
import type { Supervisor } from "./hosts/supervisor.mts";
import type { CloseGuard } from "#shared/domain/close-guard.mts";
import type { ViewState } from "#shared/domain/view-state.mts";
import type { ConfigStore, SessionMetaStore } from "./store.mts";
import { prepareAttachments } from "./attachments.mts";
import { captureAllowed } from "./preview.mts";
import { type Notifier, notifySourceKey } from "./notify.mts";
import { detectCli, inspectCli, updateCli } from "./cli-info.mts";
import type { ShellEnv } from "./shell-env.mts";
import { popupContextMenu, resolveProjectPath } from "./file-actions.mts";
import { guardEntry } from "../hosts/workspace/path-guard.mts";
import { inspectTrust } from "../hosts/workspace/trust.mts";
import { isLaunchable } from "./open-default.mts";
import { claudeProjectsDir, findSessionFile } from "./session-files.mts";
import type { WorkspaceCommand } from "./workspace-ipc.mts";
import type { SettingsCommand } from "./settings-ipc.mts";
import type { RsshCommand } from "./rssh.mts";
import { createPonytailHandlers } from "./ponytail.mts";
import type { CdpPreviewCommand } from "./cdp/cdp-preview.mts";

// 검증을 마친 입력을 받는 핸들러 맵
export type MainHandlers = {
  readonly [C in keyof MainCommands]: (
    input: z.output<MainCommands[C]["input"]>,
    event: IpcMainInvokeEvent,
  ) => Promise<IpcResult<CommandOutput<MainCommands, C>>>;
};

// 앱 origin에서 온 요청인지 확인 (4.4): URL이 아니라 프레임을 제어하는 origin 기준 (about:blank·blob: 문서 대비)
const isTrustedSender = (event: IpcMainInvokeEvent, appOrigin: string): boolean =>
  event.senderFrame?.origin === appOrigin;

type MainIpcDeps = {
  readonly appOrigin: string;
  // 요청한 창의 Host 감독자 (창마다 따로, 창 표시 후 생성 13장). 설정 창·닫힌 창이면 null
  readonly supervisorOf: (contents: WebContents, workspaceId: string) => Promise<Supervisor | null>;
  // 여러 창: 새 창 열기·열린 프로젝트 기록·이미 열린 창으로 이동
  readonly windows: {
    readonly openProject: (root: string | null) => void;
    readonly setProject: (contents: WebContents, workspaceId: string, root: string | null) => void;
    readonly setCloseGuard: (contents: WebContents, workspaceId: string, guard: CloseGuard) => void;
    readonly setViewState: (contents: WebContents, workspaceId: string, state: ViewState) => void;
    readonly focusProject: (root: string, exceptWindow: number | null) => boolean;
    readonly windowIdOf: (contents: WebContents) => number | null;
  };
  readonly store: ConfigStore;
  readonly sessionMeta: SessionMetaStore;
  // 첨부 업로드 폴더 (M3-04)
  readonly uploadsDir: string;
  // 시스템 알림·Dock 배지 (M5-03)
  readonly notifier: Notifier;
  // 전역 설정이 바뀐 뒤 (네이티브 테마 반영·Renderer 알림)
  // zoomFromSettings: 설정 창이 외관(배율 포함)을 바꿈 — 이때만 메뉴 확대의 기준 배율을 바꿈
  readonly onSettingsChanged: (config: AppConfig, zoomFromSettings?: boolean) => void;
  // 프로젝트 설정이 바뀐 뒤 (신뢰 루트 재전송)
  readonly onProjectChanged: () => void;
  // claude 수동 경로 변경·업데이트 뒤 (Agent Host가 경로를 다시 찾고 모델 목록을 새로 받음)
  readonly onCliChanged: () => void;
  // 설정 창 열기 (이미 열려 있으면 앞으로)
  // scope: 범위, sender: 연 화면 (메인 창이면 저장소·작업 공간 범위의 대상)
  readonly onOpenSettings: (section?: string, scope?: SettingsScope, sender?: WebContents) => void;
  // 메뉴 명령 실행 (커맨드 팔레트): 요청한 창이 받음
  readonly onMenuCommand: (command: ShortcutId, sender: WebContents) => void;
  // 로그인 셸 환경 (CLI 탐지)
  readonly shellEnv: Promise<ShellEnv>;
  // 작업 공간 명령 (설계 PARALLEL-WORKTREE-UX)
  readonly workspaceHandlers: Pick<MainHandlers, WorkspaceCommand>;
  // 설정 범위 명령 (목업 12-E)
  readonly settingsHandlers: Pick<MainHandlers, SettingsCommand>;
  // 리버스 SSH 명령 (목업 19)
  readonly rsshHandlers: Pick<MainHandlers, RsshCommand>;
  // Electron 앱 프리뷰 (설계 UI-MODE-ELECTRON): 세션은 연 창에 묶임
  readonly cdpHandlers: Pick<MainHandlers, CdpPreviewCommand>;
  // 알림 제목에 붙일 작업 공간 ("my-app / token-refresh", 작업 공간이 하나면 null)
  readonly notifySourceOf?: (contents: WebContents, workspaceId: string) => string | null;
  // 앱 로그 (Renderer 오류)
  readonly log: (level: "warn" | "error", message: string) => void;
};

// 폴더가 있는지 (최근 목록 흐림 표시용)
const isDirectory = (path: string): Promise<boolean> =>
  stat(path).then(
    (info) => info.isDirectory(),
    () => false,
  );

// 최근 프로젝트의 지금 브랜치 (목업 01-02): .git/HEAD만 읽음 (git 실행 없이, 목록마다 빠르게)
// .git이 파일이면 worktree·submodule — 가리키는 git 폴더의 HEAD
const readGitBranch = async (root: string): Promise<{ readonly git: boolean; readonly branch: string | null }> => {
  const dotGit = join(root, ".git");
  const info = await stat(dotGit).catch(() => null);
  const pointer = info?.isFile() ? gitDirFromFile(await readFile(dotGit, "utf8").catch(() => "")) : null;
  const gitDir = info?.isDirectory() ? dotGit : pointer ? resolve(root, pointer) : null;
  const head = gitDir ? await readFile(join(gitDir, "HEAD"), "utf8").catch(() => null) : null;
  return { git: gitDir !== null, branch: head === null ? null : branchFromHead(head) };
};

// 파일 선택 대화상자 (요청한 창에 붙임)
const pickFile = async (event: IpcMainInvokeEvent, title: string): Promise<string | null> => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const options: OpenDialogOptions = { title, properties: ["openFile", "showHiddenFiles"] };
  const result = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options));
  return result.canceled ? null : (result.filePaths[0] ?? null);
};

// 여러 파일 선택 (첨부 클립 버튼)
const pickFiles = async (event: IpcMainInvokeEvent): Promise<readonly string[]> => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const options: OpenDialogOptions = { title: "첨부할 파일", properties: ["openFile", "multiSelections"] };
  const result = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options));
  return result.canceled ? [] : result.filePaths.slice(0, 20);
};

// 폴더 선택 대화상자 (요청한 창에 붙임)
const pickFolder = async (event: IpcMainInvokeEvent): Promise<string | null> => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const options: OpenDialogOptions = { properties: ["openDirectory", "createDirectory"] };
  const result = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options));
  return result.canceled ? null : (result.filePaths[0] ?? null);
};

// 저장 위치 대화상자 (요청한 창에 붙임): 덮어쓰기 확인은 OS가
const pickSavePath = async (event: IpcMainInvokeEvent, defaultPath: string): Promise<string | null> => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const options: SaveDialogOptions = {
    defaultPath,
    properties: ["createDirectory", "showOverwriteConfirmation", "showHiddenFiles"],
  };
  const result = await (win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options));
  return result.canceled || !result.filePath ? null : result.filePath;
};

// 앱이 연 적 있는 프로젝트 루트 (파일 동작 허용 범위)
const knownRoots = (config: AppConfig): readonly string[] => [
  ...config.recentProjects.map((project) => project.root),
  ...Object.keys(config.projects),
];

/**
 * Main 명령 핸들러 등록: 발신 프레임 검사 + zod 입력 검증
 */
export const registerMainIpc = ({
  appOrigin,
  supervisorOf,
  windows,
  store,
  sessionMeta,
  uploadsDir,
  notifier,
  shellEnv,
  log,
  onSettingsChanged,
  onProjectChanged,
  onCliChanged,
  onOpenSettings,
  onMenuCommand,
  workspaceHandlers,
  settingsHandlers,
  rsshHandlers,
  cdpHandlers,
  notifySourceOf = () => null,
}: MainIpcDeps): void => {
  // E2E 가짜 CLI (실제 claude 없이 사전 점검): ADE_FAKE_CLI_LOGGED_OUT=1 미로그인, ADE_FAKE_CLI_OUTDATED=1 업데이트 필요
  const fakeCli = import.meta.env.MODE === "e2e" && process.env["ADE_FAKE_AGENT"] === "1";
  const fakeCliState = { outdated: process.env["ADE_FAKE_CLI_OUTDATED"] === "1" };
  // ADE_FAKE_CLI_MISSING=1: claude를 찾지 못한 것처럼 (확인한 곳 표시 확인, 목업 12-03)
  const fakeMissing = {
    path: null,
    version: null,
    compatible: false,
    source: "auto" as const,
    loggedIn: null,
    subscriptionType: null,
    searched: ["$PATH", "/Users/e2e/.local/bin/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude"],
  };
  const fakeCliInfo = () => (process.env["ADE_FAKE_CLI_MISSING"] === "1" ? fakeMissing : fakeFoundCli());
  const fakeFoundCli = () => ({
    path: "/fake/claude",
    version: fakeCliState.outdated ? "2.0.0" : "fake",
    compatible: !fakeCliState.outdated,
    source: "auto" as const,
    loggedIn: process.env["ADE_FAKE_CLI_LOGGED_OUT"] !== "1",
    // ADE_FAKE_CLI_API_KEY=1: 구독 없이 API 키로 로그인한 것처럼 (비용 표시 확인)
    subscriptionType: process.env["ADE_FAKE_CLI_API_KEY"] === "1" ? null : "max",
  });
  // 사용자 claude 업데이트 (찾지 못하면 앱 내장 CLI라 여기서 못 함)
  const updateRealCli = async () => {
    const env = await shellEnv;
    const current = await detectCli(env, store.get().cli.path);
    const result = current.path
      ? await updateCli(current.path, env, current.source)
      : err(
          ipcError(
            "CLI_NOT_FOUND",
            "사용자 claude를 찾지 못해 앱에 들어 있는 CLI를 쓰는 중입니다. 터미널에서 Claude Code를 설치하면 여기서 업데이트할 수 있습니다.",
          ),
        );
    result.ok && onCliChanged();
    return result;
  };
  const handlers = {
    "streams.connect": async ({ host, workspaceId }, event) =>
      (await (await supervisorOf(event.sender, workspaceId))?.connectRenderer(host, event.sender, workspaceId))
        ? ok({ connected: true as const })
        : err(ipcError("HOST_UNAVAILABLE", `${HOST_LABEL[host]} 프로세스가 실행 중이 아닙니다.`)),
    "host.restart": async ({ host, workspaceId }, event) => {
      const restarted = (await supervisorOf(event.sender, workspaceId))?.restart(host) ?? false;
      restarted && event.sender.send(MAIN_EVENT_CHANNEL, { type: "host.restarted", host, workspaceId });
      return ok({ restarted });
    },
    "log.renderer": async ({ level, source, message, stack }) => {
      log(level, `[renderer ${source}] ${message}${stack ? `\n${stack}` : ""}`);
      return ok({});
    },
    "settings.get": async () => ok(store.get()),
    "settings.open": async ({ section, scope }, event) => (onOpenSettings(section, scope, event.sender), ok({})),
    "menu.run": async ({ command }, event) => (onMenuCommand(command, event.sender), ok({})),
    "window.new": async ({ root }) => (windows.openProject(root), ok({})),
    "window.setProject": async ({ root, workspaceId }, event) => (
      windows.setProject(event.sender, workspaceId, root),
      ok({})
    ),
    ...workspaceHandlers,
    ...settingsHandlers,
    ...rsshHandlers,
    ...createPonytailHandlers(shellEnv),
    "window.setCloseGuard": async ({ workspaceId, ...guard }, event) => (
      windows.setCloseGuard(event.sender, workspaceId, guard),
      ok({})
    ),
    "window.setViewState": async ({ workspaceId, ...state }, event) => (
      windows.setViewState(event.sender, workspaceId, state),
      ok({})
    ),
    "window.focusProject": async ({ root }, event) =>
      ok({ focused: windows.focusProject(root, windows.windowIdOf(event.sender)) }),
    "sessions.meta": async () => ok(sessionMeta.all()),
    // 설정에서 끈 종류는 보내지 않음 (사용량 알림은 사용량 기준 설정이 따로 있음)
    "notify.send": async ({ kind, title, body, workspaceId }, event) =>
      ok({
        shown:
          (kind === "usage" || store.get().notifications[kind]) &&
          notifier.notify(
            kind,
            notifySourceOf(event.sender, workspaceId)
              ? `${title} · ${notifySourceOf(event.sender, workspaceId)}`
              : title,
            body,
            notifySourceKey(event.sender.id, workspaceId),
          ),
      }),
    "notify.badge": async ({ count, workspaceId }, event) => (
      notifier.setPending(count, notifySourceKey(event.sender.id, workspaceId)),
      ok({})
    ),
    "attachments.prepare": async ({ paths, root }) =>
      ok(await prepareAttachments(paths, root, { uploadsDir, newId: randomUUID })),
    "attachments.pick": async ({ root }, event) => {
      const paths = await pickFiles(event);
      return ok(paths.length > 0 ? await prepareAttachments(paths, root, { uploadsDir, newId: randomUUID }) : []);
    },
    "attachments.reveal": async ({ path }) => {
      // 업로드 폴더 밖(임의 경로)은 열지 않음
      const target = resolve(path);
      const inside = target.startsWith(resolve(uploadsDir) + sep);
      inside && shell.showItemInFolder(target);
      return inside ? ok({}) : err(ipcError("PATH_OUTSIDE_WORKSPACE", `첨부 폴더 밖의 파일입니다: ${path}`));
    },
    "sessions.updateMeta": ({ sessionId, patch }) => sessionMeta.update(sessionId, patch),
    "sessions.addGitMark": ({ sessionId, mark }) => sessionMeta.addGitMark(sessionId, mark),
    "sessions.reveal": async ({ cwd, sessionId }) => {
      const file = await findSessionFile(claudeProjectsDir(), cwd, sessionId);
      file && shell.showItemInFolder(file);
      return file ? ok({}) : err(ipcError("FILE_NOT_FOUND", "이 대화의 기록 파일(JSONL)을 찾지 못했습니다."));
    },
    "contextMenu.popup": async ({ items }, event) => ok({ id: await popupContextMenu(event.sender, items) }),
    "fs.reveal": async ({ root, path }) => {
      const resolved = await resolveProjectPath(knownRoots(store.get()), root, path);
      // 루트면 폴더 자체를 열고, 항목이면 Finder에서 선택해 보여줌
      resolved.ok &&
        (path === "" ? void (await shell.openPath(resolved.value)) : shell.showItemInFolder(resolved.value));
      return resolved.ok ? ok({}) : resolved;
    },
    "fs.openDefault": async ({ root, path }) => {
      const resolved = await resolveProjectPath(knownRoots(store.get()), root, path);
      const info = resolved.ok ? await stat(resolved.value).catch(() => null) : null;
      const failure = info ? null : resolved.ok ? `파일을 찾지 못했습니다: ${path}` : null;
      // 이름은 실제 대상(realpath) 기준: 평범한 이름의 심볼릭 링크가 실행 형식을 가리킬 수 있음
      const launchable =
        resolved.ok && info !== null && isLaunchable(basename(resolved.value), info.mode, info.isDirectory());
      // 성공이면 빈 문자열, 실패면 이유 (Electron shell.openPath)
      const opened = resolved.ok && info && !launchable ? await shell.openPath(resolved.value) : "";
      return !resolved.ok
        ? resolved
        : failure
          ? err(ipcError("FILE_NOT_FOUND", failure))
          : launchable
            ? err(
                ipcError(
                  "INVALID_INPUT",
                  "실행될 수 있는 파일이라 앱에서 열지 않습니다. Finder에서 확인한 뒤 직접 여세요.",
                ),
              )
            : opened
              ? // Electron 이유는 영어("No application knows…")라 사람이 할 다음 행동으로 바꿈
                err(
                  ipcError(
                    "HANDLER_FAILED",
                    "기본 앱으로 열지 못했습니다. 이 형식을 여는 앱이 없을 수 있습니다 — Finder에서 보기로 열 앱을 고르세요.",
                  ),
                )
              : ok({});
    },
    "fs.openInBrowser": async ({ root, path }) => {
      const resolved = await resolveProjectPath(knownRoots(store.get()), root, path);
      const isFile =
        resolved.ok &&
        (await stat(resolved.value).then(
          (info) => info.isFile(),
          () => false,
        ));
      return !resolved.ok
        ? resolved
        : !isHtmlPath(resolved.value) || !isFile
          ? err(ipcError("INVALID_INPUT", `열 수 있는 HTML 파일이 아닙니다: ${path}`))
          : shell.openExternal(pathToFileURL(resolved.value).href).then(
              () => ok({}),
              (error: unknown) => err(ipcError("HANDLER_FAILED", `브라우저로 열지 못했습니다: ${String(error)}`)),
            );
    },
    "fs.trash": async ({ root, paths }) => {
      const resolved = await Promise.all(
        paths.map((path) => resolveProjectPath(knownRoots(store.get()), root, path, guardEntry)),
      );
      const denied = resolved.find((result) => !result.ok);
      const targets = resolved.flatMap((result) => (result.ok ? [result.value] : []));
      return denied && !denied.ok
        ? denied
        : Promise.all(targets.map((target) => shell.trashItem(target))).then(
            () => ok({}),
            (error: unknown) => err(ipcError("HANDLER_FAILED", `휴지통으로 옮기지 못했습니다: ${String(error)}`)),
          );
    },
    "clipboard.writeText": async ({ text }) => (clipboard.writeText(text), ok({})),
    "preview.clearData": async () =>
      session
        .fromPartition(PREVIEW_PARTITION)
        .clearStorageData()
        .then(
          () => ok({}),
          (error: unknown) =>
            err(ipcError("HANDLER_FAILED", `프리뷰 로그인 정보를 지우지 못했습니다: ${String(error)}`)),
        ),
    "preview.capture": async ({ webContentsId, rect }, event) => {
      const guest = webContents.fromId(webContentsId);
      return guest && captureAllowed(guest.hostWebContents?.id ?? null, event.sender.id)
        ? guest.capturePage(rect).then(
            (image) => ok({ data: image.toPNG().toString("base64"), ...image.getSize() }),
            (error: unknown) => err(ipcError("HANDLER_FAILED", `프리뷰를 캡처하지 못했습니다: ${String(error)}`)),
          )
        : err(ipcError("FORBIDDEN_SENDER", "이 창의 프리뷰가 아닙니다."));
    },
    ...cdpHandlers,
    "settings.update": async ({ patch }) => {
      const result = await store.updateSettings(patch);
      result.ok && onSettingsChanged(result.value, "appearance" in patch);
      result.ok && "cli" in patch && onCliChanged();
      return result;
    },
    "models.report": async ({ models, outputStyles }) => {
      const modelsChanged = await store.setKnownModels(models);
      const stylesChanged = outputStyles ? await store.setKnownOutputStyles(outputStyles) : false;
      (modelsChanged || stylesChanged) && onSettingsChanged(store.get());
      return ok({});
    },
    "project.update": async ({ root, patch }) => {
      // 신뢰를 바꿀 때 시각도 함께 (해제하면 지움)
      const stamped =
        patch.trusted === true
          ? { ...patch, trustedAt: Date.now() }
          : patch.trusted === false
            ? { ...patch, trustedAt: null }
            : patch;
      const result = await store.updateProject(root, stamped);
      result.ok && ("trusted" in patch || "trustHash" in patch) && onProjectChanged();
      return result;
    },
    // 최근 목록 기록은 열기 흐름이 실제 경로(realpath)로 함 (/var ↔ /private/var 중복 방지)
    "dialog.openFolder": async (_input, event) => {
      const path = await pickFolder(event);
      return ok(path ? { path } : null);
    },
    "dialog.saveFile": async ({ defaultPath }, event) => {
      const path = await pickSavePath(event, defaultPath);
      return ok(path ? { path } : null);
    },
    "projects.recent": async () =>
      ok(
        await Promise.all(
          store.get().recentProjects.map(async (project) => {
            const exists = await isDirectory(project.root);
            const saved = store.get().projects[project.root];
            // 신뢰한 뒤 설정 파일이 바뀌었는지 (열기 전에 알림 — 열면 바뀐 항목을 다시 확인)
            const changed =
              exists && saved?.trusted === true && saved.trustHash
                ? await inspectTrust(project.root).then(
                    (report) => report.hash !== saved.trustHash,
                    () => false,
                  )
                : false;
            return { ...project, exists, ...(await readGitBranch(project.root)), trustChanged: changed };
          }),
        ),
      ),
    "projects.touch": async ({ root }) => (await store.touchRecent(root), ok({})),
    "projects.removeRecent": async ({ root }) => (await store.removeRecent(root), ok({})),
    "projects.restoreRecent": async ({ root, openedAt }) => (await store.restoreRecent({ root, openedAt }), ok({})),
    // 임의 경로를 열지 못하게 최근 목록에 있는 폴더만
    "projects.reveal": async ({ root }) =>
      store.get().recentProjects.some((project) => project.root === root)
        ? (shell.showItemInFolder(root), ok({}))
        : err(ipcError("INVALID_INPUT", "최근 프로젝트가 아닙니다.")),
    // E2E(가짜 Agent Host)는 실제 claude 없이 사전 점검 통과
    "cli.info": async () => ok(fakeCli ? fakeCliInfo() : await detectCli(await shellEnv, store.get().cli.path)),
    "cli.choose": async (_input, event) => {
      const path = await pickFile(event, "claude 실행 파일 선택");
      const inspected = path ? await inspectCli(path, await shellEnv) : null;
      const saved = inspected?.version ? await store.updateSettings({ cli: { path: inspected.path } }) : null;
      saved?.ok && onSettingsChanged(saved.value);
      saved?.ok && onCliChanged();
      return !path
        ? ok(null)
        : !inspected?.version
          ? err(
              ipcError("INVALID_INPUT", `claude 실행 파일이 아닙니다: ${path}. --version이 동작하는 파일을 고르세요.`),
            )
          : saved && !saved.ok
            ? saved
            : ok({ ...inspected, source: "manual" as const });
    },
    // E2E: 실제 claude update를 돌리지 않고 업데이트한 것으로 (오래된 버전 → 호환)
    "cli.update": async () =>
      fakeCli
        ? ((fakeCliState.outdated = false), ok({ status: "updated" as const, before: "2.0.0", info: fakeCliInfo() }))
        : updateRealCli(),
  } satisfies MainHandlers;

  (Object.keys(mainCommands) as (keyof MainCommands)[]).forEach((command) =>
    ipcMain.handle(command, async (event, raw: unknown) => {
      const parsed = mainCommands[command].input.safeParse(raw);
      return !isTrustedSender(event, appOrigin)
        ? err(ipcError("FORBIDDEN_SENDER", "허용되지 않은 발신자입니다."))
        : !parsed.success
          ? err(ipcError("INVALID_INPUT", parsed.error.message))
          : // 계약 스키마로 검증을 마친 값 (명령별 입력 유니온은 TS가 좁히지 못함)
            // 예외는 결과로 바꿈: Renderer는 항상 IpcResult를 받고, 원인은 로그에 남김
            (handlers[command] as (input: unknown, event: IpcMainInvokeEvent) => Promise<unknown>)(
              parsed.data,
              event,
            ).catch((error: unknown) => {
              log(
                "error",
                `${command} 처리 중 예외: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
              );
              return err(ipcError("HANDLER_FAILED", `요청을 처리하지 못했습니다: ${String(error)}`));
            });
    }),
  );
};
