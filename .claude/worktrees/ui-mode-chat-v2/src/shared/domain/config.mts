import { z } from "zod";
import { EFFORTS, PERMISSION_MODES } from "./agent.mts";
import type { Migration } from "./migrate.mts";
import { ModelOptionSchema } from "./models.mts";
import { RepoSettingsSeedSchema, WorkspaceInfoSchema } from "./workspace.mts";

// 사용량 알림 방식 (목업 12-06)
export const USAGE_NOTIFY = ["auto", "inApp", "off"] as const;
export type UsageNotify = (typeof USAGE_NOTIFY)[number];

// 시스템 프롬프트 덧붙임 최대 길이 (chat.start 한도 8000에서 리버스 SSH 안내문 몫을 뺀 값)
export const SYSTEM_PROMPT_MAX = 6000;

// 설정 파일 형식 버전 (마이그레이션 기준)
export const CONFIG_VERSION = 2;

/**
 * 설정 파일 마이그레이션 (키 n: 버전 n → n+1). 형식을 바꿀 때 CONFIG_VERSION을 올리고 여기에 단계를 추가
 * 단계가 없으면 이전 파일은 백업 후 기본값이 되므로 형식을 바꾸는 변경에는 반드시 단계를 둠
 */
export const CONFIG_MIGRATIONS: Readonly<Record<number, Migration>> = {
  // v2 (목업 12-E): 저장소마다 달라야 할 커밋 규칙·보호 브랜치·리뷰 스킬을 저장소 설정으로 — 옛 값은 씨앗으로 남김
  1: (raw) => ({ ...raw, legacyRepoSeed: repoSeedOf(raw) }),
};

const recordOf = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

// v1 전역 설정 → 저장소 설정 씨앗 (형식이 틀린 값은 버림)
const repoSeedOf = (raw: Record<string, unknown>): unknown => {
  const commit = recordOf(raw["commitMessage"]);
  const candidates: Record<string, unknown> = {
    commit: Object.fromEntries(
      ["rules", "coAuthor", "defaultAction"].filter((key) => key in commit).map((key) => [key, commit[key]]),
    ),
    protectedBranches: recordOf(raw["git"])["protectedBranches"],
    reviewSkills: recordOf(raw["review"])["skills"],
  };
  const seed = RepoSettingsSeedSchema.safeParse(
    Object.fromEntries(Object.entries(candidates).filter(([, value]) => value !== undefined)),
  );
  return seed.success ? seed.data : null;
};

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
  // 커밋 메시지 생성 모델 (CM-04): 한도 소모를 줄이려 기본은 haiku. 규칙·Co-Authored-By·기본 동작은 저장소 설정
  commitMessage: z.object({ model: z.string().default("haiku") }).prefault({}),
  // Gitea 도메인 (PR-01) · 묻지 않을 호스트 (목업 16-10 "무시": 이 호스트의 PR 영역 질문을 숨김, 설정에서 되돌림)
  gitea: z.object({ domains: z.array(z.string()).default([]), ignored: z.array(z.string()).default([]) }).prefault({}),
  // 작업 공간 (설계 PARALLEL-WORKTREE-UX 8.1·9장): 동시에 응답할 수 있는 작업 공간 수 · 완료 Toast
  workspaces: z
    .object({
      maxRunning: z.number().int().min(1).max(8).default(4),
      doneToast: z.boolean().default(false),
    })
    .prefault({}),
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
  // 시스템 프롬프트 덧붙임: Claude Code 기본 프롬프트 뒤에 붙음 (빈 문자열이면 없음). 새 대화부터 적용
  systemPrompt: z.string().max(SYSTEM_PROMPT_MAX).default(""),
  // ponytail (PT-03·19·25): 작업 기록(원장 CSV) 남기기 · 작업 띠 펼침 기억 · 미설치 안내 다시 보지 않기
  ponytail: z
    .object({
      ledger: z.boolean().default(true),
      expanded: z.boolean().default(false),
      hintDismissed: z.boolean().default(false),
    })
    .prefault({}),
  // 대화 모델 메뉴에서 숨길 모델 값 (숨김을 저장해 CLI 업데이트로 생긴 새 모델은 바로 보임)
  hiddenModels: z.array(z.string()).default([]),
  // 보기 선호: 변경사항 트리 보기 (백로그 1), 대화 간결히 보기 (백로그 6)
  // UI 모드 겹친 대화 폭(px)·아래 붙음 높이(칸 비율) — 범위 밖 값 하나로 view 전체가 깨지지 않게 catch
  view: z
    .object({
      gitTree: z.boolean().default(false),
      chatCompact: z.boolean().default(false),
      overlayChatWidth: z.number().int().min(360).max(720).default(440).catch(440),
      overlayChatHeight: z.number().min(0.2).max(0.7).default(0.45).catch(0.45),
    })
    .prefault({}),
  // 리버스 SSH 패널에서 정한 그룹 (RsshLayout): 그룹 순서(빈 그룹 포함) · Host별 그룹(null은 그룹 없음)
  rssh: z
    .object({
      groups: z.array(z.string().min(1)).default([]),
      assign: z.record(z.string(), z.string().min(1).nullable()).default({}),
    })
    .prefault({}),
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
  // v1 전역 커밋 규칙·보호 브랜치·리뷰 스킬: Main이 시작할 때 열어 본 저장소에 한 번 복사하고 비움
  legacyRepoSeed: RepoSettingsSeedSchema.nullable().default(null),
  ...AppSettingsSchema.shape,
});
export type AppConfig = z.infer<typeof AppConfigSchema>;

// 설정 범위 (목업 12-E): 전역 · 저장소(그 저장소의 모든 작업 공간) · 작업 공간(그 브랜치 폴더만)
export const SETTINGS_SCOPES = ["global", "repo", "workspace"] as const;
export type SettingsScope = (typeof SETTINGS_SCOPES)[number];

// 설정 창 대상: 설정을 마지막으로 연 메인 창의 저장소·지금 작업 공간 (Git 저장소가 아니면 둘 다 null)
export const SettingsContextSchema = z.object({
  repo: z.object({ root: z.string(), name: z.string() }).nullable(),
  workspace: WorkspaceInfoSchema.nullable(),
});
export type SettingsContext = z.infer<typeof SettingsContextSchema>;

// 최근 프로젝트 최대 개수
export const MAX_RECENT_PROJECTS = 10;

// 기본 설정
export const defaultConfig = (): AppConfig => AppConfigSchema.parse({});
