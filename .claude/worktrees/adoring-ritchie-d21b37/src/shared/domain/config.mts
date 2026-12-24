import { z } from "zod";
import { EFFORTS, PERMISSION_MODES } from "./agent.mts";
import type { Migration } from "./migrate.mts";
import { ModelOptionSchema } from "./models.mts";

// 사용량 알림 방식 (목업 12-06)
export const USAGE_NOTIFY = ["auto", "inApp", "off"] as const;
export type UsageNotify = (typeof USAGE_NOTIFY)[number];

// 설정 파일 형식 버전 (마이그레이션 기준)
export const CONFIG_VERSION = 1;

/**
 * 설정 파일 마이그레이션 (키 n: 버전 n → n+1). 형식을 바꿀 때 CONFIG_VERSION을 올리고 여기에 단계를 추가
 * 단계가 없으면 이전 파일은 백업 후 기본값이 되므로 형식을 바꾸는 변경에는 반드시 단계를 둠
 */
export const CONFIG_MIGRATIONS: Readonly<Record<number, Migration>> = {};

// 새 대화·프로젝트별 마지막 대화 설정 (ST-03)
export const ChatDefaultsSchema = z.object({
  model: z.string().default("opus"),
  effort: z.enum(EFFORTS).default("high"),
  thinking: z.boolean().default(true),
  permissionMode: z.enum(PERMISSION_MODES).default("default"),
});

// 프로젝트별 상태: 신뢰(M1-10), 레이아웃(M1-09), 마지막 대화 설정
export const ProjectConfigSchema = z.object({
  trusted: z.boolean().default(false),
  trustHash: z.string().nullable().default(null),
  // 신뢰한 시각 (설정 › 프로젝트 목록, 목업 12-07). 이 기능 전에 신뢰한 프로젝트는 null
  trustedAt: z.number().nullable().default(null),
  // 신뢰한 항목 키 (목업 01-11 재확인: 설정이 바뀌면 무엇이 새로 생겼는지). 이 기능 전에 신뢰했으면 null
  trustKeys: z.array(z.string()).nullable().default(null),
  // 패널 크기 형식은 M1-09 레이아웃 스토어가 정의
  layout: z.record(z.string(), z.unknown()).nullable().default(null),
  lastChat: ChatDefaultsSchema.nullable().default(null),
});
export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;
export type ProjectConfigPatch = Partial<z.input<typeof ProjectConfigSchema>>;

export const RecentProjectSchema = z.object({ root: z.string(), openedAt: z.number() });
export type RecentProject = z.infer<typeof RecentProjectSchema>;

// 앱 전역 설정: settings.update가 최상위 키 단위로 교체
export const AppSettingsSchema = z.object({
  window: z
    .object({ width: z.number(), height: z.number(), x: z.number().optional(), y: z.number().optional() })
    .nullable()
    .default(null),
  appearance: z
    .object({
      theme: z.enum(["system", "light", "dark"]).default("system"),
      material: z.enum(["clear", "standard", "tinted"]).default("standard"),
      useSystemAccent: z.boolean().default(false),
      // 앱 확대 배율 (보기 > 확대·축소, ZOOM_STEPS)
      zoom: z.number().min(0.9).max(1.5).default(1),
    })
    .prefault({}),
  defaults: ChatDefaultsSchema.prefault({}),
  // 커밋 메시지 생성 (CM-04): 한도 소모를 줄이려 기본 모델은 haiku
  commitMessage: z
    .object({
      model: z.string().default("haiku"),
      rules: z.string().default("[타입] 한국어 제목"),
      // 커밋 끝에 Claude Co-Authored-By 줄 (CM-07, 커밋 방식 메뉴에서 토글)
      coAuthor: z.boolean().default(false),
      // 커밋 분할 버튼의 기본 동작 (목업 08-06: 메뉴에서 고른 방식을 기억 — ⌘⏎는 늘 커밋만)
      defaultAction: z.enum(["commit", "commitPush"]).default("commit"),
    })
    .prefault({}),
  // Gitea 도메인 (PR-01) · 묻지 않을 호스트 (목업 16-10 "무시": 이 호스트의 PR 영역 질문을 숨김, 설정에서 되돌림)
  gitea: z.object({ domains: z.array(z.string()).default([]), ignored: z.array(z.string()).default([]) }).prefault({}),
  // 보호 브랜치 (GT-14): main·master는 항상 포함
  git: z.object({ protectedBranches: z.array(z.string()).default([]) }).prefault({}),
  // claude 실행 파일 수동 지정 (ST-01), null이면 자동 탐지
  cli: z.object({ path: z.string().nullable().default(null) }).prefault({}),
  // 사용량 경고 기준 % (US-02) · 알림 방식(목업 12-06: 자동=활성이면 토스트·비활성이면 시스템 알림, 앱 안만, 끄기) · 위험 기준에서 모델 전환 제안
  usage: z
    .object({
      thresholds: z.array(z.number().min(1).max(100)).default([80, 95]),
      notify: z.enum(USAGE_NOTIFY).default("auto"),
      suggestSwitch: z.boolean().default(true),
    })
    .prefault({}),
  // 시스템 알림 (창이 비활성일 때): 승인·질문 대기, 턴 끝 — 종류별로 끌 수 있게 (HIG)
  notifications: z.object({ approval: z.boolean().default(true), done: z.boolean().default(true) }).prefault({}),
  // 응답 출력 스타일 (Claude Code outputStyle), null이면 Claude Code 설정을 따름
  outputStyle: z.string().min(1).nullable().default(null),
  // 대화 모델 메뉴에서 숨길 모델 값 (숨김을 저장해 CLI 업데이트로 생긴 새 모델은 바로 보임)
  hiddenModels: z.array(z.string()).default([]),
  // 보기 선호: 변경사항 트리 보기 (백로그 1), 대화 간결히 보기 (백로그 6)
  view: z.object({ gitTree: z.boolean().default(false), chatCompact: z.boolean().default(false) }).prefault({}),
  // 팔레트에서 최근 실행한 명령 (빈 검색에서 맨 위, 최근 순)
  palette: z.object({ recentCommands: z.array(z.string()).default([]) }).prefault({}),
  // 설정 › 레이아웃 (목업 12-10, LY-03·04·05): 기억된 크기가 없을 때의 기본 프리셋 · 프로젝트별 기억 · 파일을 열면 검토 펼침
  layout: z
    .object({
      defaultPreset: z.enum(["chat", "balanced", "review"]).default("balanced"),
      rememberPerProject: z.boolean().default(true),
      autoOpenReview: z.boolean().default(true),
    })
    .prefault({}),
  // 설정 › TypeScript (목업 12-11, TS-05·06): 자동 재시작 · 낡은 진단 감지(대기 시간·tsc 결과 비교)
  typescript: z
    .object({
      autoRestart: z.boolean().default(true),
      staleWarning: z.boolean().default(true),
      staleSeconds: z.number().int().min(10).max(300).default(30),
      compareTsc: z.boolean().default(true),
    })
    .prefault({}),
});
export type AppSettings = z.infer<typeof AppSettingsSchema>;
// settings.update 입력: 최상위 키 단위, 안쪽 기본값은 스키마가 채움
export type AppSettingsPatch = Partial<z.input<typeof AppSettingsSchema>>;

export const AppConfigSchema = z.object({
  version: z.literal(CONFIG_VERSION).default(CONFIG_VERSION),
  recentProjects: z.array(RecentProjectSchema).default([]),
  projects: z.record(z.string(), ProjectConfigSchema).default({}),
  // 메인 창이 마지막으로 받은 모델 목록 (설정 창 기본 모델 선택지, CLI 업데이트 후 새 모델 반영)
  knownModels: z.array(ModelOptionSchema).default([]),
  // 메인 창이 마지막으로 받은 출력 스타일 이름 (설정 창 선택지)
  knownOutputStyles: z.array(z.string()).default([]),
  ...AppSettingsSchema.shape,
});
export type AppConfig = z.infer<typeof AppConfigSchema>;

// 최근 프로젝트 최대 개수
export const MAX_RECENT_PROJECTS = 10;

// 기본 설정
export const defaultConfig = (): AppConfig => AppConfigSchema.parse({});
