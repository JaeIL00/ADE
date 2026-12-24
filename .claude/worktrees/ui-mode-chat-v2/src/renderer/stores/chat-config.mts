import { createChatScoped } from "./scope.mts";
import { EFFORTS, type Effort, type PermissionMode } from "#shared/domain/agent.mts";
import type { PonytailLevel } from "#shared/domain/ponytail.mts";
import {
  FALLBACK_MODELS,
  type ModelOption,
  clampEffort,
  findModelOption,
  modelDisplayName,
} from "#shared/domain/models.mts";

export type ChatSettings = {
  readonly model: string;
  // effort 미지원 모델이면 null
  readonly effort: Effort | null;
  readonly thinking: boolean;
  readonly permissionMode: PermissionMode;
};

// ⇧Tab 순환 순서 (전체 허용은 확인 대화상자를 거쳐야 하므로 제외, CF-05)
export const PERMISSION_CYCLE: readonly PermissionMode[] = ["default", "acceptEdits", "plan", "auto"];

export const nextPermissionMode = (mode: PermissionMode): PermissionMode => {
  const index = PERMISSION_CYCLE.indexOf(mode);
  return PERMISSION_CYCLE[(index + 1) % PERMISSION_CYCLE.length] ?? "default";
};

// 모델을 바꾸면 effort를 새 모델 범위로 맞춤 (목업 12-04)
export const withModel = (settings: ChatSettings, models: readonly ModelOption[], model: string): ChatSettings => ({
  ...settings,
  model,
  effort: clampEffort(models, model, settings.effort ?? "high"),
});

/**
 * 모델을 바꿨을 때 알릴 말 (목업 07-09b 토스트): 응답 중이면 지금 턴은 이전 모델로 끝나고 다음 턴부터 적용,
 * 새 모델이 지금 effort를 지원하지 않아 낮췄으면 그 사실도 (조용히 바뀌지 않게). 알릴 것이 없으면 null
 * (모델 이름 뒤 조사는 이름마다 달라 문장 구조로 피함)
 */
export const modelChangeNotice = (
  before: ChatSettings,
  after: ChatSettings,
  running: boolean,
  models: readonly ModelOption[],
): { readonly title: string; readonly description: string } | null => {
  const name = (option: ModelOption | undefined, value: string): string => (option ? modelDisplayName(option) : value);
  const next = name(findModelOption(models, after.model), after.model);
  const previous = name(findModelOption(models, before.model), before.model);
  const lowered =
    before.effort && after.effort && before.effort !== after.effort
      ? `${before.effort} effort를 지원하지 않는 모델이라 ${after.effort}로 낮췄습니다.`
      : null;
  return before.model === after.model
    ? null
    : running
      ? {
          title: `다음 턴부터 ${next}`,
          description: [`지금 응답은 이전 모델(${previous})로 끝까지 진행합니다.`, lowered].filter(Boolean).join(" "),
        }
      : lowered
        ? { title: `모델: ${next}`, description: lowered }
        : null;
};

/**
 * 설정이 바뀌며 달라진 effort (직접 고르거나 모델 범위에 맞춰 낮아짐): 대화 중이면 CLI에도 적용
 * @returns 그대로이거나 effort를 쓰지 않는 모델이면 null
 */
export const effortChangeOf = (before: ChatSettings, after: ChatSettings): Effort | null =>
  after.effort !== before.effort ? after.effort : null;

type ChatConfigStore = {
  readonly settings: ChatSettings;
  readonly models: readonly ModelOption[];
  // 모델 메뉴에서 숨길 모델 값 (설정 > Claude Code)
  readonly hiddenModels: readonly string[];
  readonly setHiddenModels: (hidden: readonly string[]) => void;
  // 대화 중에 바꾸면 다음 대화부터 적용되는 항목 (thinking)
  readonly pendingRestart: boolean;
  readonly load: (settings: ChatSettings) => void;
  readonly setModels: (models: readonly ModelOption[]) => void;
  readonly update: (patch: Partial<ChatSettings>, running: boolean) => void;
  readonly markStarted: () => void;
  // ponytail (PT-07·08): 이 탭에서 고른 레벨(없으면 기본 레벨) · 대화 중 보낸 `/ponytail <레벨>`의 훅 확인 대기
  readonly ponytail: PonytailLevel | null;
  readonly ponytailPending: PonytailLevel | null;
  readonly setPonytail: (patch: {
    readonly ponytail?: PonytailLevel;
    readonly ponytailPending?: PonytailLevel | null;
  }) => void;
};

export const useChatConfigStore = createChatScoped<ChatConfigStore>()((set) => ({
  settings: { model: "opus", effort: "high", thinking: true, permissionMode: "default" },
  models: FALLBACK_MODELS,
  hiddenModels: [],
  setHiddenModels: (hiddenModels) => set({ hiddenModels }),
  pendingRestart: false,
  load: (settings) => set((state) => ({ settings: withModel(settings, state.models, settings.model) })),
  setModels: (models) =>
    set((state) => ({
      models: models.length > 0 ? models : FALLBACK_MODELS,
      settings: withModel(state.settings, models.length > 0 ? models : FALLBACK_MODELS, state.settings.model),
    })),
  update: (patch, running) =>
    set((state) => {
      const merged = { ...state.settings, ...patch };
      const settings = patch.model ? withModel(merged, state.models, patch.model) : merged;
      const restartNeeded = running && patch.thinking !== undefined;
      return { settings, pendingRestart: state.pendingRestart || restartNeeded };
    }),
  markStarted: () => set({ pendingRestart: false }),
  ponytail: null,
  ponytailPending: null,
  setPonytail: (patch) => set(patch),
}));

// effort 단계의 뜻 (목업 07-10): 고르기 전에 무엇이 달라지는지
const EFFORT_DESCRIPTION: Readonly<Record<Effort, string>> = {
  low: "빠른 응답, 간단한 수정",
  medium: "대부분의 작업에 적합",
  high: "더 깊이 검토하고 검증합니다",
  xhigh: "어려운 문제를 더 오래 생각합니다",
  max: "가장 깊게 생각합니다 · 한도를 많이 씁니다",
};

/**
 * effort 메뉴 항목 (목업 07-10): 단계마다 뜻, 지금 모델이 지원하지 않는 단계는 비활성 + 이유
 * 이유는 "Sonnet 5에서는 지원하지 않습니다" — 모델 이름 뒤 은/는이 이름마다 달라 조사가 바뀌지 않는 말로
 * @param supported - 모델 조회 결과의 지원 단계 (하드코딩하지 않음)
 */
export const effortOptionsOf = (
  supported: readonly Effort[],
  modelName: string,
): readonly {
  readonly value: Effort;
  readonly label: string;
  readonly description: string;
  readonly disabled: boolean;
}[] =>
  EFFORTS.map((effort) => ({
    value: effort,
    label: effort,
    disabled: !supported.includes(effort),
    description: supported.includes(effort) ? EFFORT_DESCRIPTION[effort] : `${modelName}에서는 지원하지 않습니다`,
  }));
