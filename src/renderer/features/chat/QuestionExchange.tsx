import type { ChatTool } from "../../stores/chat.mts";
import { type AskQuestion, answersFromResult, parseQuestions } from "#shared/domain/question.mts";
import { Icon } from "../../theme/icons.tsx";

// 질문 도구 → 그릴 질문 (형식이 다른 질문뿐이면 빈 배열: 일반 도구 카드로)
export const questionsOf = (entry: ChatTool): readonly AskQuestion[] =>
  entry.tool.kind === "askUserQuestion" ? parseQuestions(entry.tool.input) : [];

// 답이 없을 때 질문 아래 한 줄
const statusOf = (entry: ChatTool): string =>
  entry.declined?.by === "cancelled"
    ? "답하지 않음 · 중단됨"
    : entry.declined || entry.result?.isError
      ? "답하지 않고 건너뜀"
      : // 결과 형식이 달라 답을 못 읽으면 원문 그대로
        (entry.result?.text ?? "답변 대기");

type QuestionExchangeProps = {
  entry: ChatTool;
  questions: readonly AskQuestion[];
};

// 질문에 답한 기록: 직접 쓴 프롬프트(오른쪽 말풍선)와 구분되게 질문과 답을 한 카드로 묶음
export const QuestionExchange: React.FC<QuestionExchangeProps> = ({ entry, questions }) => {
  const answers = entry.result && !entry.result.isError ? answersFromResult(questions, entry.result.text) : {};
  return (
    <section
      data-component="QuestionExchange"
      aria-label="Claude의 질문과 내 답변"
      className="flex flex-col divide-y divide-separator rounded-lg border border-separator bg-surface-raised"
    >
      {questions.map((question) => {
        const answer = answers[question.question];
        return (
          <div key={question.question} className="flex flex-col gap-stack-xs px-inset-card py-3">
            <span className="flex min-w-0 items-center gap-1 text-caption text-fg-tertiary">
              <Icon concept="question" size={12} className="shrink-0 text-accent" />
              <span className="shrink-0 font-semibold text-fg-secondary">Claude의 질문</span>
              {question.header && <span className="truncate">· {question.header}</span>}
            </span>
            <p className="text-chat wrap-anywhere whitespace-pre-wrap text-fg">{question.question}</p>
            {answer ? (
              // 답 길이만큼의 칩: 질문 카드에서 고른 선택지 색 — 다시 누를 버튼처럼 보이지 않게 테두리 없음
              <p className="flex max-w-full items-start gap-2 self-start rounded-md bg-accent-subtle px-4 py-2 text-callout text-fg">
                <Icon concept="checked" size={12} className="mt-1 shrink-0 text-accent" />
                <span className="min-w-0 wrap-anywhere whitespace-pre-wrap">
                  <span className="mr-2 text-caption text-fg-secondary">내 답변</span>
                  <span className="font-medium">{answer}</span>
                </span>
              </p>
            ) : (
              <p className="text-caption text-fg-tertiary">{statusOf(entry)}</p>
            )}
          </div>
        );
      })}
    </section>
  );
};
