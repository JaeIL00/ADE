import { z } from "zod";
import {
  AppConfigSchema,
  type AppSettingsPatch,
  ProjectConfigSchema,
  type ProjectConfigPatch,
  RecentProjectSchema,
} from "../domain/config.mts";
import { SHORTCUTS, type ShortcutId } from "../shortcuts.mts";
import { CliInfoSchema, CliUpdateSchema } from "../domain/cli.mts";
import { ModelOptionSchema } from "../domain/models.mts";
import { SessionMetaSchema } from "../domain/session.mts";
import type { Attachment } from "../domain/attachment.mts";
import { ProjectPathSchema } from "../domain/fs.mts";
import { HOST_NAMES, type CommandMap, type HostName } from "./rpc.mts";

// 패치 객체: 키·값 검증은 설정 저장소가 전체 스키마로 수행
const patchObject = <T,>() =>
  z.custom<T>((value) => typeof value === "object" && value !== null && !Array.isArray(value), "객체여야 합니다.");

// 절대 경로 (프로젝트 루트)
const AbsolutePathSchema = z.string().refine((path) => path.startsWith("/"), "절대 경로여야 합니다.");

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
    input: z.object({ host: z.enum(HOST_NAMES) }),
    output: z.object({ connected: z.literal(true) }),
  },
  // 연속 종료로 재시작을 멈춘 Host를 다시 띄움 (요청한 창의 Host)
  "host.restart": {
    input: z.object({ host: z.enum(HOST_NAMES) }),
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
  "settings.open": { input: z.object({ section: z.string().max(40).optional() }), output: z.object({}) },
  // 메뉴 명령 실행 (커맨드 팔레트, UX 5B): 앱 메뉴를 누른 것과 같은 경로
  "menu.run": {
    input: z.object({ command: z.enum(Object.keys(SHORTCUTS) as [ShortcutId, ...ShortcutId[]]) }),
    output: z.object({}),
  },
  // 여러 창 (VS Code처럼 창마다 프로젝트 하나): 새 창 열기, root가 이미 다른 창에 열려 있으면 그 창을 앞으로
  "window.new": { input: z.object({ root: AbsolutePathSchema.nullable() }), output: z.object({}) },
  // 이 창에 열린 프로젝트 알림 (시작 화면이면 null)
  "window.setProject": { input: z.object({ root: AbsolutePathSchema.nullable() }), output: z.object({}) },
  // 창을 닫기 전에 확인할 상태 (저장 안 한 파일·Claude 실행 중): 바뀔 때마다 알림
  "window.setCloseGuard": {
    input: z.object({ unsavedFiles: z.array(z.string()).max(1000), running: z.boolean() }),
    output: z.object({}),
  },
  // 보기 상태 (메뉴 체크 표시): 바뀔 때마다 알림
  "window.setViewState": {
    input: z.object({ side: z.boolean(), review: z.boolean(), bottom: z.boolean(), compact: z.boolean() }),
    output: z.object({}),
  },
  // 다른 창에 이미 열린 프로젝트면 그 창을 앞으로 (이 창에서는 열지 않음)
  "window.focusProject": { input: z.object({ root: AbsolutePathSchema }), output: z.object({ focused: z.boolean() }) },
  "project.update": {
    input: z.object({ root: z.string().min(1), patch: patchObject<ProjectConfigPatch>() }),
    output: ProjectConfigSchema,
  },
  "dialog.openFolder": { input: z.object({}), output: z.object({ path: z.string() }).nullable() },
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
    input: z.object({ kind: z.enum(["approval", "usage", "done"]), title: z.string().min(1), body: z.string() }),
    output: z.object({ shown: z.boolean() }),
  },
  "notify.badge": { input: z.object({ count: z.number().int().min(0) }), output: z.object({}) },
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
} as const satisfies CommandMap;

export type MainCommands = typeof mainCommands;

// Main → Renderer 이벤트
export type MainEvent =
  // restarting: Main이 다시 띄우는지 (false면 연속 종료로 재시작을 멈춤 → host.restart로 다시 시작)
  | { readonly type: "host.crashed"; readonly host: HostName; readonly exitCode: number; readonly restarting: boolean }
  // host.restart로 다시 띄움: Renderer가 다시 연결
  | { readonly type: "host.restarted"; readonly host: HostName }
  | { readonly type: "menu.command"; readonly command: ShortcutId }
  | { readonly type: "window.focusChanged"; readonly focused: boolean }
  // 전체 화면이면 신호등이 숨어 타이틀 바의 신호등 자리를 비움
  | { readonly type: "window.fullScreenChanged"; readonly fullScreen: boolean }
  | { readonly type: "native.accentChanged"; readonly color: string | null }
  | { readonly type: "settings.changed"; readonly config: z.output<typeof AppConfigSchema> }
  // 설정 창: 다른 창이 고른 항목으로 옮김 (설정 열기 바로가기)
  | { readonly type: "settings.navigate"; readonly section: string }
  // 시스템 알림 클릭 (M5-03): 승인이면 승인 카드로
  | { readonly type: "notify.clicked"; readonly kind: "approval" | "usage" | "done" };

// Host 포트 전달용 채널·메시지 이름
export const HOST_PORT_CHANNEL = "host-port";
export const HOST_PORT_MESSAGE = "ade:host-port";
export const MAIN_EVENT_CHANNEL = "main-event";
