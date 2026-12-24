// AskUserQuestion 질문 (헤드리스: canUseTool에서 updatedInput.answers로 답을 돌려줌, M0-S15)
export type QuestionOption = {
  readonly label: string;
  readonly description: string;
  // 선택지 미리보기 (마크다운, CLI 기본 형식)
  readonly preview: string | null;
};

export type AskQuestion = {
  readonly question: string;
  readonly header: string;
  readonly multiSelect: boolean;
  readonly options: readonly QuestionOption[];
};

// 질문 하나에 대한 사용자 선택: 고른 선택지 + 직접 입력(기타)
export type QuestionSelection = {
  readonly labels: readonly string[];
  readonly other: string;
};

// SDK로 돌려줄 답 (질문 문장 → 답, 여러 개면 쉼표로 이음)
export type QuestionAnswer = {
  readonly answers: Readonly<Record<string, string>>;
  readonly annotations?: Readonly<Record<string, { readonly notes?: string }>> | undefined;
};

type Json = Readonly<Record<string, unknown>>;

const obj = (value: unknown): Json => (value && typeof value === "object" ? (value as Json) : {});
const str = (value: unknown): string => (typeof value === "string" ? value : "");

const optionOf = (value: unknown): readonly QuestionOption[] => {
  const option = obj(value);
  const label = str(option["label"]).trim();
  return label
    ? [
        {
          label,
          description: str(option["description"]),
          preview: typeof option["preview"] === "string" && option["preview"] !== "" ? option["preview"] : null,
        },
      ]
    : [];
};

/**
 * AskUserQuestion 입력 → 질문 목록 (형식이 다른 질문은 버림)
 * @returns 그릴 수 있는 질문이 없으면 빈 배열 (일반 승인으로 처리)
 */
export const parseQuestions = (input: Json): readonly AskQuestion[] =>
  (Array.isArray(input["questions"]) ? (input["questions"] as unknown[]) : []).flatMap((value) => {
    const item = obj(value);
    const question = str(item["question"]).trim();
    const options = (Array.isArray(item["options"]) ? (item["options"] as unknown[]) : []).flatMap(optionOf);
    return question && options.length > 0
      ? [{ question, header: str(item["header"]), multiSelect: item["multiSelect"] === true, options }]
      : [];
  });

export const emptySelection: QuestionSelection = { labels: [], other: "" };

// 선택지 누르기: 하나만 고르는 질문은 바꾸고 직접 입력을 비움, 여러 개는 켜고 끔
export const toggleOption = (question: AskQuestion, selection: QuestionSelection, label: string): QuestionSelection =>
  question.multiSelect
    ? {
        ...selection,
        labels: selection.labels.includes(label)
          ? selection.labels.filter((item) => item !== label)
          : [...selection.labels, label],
      }
    : { labels: [label], other: "" };

// 숫자키로 고를 수 있는 선택지 수 (CLI 질문처럼 1~9)
export const OPTION_KEY_MAX = 9;

/**
 * 숫자키 → 선택지 위치 (목업 05-07 "숫자키 1~4로 선택")
 * @returns 숫자가 아니거나 선택지 범위 밖이면 null
 */
export const optionIndexOfKey = (key: string, count: number): number | null => {
  const digit = /^[1-9]$/.test(key) ? Number(key) - 1 : null;
  return digit !== null && digit < Math.min(count, OPTION_KEY_MAX) ? digit : null;
};

// 직접 입력: 하나만 고르는 질문이면 선택지를 해제
export const typeOther = (question: AskQuestion, selection: QuestionSelection, text: string): QuestionSelection => ({
  labels: question.multiSelect || text.trim() === "" ? selection.labels : [],
  other: text,
});

// 질문 하나의 답 문자열 (선택 순서는 선택지 순서로)
export const answerOf = (question: AskQuestion, selection: QuestionSelection): string =>
  [
    ...question.options.filter((option) => selection.labels.includes(option.label)).map((option) => option.label),
    ...(selection.other.trim() ? [selection.other.trim()] : []),
  ].join(", ");

// 모든 질문에 답했는지
export const isComplete = (questions: readonly AskQuestion[], selections: readonly QuestionSelection[]): boolean =>
  questions.every((question, index) => answerOf(question, selections[index] ?? emptySelection) !== "");

/**
 * 선택 → SDK 답 (질문 문장이 키)
 * @param notes - 질문별 메모 (비어 있으면 annotations 생략)
 */
export const toAnswer = (
  questions: readonly AskQuestion[],
  selections: readonly QuestionSelection[],
  notes: readonly string[] = [],
): QuestionAnswer => {
  const annotations = Object.fromEntries(
    questions.flatMap((question, index) => {
      const note = notes[index]?.trim() ?? "";
      return note ? [[question.question, { notes: note }] as const] : [];
    }),
  );
  return {
    answers: Object.fromEntries(
      questions.map((question, index) => [question.question, answerOf(question, selections[index] ?? emptySelection)]),
    ),
    ...(Object.keys(annotations).length > 0 ? { annotations } : {}),
  };
};

// 건너뛰면 Claude에게 보내는 거부 사유
export const SKIPPED_MESSAGE = "사용자가 질문에 답하지 않고 건너뛰었습니다. 질문 없이 진행할 수 있는 방법을 택하세요.";

// 질문 여러 개는 한 번에 하나씩 (집중·구분): 지금 단계에서 주 버튼이 할 일
export type StepAction =
  // 지금 질문에 아직 답하지 않음
  | { readonly kind: "blocked" }
  | { readonly kind: "next"; readonly to: number }
  // 마지막 질문인데 앞에 답하지 않은 질문이 있음
  | { readonly kind: "goto"; readonly to: number }
  | { readonly kind: "submit" };

/**
 * 단계별 주 버튼 동작
 * @param step - 지금 보이는 질문 index
 */
export const stepAction = (
  questions: readonly AskQuestion[],
  selections: readonly QuestionSelection[],
  step: number,
): StepAction => {
  const answered = (index: number): boolean =>
    answerOf(
      questions[index] ?? { question: "", header: "", multiSelect: false, options: [] },
      selections[index] ?? emptySelection,
    ) !== "";
  const missing = questions.findIndex((_, index) => !answered(index));
  return !answered(step)
    ? { kind: "blocked" }
    : step < questions.length - 1
      ? { kind: "next", to: step + 1 }
      : missing >= 0
        ? { kind: "goto", to: missing }
        : { kind: "submit" };
};

/**
 * 도구 결과 문장 → 질문별 답 (CLI 형식: `..."질문"="답", "질문"="답". ...`)
 * shortcut: 답 안에 `", "`·`". `가 있으면 그 앞에서 잘림 — 잦아지면 SDK tool_use_result.answers를 결과에 실어 쓰기
 * @returns 찾지 못한 질문은 빠짐
 */
export const answersFromResult = (questions: readonly AskQuestion[], text: string): Readonly<Record<string, string>> =>
  Object.fromEntries(
    questions.flatMap((question) => {
      const marker = `"${question.question}"="`;
      const start = text.indexOf(marker);
      const rest = start >= 0 ? text.slice(start + marker.length) : "";
      const end = start >= 0 ? rest.search(/"(?:, "|\.\s|\.?$)/) : -1;
      return end >= 0 ? [[question.question, rest.slice(0, end)] as const] : [];
    }),
  );
