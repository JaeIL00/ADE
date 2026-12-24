// 커밋 메시지 생성 (M4-05, CM-01~06)

// diff 원문을 그대로 보낼 최대 길이 (CM-05)
export const DIFF_LIMIT = 50_000;

// 구조화 출력 스키마: 필드 설명이 없으면 모델이 제목을 body에 넣음 (M0-S8)
export const COMMIT_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "한 줄 제목만. 예: [feat] 로그인 추가" },
    body: { type: "string", description: "본문. 제목은 넣지 않음. 필요 없으면 빈 문자열" },
  },
  required: ["title", "body"],
  additionalProperties: false,
} as const;

export type CommitMessage = { readonly title: string; readonly body: string };

// 글자 수 표기 (목업 08-17 "5.2만 자"): 1만 이상은 만 단위 소수 한 자리, 그 아래는 천 단위 쉼표
export const charCountText = (count: number): string =>
  count >= 10_000 ? `${(Math.round(count / 1_000) / 10).toString()}만 자` : `${count.toLocaleString("ko-KR")}자`;

// 축약해서 보냈는지 (diff 원문이 한도를 넘음)
export const isSummarized = (diffLength: number, limit = DIFF_LIMIT): boolean => diffLength > limit;

// "diff --git" 단위로 파일 나누기
const splitFiles = (diff: string): readonly string[] =>
  diff
    .split(/(?=^diff --git )/m)
    .map((part) => part.trimEnd())
    .filter(Boolean);

/**
 * 큰 diff 축약 (CM-05): 한도를 넘으면 --stat + 파일마다 앞부분만 (파일 수로 나눈 몫)
 * @param stat - git diff --cached --stat 출력
 */
export const truncateDiff = (diff: string, stat: string, limit = DIFF_LIMIT): string => {
  const files = splitFiles(diff);
  const header = `변경 통계 (diff가 커서 파일별 앞부분만 보냄):\n${stat.trimEnd()}\n`;
  const budget = Math.max(200, Math.floor((limit - header.length) / Math.max(files.length, 1)));
  const clip = (file: string): string => {
    const clipped = file.slice(0, budget);
    const cut = clipped.lastIndexOf("\n");
    const kept = cut > 0 ? clipped.slice(0, cut) : clipped;
    const omitted = file.slice(kept.length).split("\n").length - 1;
    return omitted > 0 ? `${kept}\n… (${omitted}줄 생략)` : kept;
  };
  return diff.length <= limit ? diff : [header, ...files.map(clip)].join("\n");
};

/**
 * 생성 프롬프트: 규칙 + 최근 커밋 예시(CM-03) + diff
 */
export const buildCommitPrompt = (input: {
  readonly diff: string;
  readonly recent: readonly string[];
  readonly rules: string;
}): string =>
  [
    "다음 staged diff의 git 커밋 메시지를 작성하세요.",
    `규칙: 제목 형식은 "${input.rules}". 제목은 72자 이내 한 줄, 본문은 필요할 때만 무엇을·왜 바꿨는지 짧게.`,
    input.recent.length > 0
      ? `이 저장소의 최근 커밋 제목 (형식과 말투를 따르세요):\n${input.recent.map((line) => `- ${line}`).join("\n")}`
      : "",
    `diff:\n${input.diff}`,
  ]
    .filter(Boolean)
    .join("\n\n");

/**
 * 구조화 출력 → 커밋 메시지 (형식이 틀리면 null)
 */
export const parseCommitOutput = (output: unknown): CommitMessage | null => {
  const value = output as { title?: unknown; body?: unknown } | null;
  const title = typeof value?.title === "string" ? value.title.trim().split("\n")[0]?.trim() : "";
  const body = typeof value?.body === "string" ? value.body.trim() : "";
  return title ? { title, body } : null;
};

// 입력창에 채울 텍스트 (제목 + 빈 줄 + 본문)
export const formatCommitMessage = (message: CommitMessage): string =>
  message.body ? `${message.title}\n\n${message.body}` : message.title;

// JSON 문자열 이스케이프 풀기 (조각이 잘려 틀리면 원문 그대로)
const unescapeJson = (escaped: string): string => {
  try {
    return JSON.parse(`"${escaped}"`) as string;
  } catch {
    return escaped;
  }
};

// 덜 온 JSON에서 문자열 필드의 지금까지 값 (닫는 따옴표 전이어도). 끝에 잘린 \uXX는 버림
const partialField = (json: string, key: keyof CommitMessage): string =>
  unescapeJson(
    (new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`).exec(json)?.[1] ?? "").replace(/\\u[0-9a-fA-F]{0,3}$/, ""),
  );

/**
 * 스트리밍 중인 구조화 출력(JSON 조각 누적) → 입력창에 보여 줄 지금까지의 텍스트 (DS 11.13)
 */
export const partialCommitText = (json: string): string =>
  formatCommitMessage({ title: partialField(json, "title"), body: partialField(json, "body") });
