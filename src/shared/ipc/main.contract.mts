import { z } from "zod";
import { type PageMessage, PageCommandSchema, RectSchema } from "../domain/preview.mts";
import { CdpInputSchema } from "../domain/cdp-input.mts";
import { GitMarkSchema } from "../domain/git-marks.mts";
import {
  type PrepareState,
  PrepareStateSchema,
  WorkspaceShipSchema,
  type WorkspacesSnapshot,
  WorkspacesSnapshotSchema,
} from "../domain/workspace-snapshot.mts";
import {
  AppConfigSchema,
  type AppSettingsPatch,
  ProjectConfigSchema,
  type ProjectConfigPatch,
  RecentProjectSchema,
  SETTINGS_SCOPES,
  SettingsContextSchema,
  type SettingsScope,
} from "../domain/config.mts";
import {
  MAX_ARCHIVE_SUMMARY,
  MAX_WORKSPACE_NOTE,
  type RepoSettings,
  type RepoSettingsPatch,
  RepoSettingsSchema,
} from "../domain/workspace.mts";
import { SHORTCUTS, type ShortcutId } from "../shortcuts.mts";
import { ResourceSnapshotSchema } from "../domain/resources.mts";
import { CliInfoSchema, CliUpdateSchema } from "../domain/cli.mts";
import { ModelOptionSchema } from "../domain/models.mts";
import { SessionMetaSchema } from "../domain/session.mts";
import type { Attachment } from "../domain/attachment.mts";
import { ProjectPathSchema } from "../domain/fs.mts";
import { PONYTAIL_LEVELS, type PonytailStatus } from "../domain/ponytail.mts";
import { type RsshList, isSafeSshAlias } from "../domain/rssh.mts";
import { HOST_NAMES, type CommandMap, type HostName } from "./rpc.mts";

// 패치 객체: 키·값 검증은 설정 저장소가 전체 스키마로 수행
const patchObject = <T,>() =>
  z.custom<T>((value) => typeof value === "object" && value !== null && !Array.isArray(value), "객체여야 합니다.");

// 절대 경로 (프로젝트 루트)
const AbsolutePathSchema = z.string().refine((path) => path.startsWith("/"), "절대 경로여야 합니다.");

// 요청한 작업 공간 (창 하나에 작업 공간 여러 개 — 화면이 하나라 보낸 쪽만으로는 알 수 없음)
const WorkspaceIdSchema = z.string().min(1).max(100);

// Electron 앱 프리뷰 (CDP)
const CdpPortSchema = z.number().int().min(1).max(65_535);
const CdpSessionIdSchema = z.string().min(1).max(64);
// 화면 전송 최대 크기 (프리뷰 크기 × devicePixelRatio)
const ScreencastSizeSchema = z.number().int().min(1).max(16_384);

// 원장 한 행 (ponytail metrics.ts Snapshot, project는 main이 저장소 이름으로 정함)
const PonytailSnapshotSchema = z.object({
  key: z.string().min(1).max(200),
  started: z.string().max(40),
  name: z.string().max(200),
  session: z.string().max(200),
  level: z.string().max(20),
  model: z.string().max(100),
  cost: z.number(),
  lastTurn: z.number().nullable(),
  turns: z.number(),
  agentMs: z.number(),
  tokens: z.object({ input: z.number(), output: z.number(), cacheRead: z.number(), cacheWrite: z.number() }),
  reuse: z.number().nullable(),
  reused: z.number(),
  created: z.number(),
  callersOpen: z.number(),
  tests: z.string().max(40),
});

// 네이티브 우클릭 메뉴 항목 (D3): accelerator는 표시용 (Electron 표기, 예: "CmdOrCtrl+Backspace")
export const ContextMenuItemSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("item"),
    id: z.string().min(1),
    label: z.string().min(1),
    enabled: z.boolean().optional(),
    accelerator: z.string().optional(),
  }),
  z.object({ type: z.literal("separator") }),
]);
export type ContextMenuItem = z.infer<typeof ContextMenuItemSchema>;

// Main 명령 계약 (5.1)
export const mainCommands = {
  "streams.connect": {
    input: z.object({ host: z.enum(HOST_NAMES), workspaceId: WorkspaceIdSchema }),
    output: z.object({ connected: z.literal(true) }),
  },
  // 연속 종료로 재시작을 멈춘 Host를 다시 띄움 (요청한 창의 Host)
  "host.restart": {
    input: z.object({ host: z.enum(HOST_NAMES), workspaceId: WorkspaceIdSchema }),
    output: z.object({ restarted: z.boolean() }),
  },
  // Renderer 오류를 앱 로그 파일에 (Error Boundary·전역 오류)
  "log.renderer": {
    input: z.object({
      level: z.enum(["warn", "error"]),
      source: z.string().max(200),
      message: z.string().max(20_000),
      stack: z.string().max(20_000).optional(),
    }),
    output: z.object({}),
  },
  "settings.get": { input: z.object({}), output: AppConfigSchema },
  // 앱 전역 설정만, 최상위 키 교체 (프로젝트 항목은 project.update)
  "settings.update": { input: z.object({ patch: patchObject<AppSettingsPatch>() }), output: AppConfigSchema },
  // 설정 창 열기 (액티비티 바 톱니, 메뉴 ⌘,와 같은 창)
  // section: 바로 보여 줄 설정 항목 (예: "commit"), 이미 열려 있으면 그 항목으로 옮김
  // scope: 범위 (목업 12-E) — 저장소·작업 공간 범위의 대상은 요청한 메인 창의 저장소·지금 작업 공간
  "settings.open": {
    input: z.object({ section: z.string().max(40).optional(), scope: z.enum(SETTINGS_SCOPES).optional() }),
    output: z.object({}),
  },
  // 설정 창 대상 (저장소·작업 공간 범위 머리·항목)
  "settings.context": { input: z.object({}), output: SettingsContextSchema },
  // 설정 › 작업 공간: 이름·기준 브랜치 (대상 창의 작업 공간)
  "settings.workspaceUpdate": {
    input: z.object({
      id: z.string().min(1).max(64),
      name: z.string().min(1).max(80).optional(),
      base: z.string().min(1).max(200).optional(),
    }),
    output: z.object({}),
  },
  // 설정 › 작업 공간 › 폴더: Finder에서 보기 (대상 창의 작업 공간)
  "settings.workspaceReveal": { input: z.object({ id: z.string().min(1).max(64) }), output: z.object({}) },
  // 저장소 설정 (목업 12-E): 저장소 루트별, 최상위 키 교체
  "repoSettings.get": { input: z.object({ repo: z.string().min(1).max(4096) }), output: RepoSettingsSchema },
  "repoSettings.update": {
    input: z.object({ repo: z.string().min(1).max(4096), patch: patchObject<RepoSettingsPatch>() }),
    output: RepoSettingsSchema,
  },
  // 메뉴 명령 실행 (커맨드 팔레트, UX 5B): 앱 메뉴를 누른 것과 같은 경로
  "menu.run": {
    input: z.object({ command: z.enum(Object.keys(SHORTCUTS) as [ShortcutId, ...ShortcutId[]]) }),
    output: z.object({}),
  },
  // 여러 창 (VS Code처럼 창마다 프로젝트 하나): 새 창 열기, root가 이미 다른 창에 열려 있으면 그 창을 앞으로
  "window.new": { input: z.object({ root: AbsolutePathSchema.nullable() }), output: z.object({}) },
  // 이 창에 열린 프로젝트 알림 (시작 화면이면 null)
  "window.setProject": {
    input: z.object({ root: AbsolutePathSchema.nullable(), workspaceId: WorkspaceIdSchema }),
    output: z.object({}),
  },
  // 창을 닫기 전에 확인할 상태 (저장 안 한 파일·Claude 실행 중): 바뀔 때마다 알림
  "window.setCloseGuard": {
    input: z.object({
      unsavedFiles: z.array(z.string()).max(1000),
      running: z.boolean(),
      workspaceId: WorkspaceIdSchema,
    }),
    output: z.object({}),
  },
  // 보기 상태 (메뉴 체크 표시): 바뀔 때마다 알림
  "window.setViewState": {
    input: z.object({
      side: z.boolean(),
      review: z.boolean(),
      bottom: z.boolean(),
      compact: z.boolean(),
      uiMode: z.boolean(),
      workspaceId: WorkspaceIdSchema,
    }),
    output: z.object({}),
  },
  // 다른 창에 이미 열린 프로젝트면 그 창을 앞으로 (이 창에서는 열지 않음)
  "window.focusProject": { input: z.object({ root: AbsolutePathSchema }), output: z.object({ focused: z.boolean() }) },
  "project.update": {
    input: z.object({ root: z.string().min(1), patch: patchObject<ProjectConfigPatch>() }),
    output: ProjectConfigSchema,
  },
  "dialog.openFolder": { input: z.object({}), output: z.object({ path: z.string() }).nullable() },
  // 새 파일 탭 저장 위치 (OS 저장 대화상자): defaultPath는 처음 보일 폴더 + 이름 (절대 경로), 취소면 null
  "dialog.saveFile": {
    input: z.object({ defaultPath: z.string().max(4096) }),
    output: z.object({ path: z.string() }).nullable(),
  },
  // 최근 프로젝트 + 폴더 존재 여부 (없으면 흐리게, WS-02)
  "projects.recent": {
    input: z.object({}),
    // git·branch: 지금 브랜치 (.git/HEAD, 목업 01-02) — 저장소가 아니면 git false
    output: z.array(
      // trustChanged: 신뢰했지만 hooks·MCP·권한 설정이 그 뒤 바뀜 (목업 01-10 "설정 변경됨" — 열면 다시 확인)
      RecentProjectSchema.extend({
        exists: z.boolean(),
        git: z.boolean(),
        branch: z.string().nullable(),
        trustChanged: z.boolean(),
      }),
    ),
  },
  // 최근 목록 맨 앞으로 (최근 목록에서 열 때)
  "projects.touch": { input: z.object({ root: z.string().min(1) }), output: z.object({}) },
  "projects.removeRecent": { input: z.object({ root: z.string().min(1) }), output: z.object({}) },
  // 목록에서 제거 되돌리기 (원래 마지막 사용 시각으로, 목업 01-02)
  "projects.restoreRecent": {
    input: z.object({ root: z.string().min(1), openedAt: z.number() }),
    output: z.object({}),
  },
  // 최근 프로젝트를 Finder에서 보기 (최근 목록에 있는 폴더만, UX 리서치 7.3 우클릭 메뉴)
  "projects.reveal": { input: z.object({ root: z.string().min(1) }), output: z.object({}) },
  // claude CLI 경로·버전 (ST-01, 설정 창 Claude Code)
  "cli.info": { input: z.object({}), output: CliInfoSchema },
  // 파일 선택 대화상자로 claude 지정 (--version으로 검증 후 저장), 취소하면 null
  "cli.choose": { input: z.object({}), output: CliInfoSchema.nullable() },
  // 사용 중인 사용자 claude 업데이트 (`claude update`): 새 모델을 앱 재빌드 없이 쓰기 위함
  "cli.update": { input: z.object({}), output: CliUpdateSchema },
  // 메인 창이 받은 모델·출력 스타일 목록 기록 (설정 창 선택지)
  "models.report": {
    input: z.object({
      models: z.array(ModelOptionSchema).max(100),
      outputStyles: z.array(z.string().min(1)).max(100).optional(),
    }),
    output: z.object({}),
  },
  // 첨부 준비 (M3-04): 드롭·붙여넣기 경로(getPathForFile) 또는 파일 대화상자
  "attachments.prepare": {
    input: z.object({
      paths: z
        .array(z.string().refine((path) => path.startsWith("/"), "절대 경로여야 합니다."))
        .min(1)
        .max(20),
      root: z.string().nullable(),
    }),
    output: z.array(z.custom<Attachment>()).readonly(),
  },
  "attachments.pick": {
    input: z.object({ root: z.string().nullable() }),
    output: z.array(z.custom<Attachment>()).readonly(),
  },
  // 첨부 미리보기 "Finder에서 보기": 업로드 폴더 안 파일만
  "attachments.reveal": {
    input: z.object({ path: z.string().refine((path) => path.startsWith("/"), "절대 경로여야 합니다.") }),
    output: z.object({}),
  },
  // 시스템 알림·Dock 배지 (M5-03): 창이 비활성일 때만 알림, 배지는 대기 승인 수
  "notify.send": {
    input: z.object({
      kind: z.enum(["approval", "usage", "done"]),
      title: z.string().min(1),
      body: z.string(),
      workspaceId: WorkspaceIdSchema,
    }),
    output: z.object({ shown: z.boolean() }),
  },
  "notify.badge": {
    input: z.object({ count: z.number().int().min(0), workspaceId: WorkspaceIdSchema }),
    output: z.object({}),
  },
  // 우클릭 메뉴 (D3): 고른 항목 id, 취소하면 null
  "contextMenu.popup": {
    input: z.object({ items: z.array(ContextMenuItemSchema).min(1).max(40) }),
    output: z.object({ id: z.string().nullable() }),
  },
  // 파일 동작 (FM-06): root는 앱이 연 프로젝트만 허용, 경로는 그 안으로 한정
  "fs.reveal": { input: z.object({ root: AbsolutePathSchema, path: ProjectPathSchema }), output: z.object({}) },
  // 휴지통으로 이동 (R3 확인은 UI가 먼저). 프로젝트 루트 자체는 거부
  "fs.trash": {
    input: z.object({
      root: AbsolutePathSchema,
      paths: z
        .array(ProjectPathSchema.refine((path) => path !== "", "프로젝트 루트는 휴지통으로 옮길 수 없습니다."))
        .min(1)
        .max(100),
    }),
    output: z.object({}),
  },
  // 편집기가 보여 줄 수 없는 파일(바이너리·대용량)을 기본 앱으로 (목업 04-08): 실행될 수 있는 항목은 거부
  "fs.openDefault": { input: z.object({ root: AbsolutePathSchema, path: ProjectPathSchema }), output: z.object({}) },
  // Claude가 만든 HTML을 기본 브라우저로 (백로그 7): 프로젝트 안 .html·.htm 파일만
  "fs.openInBrowser": { input: z.object({ root: AbsolutePathSchema, path: ProjectPathSchema }), output: z.object({}) },
  "clipboard.writeText": { input: z.object({ text: z.string().max(100_000) }), output: z.object({}) },
  // UI 모드 프리뷰 저장 공간의 쿠키·저장소 삭제 (프리뷰 로그인 정보 지우기)
  "preview.clearData": { input: z.object({}), output: z.object({}) },
  // 프리뷰 webview의 사각형 스크린샷 (PNG base64): 그 webview를 붙인 창만
  "preview.capture": {
    input: z.object({ webContentsId: z.number().int(), rect: RectSchema }),
    output: z.object({ data: z.string(), width: z.number(), height: z.number() }),
  },
  // Electron 앱 프리뷰 (설계 UI-MODE-ELECTRON 5.1·5.2·5.4): 세션은 연 창만 씀
  "preview.cdp.targets": {
    input: z.object({ port: CdpPortSchema }),
    output: z.object({
      electron: z.boolean(),
      pages: z.array(z.object({ id: z.string(), title: z.string(), url: z.string() })),
    }),
  },
  "preview.cdp.connect": {
    input: z.object({
      port: CdpPortSchema,
      pageId: z.string().max(200).nullable(),
      maxWidth: ScreencastSizeSchema,
      maxHeight: ScreencastSizeSchema,
    }),
    output: z.object({ sessionId: z.string(), pageId: z.string(), title: z.string(), url: z.string() }),
  },
  "preview.cdp.disconnect": { input: z.object({ sessionId: CdpSessionIdSchema }), output: z.object({}) },
  "preview.cdp.frameAck": {
    input: z.object({ sessionId: CdpSessionIdSchema, frameId: z.number().int().min(0) }),
    output: z.object({}),
  },
  "preview.cdp.resize": {
    input: z.object({ sessionId: CdpSessionIdSchema, maxWidth: ScreencastSizeSchema, maxHeight: ScreencastSizeSchema }),
    output: z.object({}),
  },
  "preview.cdp.input": {
    input: z.object({ sessionId: CdpSessionIdSchema, input: CdpInputSchema }),
    output: z.object({}),
  },
  "preview.cdp.page": {
    input: z.object({ sessionId: CdpSessionIdSchema, command: PageCommandSchema }),
    output: z.object({}),
  },
  // path는 지금 page origin 안에서만
  "preview.cdp.navigate": {
    input: z.union([
      z.object({ sessionId: CdpSessionIdSchema, action: z.enum(["back", "forward", "reload"]) }),
      z.object({ sessionId: CdpSessionIdSchema, path: z.string().max(2000).startsWith("/") }),
    ]),
    output: z.object({}),
  },
  "preview.cdp.capture": {
    input: z.object({ sessionId: CdpSessionIdSchema, rect: RectSchema }),
    output: z.object({ data: z.string(), width: z.number(), height: z.number() }),
  },
  // 리버스 SSH (목업 19): ~/.ssh/config 목록 · 중계 서버 LISTEN 포트 · Host 이름 창 · config 열기
  "rssh.list": { input: z.object({}), output: z.custom<RsshList>() },
  "rssh.status": {
    input: z.object({ jump: z.string().refine(isSafeSshAlias) }),
    output: z.object({ ports: z.array(z.number().int()) }),
  },
  "rssh.open": {
    input: z.object({ alias: z.string().refine(isSafeSshAlias), another: z.boolean().optional() }),
    output: z.object({}),
  },
  "rssh.openConfig": { input: z.object({}), output: z.object({}) },
  // 대화 탭이 닫히거나 새 대화로 바뀜: 그 서버를 쓰는 대화가 남지 않으면 공유 연결을 닫음
  "rssh.disconnect": {
    input: z.object({ alias: z.string().refine(isSafeSshAlias), chatId: z.string().min(1).max(200) }),
    output: z.object({}),
  },
  // 창 없이 공유 연결 열기 (Claude 대화가 명령을 보냄). 키 로그인이 안 되면 needsPassword → 비밀번호와 다시 요청
  "rssh.connect": {
    // chatId: 이 연결을 쓰는 대화 탭 (마지막 대화가 떠나면 연결을 닫음)
    input: z.object({
      alias: z.string().refine(isSafeSshAlias),
      chatId: z.string().min(1).max(200),
      password: z.string().min(1).max(1024).optional(),
    }),
    // message: 비밀번호가 틀렸을 때 이유, cwd: 이 대화의 작업 폴더 (프로젝트와 분리 — 대화 기록이 프로젝트에 섞이지 않음)
    output: z.object({
      state: z.enum(["connected", "needsPassword"]),
      message: z.string().optional(),
      cwd: z.string(),
    }),
  },
  // ponytail (docs/plans/ponytail-integration.md): 상태·기본 레벨·작업 띠 숨김·원장 행·보드
  "ponytail.status": { input: z.object({}), output: z.custom<PonytailStatus>() },
  "ponytail.setDefault": { input: z.object({ level: z.enum(PONYTAIL_LEVELS) }), output: z.custom<PonytailStatus>() },
  "ponytail.setBandHidden": { input: z.object({ hidden: z.boolean() }), output: z.custom<PonytailStatus>() },
  "ponytail.record": {
    input: z.object({ cwd: AbsolutePathSchema, snapshot: PonytailSnapshotSchema }),
    output: z.object({}),
  },
  "ponytail.openBoard": { input: z.object({}), output: z.object({}) },
  // 대화 부가 정보 (M3-02, sessions.json). 원본 JSONL은 쓰지 않음
  "sessions.meta": { input: z.object({}), output: z.record(z.string(), SessionMetaSchema) },
  // 대화 원본 JSONL을 Finder에서 선택 (목업 10-04, 디버깅·백업용). 세션 id는 경로 조각이 될 수 없게 영숫자·하이픈만
  "sessions.reveal": {
    input: z.object({ cwd: AbsolutePathSchema, sessionId: z.string().regex(/^[0-9a-zA-Z-]{8,64}$/) }),
    output: z.object({}),
  },
  "sessions.updateMeta": {
    input: z.object({
      sessionId: z.string().min(1),
      patch: z
        .object({
          title: z.string().min(1).nullable().optional(),
          archived: z.boolean().optional(),
          pinned: z.boolean().optional(),
        })
        .strict(),
    }),
    output: SessionMetaSchema,
  },
  // 대화 타임라인 Git 표식 추가 (설계 4.9, 중복은 무시)
  "sessions.addGitMark": {
    input: z.object({ sessionId: z.string().min(1), mark: GitMarkSchema }),
    output: SessionMetaSchema,
  },
  // 작업 공간 (설계 PARALLEL-WORKTREE-UX): 창의 작업 공간 상태 (레일·전환기·상태 바)
  "workspaces.snapshot": { input: z.object({}), output: WorkspacesSnapshotSchema },
  // 들어가기 (6.0): 즉시·무확인·아무것도 멈추지 않음
  "workspaces.enter": { input: z.object({ id: z.string().min(1) }), output: z.object({ entered: z.boolean() }) },
  // 단축키 이동: 직전(⌃Tab) · n번째(⌃1~9) · 다음/이전(⌥⌘↓↑) · 다음 주의(⌥⌘A)
  "workspaces.enterBy": {
    input: z.object({
      how: z.enum(["previous", "next", "prev", "nth", "attention"]),
      n: z.number().int().min(1).max(9).optional(),
    }),
    output: z.object({ id: z.string().nullable() }),
  },
  // 개요 화면 열기·닫기 (4.7)
  "workspaces.overview": { input: z.object({ open: z.boolean() }), output: z.object({}) },
  // 새 작업 공간 시트 기본값 (6.1)
  "workspaces.defaults": {
    input: z.object({}),
    output: z.object({
      repo: z.string(),
      hasCommits: z.boolean(),
      defaultBase: z.string(),
      branches: z.array(z.string()).readonly(),
      branchPrefix: z.string(),
      fetchBase: z.boolean(),
      copyFiles: z.array(z.string()).readonly(),
      // 첫 생성 제안 (gitignore된 .env*, settings.local.json)
      copySuggestions: z.array(z.string()).readonly(),
      setupScript: z.string().nullable(),
      // package-lock.json이 있으면 npm ci (체크 해제 상태)
      setupSuggestion: z.string().nullable(),
      // 지금 응답 중인 작업 공간 수 (사용량 안내)
      running: z.number().int(),
    }),
  },
  // 브랜치 확인 (E3): 있는 브랜치인지, 다른 작업 공간이 쓰는지
  "workspaces.checkBranch": {
    input: z.object({ branch: z.string().min(1).max(200) }),
    output: z.object({ exists: z.boolean(), usedBy: z.string().nullable(), valid: z.boolean() }),
  },
  // 만들고 들어가기 (6.1): 진행은 workspaces.prepare 이벤트로
  "workspaces.create": {
    input: z.object({
      prompt: z.string().max(20_000).nullable(),
      name: z.string().min(1).max(80),
      branch: z.string().min(1).max(200),
      base: z.string().min(1).max(200),
      fetch: z.boolean(),
      copyFiles: z.array(z.string().min(1).max(200)).max(50),
      setupScript: z.string().max(2000).nullable(),
      // 지금 대화에서 분기 (6.6): 복제한 대화 · 커밋하지 않은 변경 가져오기. 출발점은 지금 작업 공간의 HEAD
      fork: z
        .object({ sessionId: z.string().min(1), carryChanges: z.boolean(), sourceId: WorkspaceIdSchema })
        .optional(),
    }),
    output: z.object({ id: z.string() }),
  },
  // 진행 상태 (새 화면이 처음 그릴 때)
  "workspaces.prepareState": { input: z.object({ id: z.string() }), output: PrepareStateSchema.nullable() },
  // 설정 스크립트: 건너뛰고 시작 · 다시 실행
  "workspaces.setup": {
    input: z.object({ id: z.string(), action: z.enum(["skip", "retry", "ignore"]) }),
    output: z.object({}),
  },
  // 첫 프롬프트를 보냄 (진행 화면 마지막 단계)
  "workspaces.promptSent": { input: z.object({ id: z.string() }), output: z.object({}) },
  // 진행 실패 화면 닫기 (직전 작업 공간으로)
  "workspaces.dismissPrepare": { input: z.object({ id: z.string() }), output: z.object({}) },
  // 보관·삭제로 잃는 것 (확인 문구)
  "workspaces.loss": {
    input: z.object({ id: z.string() }),
    output: z.object({ uncommitted: z.number(), unpushed: z.number() }).nullable(),
  },
  // summary: 보관됨 목록에 남길 한 줄 (병합된 PR 제목, 없으면 그대로)
  "workspaces.archive": {
    input: z.object({ id: z.string(), force: z.boolean(), summary: z.string().max(MAX_ARCHIVE_SUMMARY).optional() }),
    output: z.object({}),
  },
  "workspaces.remove": { input: z.object({ id: z.string() }), output: z.object({}) },
  // 보관됨 → 다시 열고 들어가기
  "workspaces.restore": { input: z.object({ id: z.string() }), output: z.object({}) },
  "workspaces.rename": {
    input: z.object({ id: z.string(), name: z.string().trim().min(1).max(80) }),
    output: z.object({}),
  },
  // 대화 탭 닫기: 그 탭의 agent Host를 멈춤
  "workspaces.closeChat": { input: z.object({ chatId: WorkspaceIdSchema }), output: z.object({}) },
  // 앱 전체 리소스 (상태 바 "대화 3/4 · 메모리 2.1 GB")
  "workspaces.resources": { input: z.object({}), output: ResourceSnapshotSchema },
  // 모든 창의 쉬는 대화 탭 닫기
  "workspaces.closeIdleChats": { input: z.object({}), output: z.object({}) },
  // 메모 (보류 사유 등): 빈 글이면 지움
  "workspaces.setNote": {
    input: z.object({ id: z.string(), note: z.string().max(MAX_WORKSPACE_NOTE) }),
    output: z.object({}),
  },
  "workspaces.reorder": { input: z.object({ ids: z.array(z.string()).max(100) }), output: z.object({}) },
  // 폴더가 사라진 작업 공간을 목록에서 제거 (6.7)
  "workspaces.forget": { input: z.object({ id: z.string() }), output: z.object({}) },
  "workspaces.reveal": { input: z.object({ id: z.string() }), output: z.object({}) },
  // 새 창으로 떼어내기 (P4)
  "workspaces.detach": { input: z.object({ id: z.string() }), output: z.object({}) },
  // 기준 반영 (6.5): 응답 중이면 막음. 충돌이면 파일 목록 (기존 충돌 해결 흐름으로)
  "workspaces.syncBase": {
    input: z.object({ id: z.string() }),
    output: z.object({ conflict: z.boolean(), files: z.array(z.string()).readonly() }),
  },
  // 기준 브랜치에 병합 미리보기 (확인 문구: 커밋·파일 수)
  "workspaces.mergePreview": {
    input: z.object({ id: z.string() }),
    output: z.object({ base: z.string(), commits: z.number(), files: z.number() }),
  },
  "workspaces.merge": {
    input: z.object({ id: z.string() }),
    output: z.object({ conflict: z.boolean(), files: z.array(z.string()).readonly() }),
  },
  // ⌘P에 없을 때 다른 작업 공간의 커밋된 파일에서 위치만 (설계 4.8, 17-08): 내용은 들어가서
  "workspaces.locate": {
    input: z.object({ query: z.string().min(1).max(200), workspaceId: WorkspaceIdSchema }),
    output: z.array(z.object({ id: z.string(), name: z.string(), color: z.number(), path: z.string() })).readonly(),
  },
  // 들어가서 그 파일 열기
  "workspaces.enterAndOpen": {
    input: z.object({ id: z.string(), path: z.string().min(1).max(1000) }),
    output: z.object({ entered: z.boolean() }),
  },
  // 동시 응답 한도 (설계 8.1): 응답을 시작해도 되는지. 넘치면 차례 대기 순번 (차례가 오면 workspaces.turnGranted)
  "workspaces.requestTurn": {
    input: z.object({ force: z.boolean(), workspaceId: WorkspaceIdSchema }),
    output: z.object({ granted: z.boolean(), position: z.number().nullable() }),
  },
  // 기다리던 메시지를 지움
  "workspaces.cancelTurn": { input: z.object({ workspaceId: WorkspaceIdSchema }), output: z.object({}) },
  // 화면이 보고하는 출시 단계 (레일 hover 카드·개요)
  "workspaces.reportShip": {
    input: z.object({ ship: WorkspaceShipSchema, workspaceId: WorkspaceIdSchema }),
    output: z.object({}),
  },
} as const satisfies CommandMap;

export type MainCommands = typeof mainCommands;

// Main → Renderer 이벤트
export type MainEvent =
  // restarting: Main이 다시 띄우는지 (false면 연속 종료로 재시작을 멈춤 → host.restart로 다시 시작)
  | {
      readonly type: "host.crashed";
      readonly host: HostName;
      readonly workspaceId: string;
      readonly exitCode: number;
      readonly restarting: boolean;
    }
  // host.restart로 다시 띄움: Renderer가 다시 연결
  | { readonly type: "host.restarted"; readonly host: HostName; readonly workspaceId: string }
  | { readonly type: "menu.command"; readonly command: ShortcutId }
  | { readonly type: "window.focusChanged"; readonly focused: boolean }
  // 전체 화면이면 신호등이 숨어 타이틀 바의 신호등 자리를 비움
  | { readonly type: "window.fullScreenChanged"; readonly fullScreen: boolean }
  | { readonly type: "native.accentChanged"; readonly color: string | null }
  | { readonly type: "settings.changed"; readonly config: z.output<typeof AppConfigSchema> }
  // 설정 창: 다른 창이 고른 항목으로 옮김 (설정 열기 바로가기)
  | { readonly type: "settings.navigate"; readonly section?: string; readonly scope?: SettingsScope }
  // 저장소 설정이 바뀜 (그 저장소를 연 창들이 커밋 규칙·보호 브랜치·리뷰 스킬을 다시 읽음)
  | { readonly type: "repoSettings.changed"; readonly repo: string; readonly settings: RepoSettings }
  // 시스템 알림 클릭 (M5-03): 승인이면 승인 카드로
  | { readonly type: "notify.clicked"; readonly kind: "approval" | "usage" | "done"; readonly workspaceId: string }
  // 작업 공간 상태가 바뀜 (레일·전환기·상태 바)
  | { readonly type: "workspaces.changed"; readonly snapshot: WorkspacesSnapshot }
  // 이 화면에 들어옴 (캡슐 깜빡임·읽기 프로그램 안내, 받는 화면이 들어간 작업 공간)
  | { readonly type: "workspaces.entered"; readonly id: string; readonly name: string }
  // 만들기 진행 (6.1)
  | { readonly type: "workspaces.prepare"; readonly state: PrepareState }
  // 차례 대기하던 응답을 시작해도 됨 (설계 8.1, id는 대화 탭)
  | { readonly type: "workspaces.turnGranted"; readonly id: string }
  // 쉬는 대화 탭을 닫음 (상태 바 리소스 팝오버, 모든 창)
  | { readonly type: "chats.closeIdle" }
  // 리버스 SSH 창이 열리거나 닫힘 (목록의 "창 열림" 표시)
  | { readonly type: "rssh.windows"; readonly open: readonly string[] }
  // 들어간 작업 공간에서 파일 열기 (⌘P "다른 곳에 있음")
  | { readonly type: "workspaces.openFile"; readonly id: string; readonly path: string }
  // Electron 앱 화면 한 장 (JPEG, width·height = 앱 화면 CSS 크기): 그린 뒤 preview.cdp.frameAck
  | {
      readonly type: "preview.cdp.frame";
      readonly sessionId: string;
      readonly frameId: number;
      readonly data: Uint8Array;
      readonly width: number;
      readonly height: number;
    }
  // 앱 선택 스크립트가 보낸 것 (main에서 스키마 통과한 것만)
  | { readonly type: "preview.cdp.page"; readonly sessionId: string; readonly message: PageMessage }
  // connected는 다시 붙음(attach)·새 문서(load)·같은 문서 안 이동(inPage)에 보냄, 그 밖은 reason null
  | {
      readonly type: "preview.cdp.state";
      readonly sessionId: string;
      readonly state: "connected" | "reconnecting" | "closed";
      readonly reason: "attach" | "load" | "inPage" | null;
      readonly title: string;
      readonly url: string;
    }
  // 보고 있지 않은 작업 공간에 주의가 생김 (설계 9장 Toast): 승인·질문·오류·완료
  | {
      readonly type: "workspaces.attention";
      readonly id: string;
      readonly name: string;
      readonly kind: "approval" | "question" | "done" | "error";
      readonly text: string | null;
    };

// Host 포트 전달용 채널·메시지 이름
export const HOST_PORT_CHANNEL = "host-port";
export const HOST_PORT_MESSAGE = "ade:host-port";
export const MAIN_EVENT_CHANNEL = "main-event";
