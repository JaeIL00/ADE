import { z } from "zod";
import { ALWAYS_PROTECTED, branchMatches, isBranchPattern } from "#shared/domain/branch.mts";
import { EFFORTS, type Effort, PERMISSION_MODES, type PermissionMode } from "#shared/domain/agent.mts";
import { type AppSettings, USAGE_NOTIFY } from "#shared/domain/config.mts";
import type { CliUpdate } from "#shared/domain/cli.mts";
import {
  FALLBACK_MODELS,
  type ModelOption,
  clampEffort,
  modelDisplayName,
  supportedEfforts,
} from "#shared/domain/models.mts";
import type { IconConcept } from "../../theme/icons.tsx";

export type SettingsSectionId =
  "general" | "claude" | "defaults" | "layout" | "commit" | "git" | "usage" | "projects" | "typescript" | "shortcuts";

// 설정 창 목록 (목업 12-A·12-07·12-10·12-11)
export const SETTINGS_SECTIONS: readonly {
  readonly id: SettingsSectionId;
  readonly label: string;
  readonly icon: IconConcept;
}[] = [
  { id: "general", label: "일반", icon: "settings" },
  { id: "claude", label: "Claude Code", icon: "terminalCommand" },
  { id: "defaults", label: "새 대화 기본값", icon: "newChat" },
  { id: "layout", label: "레이아웃", icon: "panelReview" },
  { id: "commit", label: "커밋 메시지", icon: "commit" },
  { id: "git", label: "Git · PR", icon: "pullRequest" },
  { id: "usage", label: "사용량", icon: "usage" },
  { id: "projects", label: "프로젝트", icon: "folder" },
  { id: "typescript", label: "TypeScript", icon: "tsServer" },
  { id: "shortcuts", label: "단축키", icon: "shortcuts" },
];

// 설정 창 주소인지 (#settings 또는 #settings/commit)
export const isSettingsHash = (hash: string): boolean => hash === "#settings" || hash.startsWith("#settings/");

/**
 * 주소·이벤트로 받은 항목 이름 → 설정 항목 (모르는 이름이면 null)
 * @param value - "commit" 또는 "#settings/commit"
 */
export const sectionOf = (value: string): SettingsSectionId | null => {
  const id = decodeURIComponent(value.replace(/^#settings\/?/, ""));
  return SETTINGS_SECTIONS.find((item) => item.id === id)?.id ?? null;
};

/**
 * 설정 창 모델 선택지: 메인 창이 받은 SDK 목록(CLI마다 다름), 없으면 기본 별칭
 * @param known - config.knownModels
 * @param current - 저장된 값 (목록에 없어도 선택이 사라지지 않게 끝에 추가)
 */
export const modelSelectOptions = (
  known: readonly ModelOption[],
  current: string,
): readonly { readonly value: string; readonly label: string }[] => {
  const options = (known.length > 0 ? known : FALLBACK_MODELS).map((option) => ({
    value: option.value,
    label: option.context1m ? `${modelDisplayName(option)} · 1M` : modelDisplayName(option),
  }));
  return options.some((option) => option.value === current)
    ? options
    : [...options, { value: current, label: current }];
};

// 모델 표시 스위치 → 숨김 목록 (목록에서 사라진 모델의 숨김 값은 정리)
export const toggleHiddenModel = (
  known: readonly ModelOption[],
  hidden: readonly string[],
  value: string,
  shown: boolean,
): string[] =>
  known
    .map((option) => option.value)
    .filter((candidate) => (candidate === value ? !shown : hidden.includes(candidate)));

// 출력 스타일 "Claude Code 설정 따름" 선택지 값 (Select는 null을 값으로 못 씀)
export const INHERIT_OUTPUT_STYLE = "__inherit__";

/**
 * 출력 스타일 선택지: 따름 + 메인 창이 받은 목록 (없으면 기본 제공 3종)
 * @param known - config.knownOutputStyles
 * @param current - 저장된 값 (목록에 없어도 선택이 사라지지 않게 끝에 추가)
 */
export const outputStyleOptions = (
  known: readonly string[],
  current: string | null,
): readonly { readonly value: string; readonly label: string }[] => {
  const names = known.length > 0 ? known : ["default", "Explanatory", "Learning"];
  const withCurrent = current === null || names.includes(current) ? names : [...names, current];
  return [
    { value: INHERIT_OUTPUT_STYLE, label: "Claude Code 설정 따름" },
    ...withCurrent.map((name) => ({ value: name, label: name === "default" ? "Default" : name })),
  ];
};

// claude 업데이트 결과 문구 (설정 > Claude Code)
export const updateResultText = ({ status, before, info }: CliUpdate): string =>
  status === "updated"
    ? `${before ?? "이전 버전"} → ${info.version ?? "새 버전"}로 업데이트했습니다. 다음 대화부터 새 모델 목록을 씁니다.`
    : `이미 최신 버전입니다 (${info.version ?? before ?? "?"}).`;

export const EFFORT_LABEL: Readonly<Record<Effort, string>> = {
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "max",
};

// 새 대화 기본값의 effort (목업 12-04): 모델이 지원하지 않는 단계는 비활성, 저장값이 범위 밖이면 새 대화가 시작할 단계
export type DefaultsEffortView = {
  readonly options: readonly { readonly value: Effort; readonly label: string; readonly disabled: boolean }[];
  readonly value: Effort;
  // effort를 아예 쓰지 않는 모델 (haiku)
  readonly unsupported: boolean;
};

/**
 * @param known - config.knownModels (비면 기본 별칭 — 모르는 모델은 전체 허용)
 */
export const defaultsEffortOf = (known: readonly ModelOption[], model: string, effort: Effort): DefaultsEffortView => {
  const options = known.length > 0 ? known : FALLBACK_MODELS;
  const supported = supportedEfforts(options, model);
  return {
    options: EFFORTS.map((value) => ({ value, label: EFFORT_LABEL[value], disabled: !supported.includes(value) })),
    value: clampEffort(options, model, effort) ?? effort,
    unsupported: supported.length === 0,
  };
};

/**
 * 모델을 바꿔 effort가 낮아졌을 때 행 안내 (조사 문제를 피해 화살표로)
 * @returns 그대로면 null
 */
export const effortLoweredNote = (from: Effort, to: Effort): string | null =>
  from === to ? null : `새 모델이 지원하지 않는 단계라 낮췄습니다 (${EFFORT_LABEL[from]} → ${EFFORT_LABEL[to]}).`;

// 권한 모드 이름 (CLI 개념 그대로, DS 2장) — 설정 바·설정 창·⇧Tab 알림이 같은 이름을 씀
export const PERMISSION_LABEL: Readonly<Record<PermissionMode, string>> = {
  plan: "Plan",
  default: "기본",
  acceptEdits: "편집 자동 승인",
  auto: "Auto",
  bypassPermissions: "전체 허용",
};

// 무엇을 묻지 않고 하는지 한 줄 (SDK PermissionMode 설명 기준): 이름만으로는 Plan·Auto의 차이를 알 수 없음
export const PERMISSION_DESCRIPTION: Readonly<Record<PermissionMode, string>> = {
  plan: "계획만 세웁니다. 파일을 바꾸거나 명령을 실행하지 않습니다.",
  default: "파일 변경·명령마다 묻습니다.",
  acceptEdits: "파일 편집은 묻지 않고, 명령은 묻습니다.",
  auto: "승인 요청을 모델이 판단해 허용하거나 거절합니다.",
  bypassPermissions: "모든 도구를 묻지 않고 실행합니다.",
};

// 기본값으로 고를 수 있는 권한 모드 (전체 허용은 대화마다 확인을 거쳐 켬, 목업 12-04)
export const DEFAULT_PERMISSION_MODES = PERMISSION_MODES.filter((mode) => mode !== "bypassPermissions");

const HOSTNAME =
  /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(:\d{1,5})?$/i;
// 보호 브랜치 이름·패턴 (* 는 패턴으로 허용, 목업 12-13)
const BRANCH = /^[^\s~^:?[\\]+$/;
const BRANCH_ERROR = "브랜치 이름에 공백이나 ~ ^ : ? [ \\ 를 쓸 수 없습니다.";

// 항상 보호되는 브랜치 (Agent Host와 같은 목록, GT-14): 지울 수 없음
export { ALWAYS_PROTECTED };

// 이름이 이미 추가한 패턴에 들어감 (release/1.0 ← release/*): 따로 더해도 달라지는 것이 없음
const coveredBy = (name: string, existing: readonly string[]): string | undefined =>
  isBranchPattern(name)
    ? undefined
    : existing.find((pattern) => isBranchPattern(pattern) && branchMatches(pattern, name));

/**
 * 보호 브랜치 추가 입력 검증 (목업 12-12): 빈 입력은 무시(null 이름), 잘못된 이름·이미 보호 중이면 이유
 * @returns name - 추가할 이름(없으면 null), error - 입력 아래 문구
 */
export const branchToAdd = (
  input: string,
  existing: readonly string[],
): { readonly name: string | null; readonly error: string | null } => {
  const name = input.trim();
  return name === ""
    ? { name: null, error: null }
    : !BRANCH.test(name)
      ? { name: null, error: BRANCH_ERROR }
      : [...ALWAYS_PROTECTED, ...existing].includes(name)
        ? { name: null, error: "이미 보호 중입니다." }
        : coveredBy(name, existing)
          ? { name: null, error: `이미 ‘${coveredBy(name, existing)}’로 보호 중입니다.` }
          : { name, error: null };
};

// 설정 화면 입력 검증 (저장 스키마보다 엄격, 원인 + 다음 행동 문구)
const EDITABLE = {
  defaults: z.object({
    model: z.string().min(1, "모델을 고르세요."),
    effort: z.enum(EFFORTS),
    thinking: z.boolean(),
    permissionMode: z.enum(PERMISSION_MODES).refine((mode) => mode !== "bypassPermissions", {
      message: "전체 허용은 기본값으로 지정할 수 없습니다. 대화마다 확인을 거쳐 켜세요.",
    }),
  }),
  commitMessage: z.object({
    model: z.string().min(1, "모델을 고르세요."),
    rules: z
      .string()
      .trim()
      .min(1, "규칙을 비울 수 없습니다. 예: [타입] 한국어 제목")
      .max(2_000, "규칙은 2,000자 이하로 줄이세요."),
  }),
  gitea: z.object({
    domains: z.array(
      z.string().regex(HOSTNAME, "도메인 형식이 아닙니다. 예: git.example.com 또는 git.example.com:3000"),
    ),
    ignored: z.array(z.string()),
  }),
  git: z.object({
    protectedBranches: z.array(z.string().regex(BRANCH, BRANCH_ERROR)),
  }),
  usage: z.object({
    thresholds: z
      .array(
        z.number().int("정수로 입력하세요.").min(1, "1~100 사이로 입력하세요.").max(100, "1~100 사이로 입력하세요."),
      )
      .min(1, "기준을 하나 이상 두세요.")
      .max(4, "기준은 4개까지 둘 수 있습니다."),
    notify: z.enum(USAGE_NOTIFY),
    suggestSwitch: z.boolean(),
  }),
  outputStyle: z.string().min(1, "출력 스타일을 고르세요.").nullable(),
  hiddenModels: z.array(z.string()),
  notifications: z.object({ approval: z.boolean(), done: z.boolean() }),
  layout: z.object({
    defaultPreset: z.enum(["chat", "balanced", "review"]),
    rememberPerProject: z.boolean(),
    autoOpenReview: z.boolean(),
  }),
  typescript: z.object({
    autoRestart: z.boolean(),
    staleWarning: z.boolean(),
    staleSeconds: z.number().int().min(10, "10~300초 사이로 고르세요.").max(300, "10~300초 사이로 고르세요."),
    compareTsc: z.boolean(),
  }),
  appearance: z.object({
    theme: z.enum(["system", "light", "dark"]),
    material: z.enum(["clear", "standard", "tinted"]),
    useSystemAccent: z.boolean(),
    // 메뉴 확대 배율 (외관을 통째로 저장하므로 함께 검증)
    zoom: z.number().min(0.9).max(1.5),
  }),
} as const;

export type EditableKey = keyof typeof EDITABLE;

export type FieldErrors = Readonly<Record<string, string>>;

/**
 * 설정 한 묶음 검증
 * @returns 통과하면 null, 실패하면 필드 경로("gitea.domains.1") → 문구
 */
export const validateSetting = <K extends EditableKey>(key: K, value: AppSettings[K]): FieldErrors | null => {
  const parsed = EDITABLE[key].safeParse(value);
  return parsed.success
    ? null
    : Object.fromEntries(parsed.error.issues.map((issue) => [[key, ...issue.path].join("."), issue.message]));
};

// 여러 줄 입력 → 목록 (빈 줄·앞뒤 공백 제거)
export const linesToList = (text: string): readonly string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

// 목록 필드 오류 → "2번째 줄: …" 문구 하나 (여러 줄 입력 아래 표시)
export const listError = (errors: FieldErrors | null, prefix: string): string | undefined => {
  const entries = Object.entries(errors ?? {}).filter(([path]) => path.startsWith(prefix));
  const [first] = entries;
  const suffix = first ? first[0].slice(prefix.length + 1) : "";
  const index = suffix === "" ? NaN : Number(suffix);
  return first ? (Number.isInteger(index) ? `${index + 1}번째 줄: ${first[1]}` : first[1]) : undefined;
};
