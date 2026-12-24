import { z } from "zod";
import { EFFORTS, type Effort } from "./agent.mts";

// 모델 선택지 (M0-S4: 계정·CLI마다 다르므로 SDK supportedModels()로 만듦)
export type ModelOption = {
  readonly value: string;
  readonly label: string;
  readonly description: string;
  readonly resolvedModel: string | null;
  // 빈 배열 = effort 미지원 (haiku)
  readonly efforts: readonly Effort[];
  readonly adaptiveThinking: boolean;
  readonly fastMode: boolean;
  // 모델 ID에서 파생한 계열·버전 (파생 실패 시 null)
  readonly family: string | null;
  readonly version: string | null;
  readonly context1m: boolean;
  // 같은 계열 중 가장 높은 버전
  readonly isLatest: boolean;
};

// IPC·설정 파일 검증용 (ModelOption과 같은 모양)
export const ModelOptionSchema = z.object({
  value: z.string(),
  label: z.string(),
  description: z.string(),
  resolvedModel: z.string().nullable(),
  efforts: z.array(z.enum(EFFORTS)).readonly(),
  adaptiveThinking: z.boolean(),
  fastMode: z.boolean(),
  family: z.string().nullable(),
  version: z.string().nullable(),
  context1m: z.boolean(),
  isLatest: z.boolean(),
}) satisfies z.ZodType<ModelOption>;

// SDK ModelInfo 중 쓰는 부분
export type SdkModelInfo = {
  readonly value: string;
  readonly displayName: string;
  readonly description: string;
  readonly resolvedModel?: string;
  readonly supportedEffortLevels?: readonly string[];
  readonly supportsAdaptiveThinking?: boolean;
  readonly supportsFastMode?: boolean;
};

const EFFORT_SET: ReadonlySet<string> = new Set(EFFORTS);

// 모델 ID 파싱 결과
export type ParsedModelId = { readonly family: string; readonly version: string; readonly context1m: boolean };

const MODEL_ID_PATTERN = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/;

/**
 * 모델 ID → 계열·버전 ("claude-opus-5-5[1m]" → Opus 5.5, 1M)
 * @returns 형식이 다르면 null (별칭 "opus" 등)
 */
export const parseModelId = (id: string): ParsedModelId | null => {
  const context1m = /\[1m\]$/i.test(id);
  const match = MODEL_ID_PATTERN.exec(id.replace(/\[[^\]]*\]$/, ""));
  const [, family, major, minor] = match ?? [];
  return family && major
    ? {
        family: family.charAt(0).toUpperCase() + family.slice(1),
        version: minor ? `${major}.${minor}` : major,
        context1m,
      }
    : null;
};

// 버전 비교 ("5.5" > "5")
const versionRank = (version: string): number => {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  return major * 100 + minor;
};

// SDK 모델 정보 → 선택지 (알 수 없는 effort 값은 버림)
export const toModelOptions = (models: readonly SdkModelInfo[]): readonly ModelOption[] => {
  const parsed = models.map((model) => parseModelId(model.resolvedModel ?? model.value));
  const latest = parsed.reduce<Readonly<Record<string, number>>>(
    (acc, info) => (info ? { ...acc, [info.family]: Math.max(acc[info.family] ?? 0, versionRank(info.version)) } : acc),
    {},
  );
  return models.map((model, index) => {
    const info = parsed[index] ?? null;
    return {
      value: model.value,
      label: model.displayName,
      description: model.description,
      resolvedModel: model.resolvedModel ?? null,
      efforts: EFFORTS.filter(
        (effort) => (model.supportedEffortLevels ?? []).includes(effort) && EFFORT_SET.has(effort),
      ),
      adaptiveThinking: model.supportsAdaptiveThinking === true,
      fastMode: model.supportsFastMode === true,
      family: info?.family ?? null,
      version: info?.version ?? null,
      context1m: info?.context1m ?? /\[1m\]$/i.test(model.value),
      isLatest: info ? latest[info.family] === versionRank(info.version) : false,
    };
  });
};

// 표시 이름: 계열 + 버전 ("Opus 5.5"), 파생 실패 시 SDK 표시 이름
export const modelDisplayName = (option: ModelOption): string =>
  option.family && option.version ? `${option.family} ${option.version}` : option.label;

// supportedModels()를 못 받았을 때 (세션 시작 전·오류)
export const FALLBACK_MODELS: readonly ModelOption[] = [
  {
    value: "opus",
    label: "Opus",
    description: "",
    resolvedModel: null,
    efforts: EFFORTS,
    adaptiveThinking: true,
    fastMode: false,
    family: null,
    version: null,
    context1m: false,
    isLatest: false,
  },
  {
    value: "sonnet",
    label: "Sonnet",
    description: "",
    resolvedModel: null,
    efforts: EFFORTS,
    adaptiveThinking: true,
    fastMode: false,
    family: null,
    version: null,
    context1m: false,
    isLatest: false,
  },
  {
    value: "haiku",
    label: "Haiku",
    description: "",
    resolvedModel: null,
    efforts: [],
    adaptiveThinking: false,
    fastMode: false,
    family: null,
    version: null,
    context1m: false,
    isLatest: false,
  },
];

// 컨텍스트 접미어 제거 ("claude-opus-5[1m]" → "claude-opus-5")
const bare = (id: string): string => id.replace(/\[[^\]]*\]$/, "").toLowerCase();

/**
 * 설정 값 → 선택지: 값·해석된 모델 ID가 같으면 그것, 계열 별칭("opus")이면 그 계열
 * 별칭은 값이 별칭으로 시작하는 항목("opus[1m]")을 먼저 (SDK 목록에 "opus" 자체가 없을 수 있음)
 */
export const findModelOption = (options: readonly ModelOption[], model: string): ModelOption | undefined => {
  const target = bare(model);
  const family = options.filter((option) => option.family?.toLowerCase() === target && option.value !== "default");
  return (
    options.find((option) => option.value === model || option.resolvedModel === model) ??
    options.find(
      (option) => bare(option.value) === target || (option.resolvedModel && bare(option.resolvedModel) === target),
    ) ??
    family.find((option) => bare(option.value) === target) ??
    family[0]
  );
};

/**
 * 모델 메뉴에 보일 선택지 (설정에서 숨긴 모델 제외)
 * @param hidden - 숨긴 모델 값 (settings.hiddenModels)
 * @param keep - 현재 선택 값 (숨겼어도 남김)
 * @returns 남는 항목이 없으면 전체 목록
 */
export const visibleModels = (
  options: readonly ModelOption[],
  hidden: readonly string[],
  keep?: string,
): readonly ModelOption[] => {
  const visible = options.filter((option) => !hidden.includes(option.value) || option.value === keep);
  return visible.length > 0 ? visible : options;
};

const optionOf = findModelOption;

// 모델이 지원하는 effort (모르는 모델은 전체 허용)
export const supportedEfforts = (options: readonly ModelOption[], model: string): readonly Effort[] =>
  optionOf(options, model)?.efforts ?? EFFORTS;

/**
 * 모델 범위 밖 effort → 가장 가까운 하위 단계 (목업 12-04)
 * @returns effort 미지원 모델이면 null (옵션에서 빼야 함)
 */
export const clampEffort = (options: readonly ModelOption[], model: string, effort: Effort): Effort | null => {
  const supported = supportedEfforts(options, model);
  const rank = EFFORTS.indexOf(effort);
  const lower = [...supported].reverse().find((candidate) => EFFORTS.indexOf(candidate) <= rank);
  return supported.length === 0 ? null : (lower ?? supported[0] ?? null);
};

// thinking 끔: M0-S4에서 이 계정의 모든 모델이 disabled를 받아들여 모델별 잠금은 두지 않음

/**
 * 사용량이 많을 때 권할 가벼운 모델 (목업 11-06 "Sonnet으로 전환"): 지금이 Opus면 가장 높은 버전의 Sonnet, 아니면 없음
 * @param current - 설정의 모델 값 (별칭·전체 ID)
 */
export const lighterModelOf = (options: readonly ModelOption[], current: string): ModelOption | null => {
  const option = findModelOption(options, current);
  const opus = option?.family?.toLowerCase() === "opus" || bare(current) === "opus";
  const sonnets = options.filter(
    (candidate) => candidate.family?.toLowerCase() === "sonnet" || candidate.value === "sonnet",
  );
  return opus ? (sonnets.find((candidate) => candidate.isLatest) ?? sonnets[0] ?? null) : null;
};
