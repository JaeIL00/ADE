import { forEachAsync } from "./async-iter.mts";
import type { OneShotQuery } from "./commit-message.mts";
import { withoutApiKey } from "./sdk-adapter.mts";

// 리뷰 스킬 모델 제안 (R3, 리뷰 계획 "모델 제안"): 바뀐 파일과 설치된 스킬 설명으로 더 볼 만한 리뷰를 고름
// 규칙이 고른 스킬은 그대로 두고, 제안은 더하기만 함 (등급·병합 여부를 바꾸지 않음)

export const SUGGEST_MODEL = "haiku";
const MAX_SUGGESTED = 2;

const SUGGEST_SCHEMA = {
  type: "object",
  properties: {
    suggested: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          reason: { type: "string", description: "한국어 한 문장, 20자 안팎" },
        },
        required: ["name", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["suggested"],
  additionalProperties: false,
} as const;

export type SkillInfo = { readonly name: string; readonly description: string };
export type SuggestedSkill = { readonly name: string; readonly reason: string };

// 프롬프트 (가짜 Host가 알아보는 표지: 첫 줄)
export const SUGGEST_TITLE = "리뷰 스킬 제안";
export const buildSuggestPrompt = (changed: readonly string[], skills: readonly SkillInfo[], chosen: readonly string[]) =>
  [
    SUGGEST_TITLE,
    `이 변경을 리뷰할 때 이미 고른 스킬(${chosen.join(", ") || "없음"}) 말고 더 돌릴 만한 리뷰 스킬을 아래 목록에서 0~${MAX_SUGGESTED}개 고르세요.`,
    "리뷰·검사와 상관없는 스킬은 고르지 마세요. 맞는 게 없으면 빈 배열.",
    "",
    "바뀐 파일:",
    ...changed.slice(0, 200).map((path) => `- ${path}`),
    "",
    "스킬:",
    ...skills.slice(0, 60).map((skill) => `- ${skill.name}: ${skill.description.replace(/\s+/g, " ").slice(0, 200)}`),
  ].join("\n");

/**
 * @returns 목록에 있는 이름만, 이미 고른 것은 빼고, 최대 2개 (실패하면 빈 목록)
 */
export const filterSuggested = (
  output: unknown,
  skills: readonly SkillInfo[],
  chosen: readonly string[],
): readonly SuggestedSkill[] => {
  const raw = (output as { suggested?: unknown } | null)?.suggested;
  return Array.isArray(raw)
    ? raw
        .flatMap((item: unknown) => {
          const value = item as { name?: unknown; reason?: unknown } | null;
          return typeof value?.name === "string" && typeof value.reason === "string"
            ? [{ name: value.name.trim().replace(/^\//, ""), reason: value.reason.trim().slice(0, 80) }]
            : [];
        })
        .filter((item) => skills.some((skill) => skill.name === item.name) && !chosen.includes(item.name))
        .filter((item, index, all) => all.findIndex((other) => other.name === item.name) === index)
        .slice(0, MAX_SUGGESTED)
    : [];
};

type SuggestDeps = {
  readonly query: OneShotQuery;
  readonly cliPath: () => Promise<string | null>;
  readonly env: Readonly<Record<string, string | undefined>>;
};

/**
 * 일회성 호출 (도구 없음·세션 저장 안 함, 작업 공간 이름 생성과 같은 방식)
 */
export const suggestReviewSkills = async (
  deps: SuggestDeps,
  input: {
    readonly cwd: string;
    readonly changed: readonly string[];
    readonly skills: readonly SkillInfo[];
    readonly chosen: readonly string[];
  },
): Promise<readonly SuggestedSkill[]> => {
  const candidates = input.skills.filter((skill) => !input.chosen.includes(skill.name));
  const cliPath = candidates.length > 0 ? await deps.cliPath() : null;
  const stream =
    candidates.length > 0
      ? deps.query({
          prompt: buildSuggestPrompt(input.changed, candidates, input.chosen),
          options: {
            cwd: input.cwd,
            model: SUGGEST_MODEL,
            maxTurns: 3,
            tools: [],
            settingSources: [],
            persistSession: false,
            outputFormat: { type: "json_schema", schema: SUGGEST_SCHEMA },
            env: withoutApiKey(deps.env),
            ...(cliPath ? { pathToClaudeCodeExecutable: cliPath } : {}),
          },
        })
      : null;
  const found: { output: unknown } = { output: null };
  stream &&
    (await forEachAsync(stream[Symbol.asyncIterator](), (value) => {
      const message = value as { type?: unknown; structured_output?: unknown } | undefined;
      message?.type === "result" && (found.output = message.structured_output);
    }).catch(() => undefined));
  stream?.close?.();
  return filterSuggested(found.output, candidates, input.chosen);
};
