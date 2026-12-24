import { forEachAsync } from "./async-iter.mts";
import type { OneShotQuery } from "./commit-message.mts";
import { withoutApiKey } from "./sdk-adapter.mts";

// 작업 계획 단계 초안: 목표 한 줄로 단계·확정 사항 초안을 받음 (실패하면 빈 초안, 사람이 직접 씀)

export const DRAFT_MODEL = "haiku";
const MAX_STEPS = 7;
const MAX_DECISIONS = 10;

export type PlanDraft = { readonly steps: readonly string[]; readonly decisions: readonly string[] };
const DRAFT_SCHEMA = {
  type: "object",
  properties: {
    steps: { type: "array", items: { type: "string" } },
    decisions: { type: "array", items: { type: "string" } },
  },
  required: ["steps", "decisions"],
  additionalProperties: false,
} as const;

const EMPTY: PlanDraft = { steps: [], decisions: [] };

export const buildDraftPrompt = (goal: string): string =>
  [
    "작업 계획 초안",
    `목표: ${goal}`,
    "",
    "이 목표를 이루기 위해 사용자가 하나씩 확인할 수 있는 단계 3~7개를 순서대로, 각 80자 이내로 적으세요.",
    "그리고 작업 내내 지켜야 할 확정 사항(규칙·제약) 0~5개를 각 200자 이내로 적으세요.",
    "코드를 바꾸거나 도구를 쓰지 말고, 아래 JSON 한 블록만 답하세요.",
    '{"steps":["..."],"decisions":["..."]}',
  ].join("\n");

// 문자열 배열을 다듬음: 공백 제거, 빈 값 버림, 길이·개수 자름
const clean = (raw: unknown, max: number, len: number): readonly string[] =>
  Array.isArray(raw)
    ? raw
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim().slice(0, len))
        .filter((item) => item.length > 0)
        .slice(0, max)
    : [];

// 객체 → 초안 (배열이 아니면 빈 초안)
const toDraft = (value: unknown): PlanDraft => {
  const parsed = value as { steps?: unknown; decisions?: unknown } | null;
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? { steps: clean(parsed.steps, MAX_STEPS, 80), decisions: clean(parsed.decisions, MAX_DECISIONS, 200) }
    : EMPTY;
};

/**
 * @returns 단계·확정 사항 (생 JSON 또는 ```json 블록, 틀리면 빈 초안)
 */
export const parseDraft = (text: string): PlanDraft => {
  const body = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1] ?? text;
  const parsed = (() => {
    try {
      return JSON.parse(body.trim()) as unknown;
    } catch {
      return null;
    }
  })();
  return toDraft(parsed);
};

type DraftDeps = {
  readonly query: OneShotQuery;
  readonly cliPath?: () => Promise<string | null>;
  readonly env?: Readonly<Record<string, string | undefined>>;
};

/**
 * 일회성 호출 (도구 없음·세션 저장 안 함). 어떤 실패도 던지지 않고 빈 초안
 */
export const draftPlan = async (
  input: { readonly cwd: string; readonly goal: string },
  deps: DraftDeps,
): Promise<PlanDraft> => {
  const holder: { stream: ReturnType<OneShotQuery> | null } = { stream: null };
  try {
    const cliPath = (await deps.cliPath?.()) ?? null;
    holder.stream = deps.query({
      prompt: buildDraftPrompt(input.goal),
      options: {
        cwd: input.cwd,
        model: DRAFT_MODEL,
        maxTurns: 3,
        tools: [],
        settingSources: [],
        persistSession: false,
        outputFormat: { type: "json_schema", schema: DRAFT_SCHEMA },
        env: withoutApiKey(deps.env ?? {}),
        ...(cliPath ? { pathToClaudeCodeExecutable: cliPath } : {}),
      },
    });
    const found: { structured: unknown; text: string } = { structured: null, text: "" };
    await forEachAsync(holder.stream[Symbol.asyncIterator](), (value) => {
      const message = value as { type?: unknown; result?: unknown; structured_output?: unknown } | undefined;
      message?.type === "result" && (found.structured = message.structured_output ?? null);
      message?.type === "result" && typeof message.result === "string" && (found.text = message.result);
    });
    // 구조화 출력이 없으면 텍스트에서 JSON을 찾음
    return found.structured ? toDraft(found.structured) : parseDraft(found.text);
  } catch {
    return EMPTY;
  } finally {
    holder.stream?.close?.();
  }
};
