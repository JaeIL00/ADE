import { slugOf } from "#shared/domain/workspace-slug.mts";
import { forEachAsync } from "./async-iter.mts";
import type { OneShotQuery } from "./commit-message.mts";
import { withoutApiKey } from "./sdk-adapter.mts";

// 작업 공간 이름 생성 (설계 6.1): 한글 설명이면 Haiku로 짧은 영어 slug. 실패하면 null (Renderer가 시각 이름으로)

// 생성 모델: 짧고 싼 호출
export const SLUG_MODEL = "haiku";

const SLUG_SCHEMA = {
  type: "object",
  properties: { slug: { type: "string", description: "kebab-case English, 2-5 words, lowercase" } },
  required: ["slug"],
  additionalProperties: false,
} as const;

// 프롬프트 (가짜 Host가 알아보는 표지: "작업 공간 브랜치 이름")
export const buildSlugPrompt = (text: string): string =>
  [
    "작업 공간 브랜치 이름을 만들어 주세요.",
    "아래 작업 설명을 2~5단어의 짧은 영어 kebab-case(소문자·숫자·하이픈)로 요약합니다. 예: fix-login-token-expiry",
    "",
    "작업 설명:",
    text.slice(0, 2000),
  ].join("\n");

type SlugDeps = {
  readonly query: OneShotQuery;
  readonly cliPath: () => Promise<string | null>;
  readonly env: Readonly<Record<string, string | undefined>>;
};

/**
 * 설명 → slug (도구 없음·세션 저장 안 함, 커밋 메시지 생성과 같은 일회성 호출)
 * @returns 만들지 못하면 null
 */
export const generateSlug = async (deps: SlugDeps, cwd: string, text: string): Promise<string | null> => {
  const cliPath = await deps.cliPath();
  const stream = deps.query({
    prompt: buildSlugPrompt(text),
    options: {
      cwd,
      model: SLUG_MODEL,
      maxTurns: 3,
      tools: [],
      settingSources: [],
      persistSession: false,
      outputFormat: { type: "json_schema", schema: SLUG_SCHEMA },
      env: withoutApiKey(deps.env),
      ...(cliPath ? { pathToClaudeCodeExecutable: cliPath } : {}),
    },
  });
  const found: { output: unknown } = { output: null };
  await forEachAsync(stream[Symbol.asyncIterator](), (value) => {
    const message = value as { type?: unknown; structured_output?: unknown } | undefined;
    message?.type === "result" && (found.output = message.structured_output);
  }).catch(() => undefined);
  stream.close?.();
  const slug = (found.output as { slug?: unknown } | null)?.slug;
  return typeof slug === "string" ? slugOf(slug) : null;
};
