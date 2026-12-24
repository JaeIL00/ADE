import { useEffect, useRef, useState } from "react";
import { useChatScope } from "../../stores/scope.mts";
import { onChatEvent } from "../../ipc/main-events.mts";
import {
  type AskQuestion,
  type QuestionAnswer,
  type QuestionSelection,
  type StepAction,
  OPTION_KEY_MAX,
  answerOf,
  emptySelection,
  optionIndexOfKey,
  stepAction,
  toAnswer,
  toggleOption,
  typeOther,
} from "#shared/domain/question.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { cn } from "../../lib/cn.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { isChord } from "../../lib/keys.mts";
import { useFocusFallbackOnEnd } from "../../lib/focus-fallback.mts";
import { requestComposerFocus } from "../../stores/composer-focus.mts";
import { focusIsInChat } from "./chat-focus.mts";
import { PendingHint } from "./PendingHint.tsx";
import type { ChatQuestion } from "../../stores/chat.mts";
import { Icon } from "../../theme/icons.tsx";
import { Markdown } from "./Markdown.tsx";

// 답한 뒤 한 줄 요약
const DECIDED: Readonly<Record<Exclude<ChatQuestion["status"], "pending">, string>> = {
  answered: "답함",
  skipped: "건너뜀",
  cancelled: "중단됨",
};

// 선택 표시: 하나만 고르면 원, 여러 개면 네모
const Indicator: React.FC<{ readonly multi: boolean; readonly checked: boolean }> = ({ multi, checked }) => (
  <span
    aria-hidden
    className={cn(
      "mt-1 flex size-6 shrink-0 items-center justify-center border",
      multi ? "rounded-xs" : "rounded-full",
      checked ? "border-accent-fill bg-accent-fill text-on-accent" : "border-separator-strong bg-surface",
    )}
  >
    {checked && (multi ? <Icon concept="checked" size={12} /> : <span className="size-3 rounded-full bg-surface" />)}
  </span>
);

type QuestionBlockProps = {
  readonly question: AskQuestion;
  readonly index: number;
  readonly selection: QuestionSelection;
  readonly onChange: (selection: QuestionSelection) => void;
  readonly onSubmit: () => void;
  readonly autoFocus: boolean;
  // 단계 칩이 머리글을 보여주면 질문 줄에서는 뺌 (같은 글자 두 번)
  readonly showHeader: boolean;
};

// 질문 하나: 머리글 배지 + 질문 + 선택지 + 미리보기 + 직접 입력 (CLI처럼 "기타"는 항상 제공)
const QuestionBlock: React.FC<QuestionBlockProps> = ({
  question,
  index,
  selection,
  onChange,
  onSubmit,
  autoFocus,
  showHeader,
}) => {
  const firstRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    autoFocus && focusIsInChat() && firstRef.current?.focus();
  }, [autoFocus]);
  // 미리보기: 마지막으로 고른 선택지 (포커스를 따라가면 누르는 순간 카드 높이가 바뀌어 클릭이 빗나감)
  const previewLabel = selection.labels.at(-1) ?? null;
  const preview = question.options.find((option) => option.label === previewLabel)?.preview ?? null;
  const groupId = `question-${index}`;
  return (
    <div data-component="QuestionBlock" className="flex flex-col gap-stack-xs">
      {/* 질문 문장은 스크롤해도 위에 붙어 있음 (선택지·미리보기가 길어도 무엇에 답하는지 보이게) */}
      <p
        id={groupId}
        className="sticky top-0 z-10 -mx-inset-card flex items-center gap-2 bg-surface-raised px-inset-card py-1 text-callout font-semibold text-fg"
      >
        {showHeader && question.header && <Badge tone="neutral">{question.header}</Badge>}
        <span className="min-w-0">{question.question}</span>
      </p>
      {/* 라디오·체크 모양만으로는 몇 개를 고르는지 놓치기 쉬움 (목업 05-07 "하나만 선택") */}
      <p data-component="QuestionSelectHint" className="text-caption text-fg-tertiary">
        {question.multiSelect ? "여러 개 선택" : "하나만 선택"}
      </p>
      <div
        role={question.multiSelect ? "group" : "radiogroup"}
        aria-labelledby={groupId}
        className="flex flex-col gap-1"
        // 숫자키로 고름 (CLI 질문과 같은 손버릇, 목업 05-07) — 직접 입력 칸 안에서는 글자로
        onKeyDown={(event) => {
          const target = optionIndexOfKey(event.key, question.options.length);
          const option = target === null ? undefined : question.options[target];
          const plain = !event.metaKey && !event.ctrlKey && !event.altKey;
          option && plain && event.preventDefault();
          option && plain && onChange(toggleOption(question, selection, option.label));
          option &&
            plain &&
            event.currentTarget.querySelectorAll<HTMLElement>("[role=radio], [role=checkbox]")[target ?? 0]?.focus();
        }}
      >
        {question.options.map((option, optionIndex) => {
          const checked = selection.labels.includes(option.label);
          return (
            <button
              key={option.label}
              ref={optionIndex === 0 ? firstRef : undefined}
              type="button"
              role={question.multiSelect ? "checkbox" : "radio"}
              aria-checked={checked}
              {...(optionIndex < OPTION_KEY_MAX ? { "aria-keyshortcuts": String(optionIndex + 1) } : {})}
              onClick={() => onChange(toggleOption(question, selection, option.label))}
              className={cn(
                "flex w-full items-start gap-2 rounded-md border px-inset-card py-2 text-left transition-colors",
                "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                checked ? "border-accent bg-accent-subtle" : "border-separator hover:bg-hover",
              )}
            >
              <Indicator multi={question.multiSelect} checked={checked} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-callout font-medium text-fg">{option.label}</span>
                {option.description && <span className="text-caption text-fg-secondary">{option.description}</span>}
              </span>
              {/* 누를 숫자 (목업 05-07 오른쪽 키캡) — 읽기 프로그램에는 aria-keyshortcuts로 */}
              {optionIndex < OPTION_KEY_MAX && (
                <kbd aria-hidden className="shrink-0 self-center text-caption-2 text-fg-tertiary numeric">
                  {optionIndex + 1}
                </kbd>
              )}
            </button>
          );
        })}
      </div>
      {/* 고른 선택지의 미리보기는 선택지 바로 아래 (CLI처럼 선택지 옆에). "직접 입력"은 선택지에 없을 때의 대안이라 맨 끝 */}
      {preview && previewLabel && (
        <div
          data-component="QuestionPreview"
          role="region"
          aria-label={`${previewLabel} 미리보기`}
          className="max-h-(--output-max-h) overflow-auto rounded-md border border-separator bg-surface-sunken px-inset-card"
        >
          <Markdown text={preview} />
        </div>
      )}
      <input
        aria-label={`${question.header || "질문"} 직접 입력`}
        value={selection.other}
        placeholder="직접 입력 (선택지에 없으면)"
        onChange={(event) => onChange(typeOther(question, selection, event.target.value))}
        onKeyDown={(event) => {
          // 카드의 ⌘⏎(다음·보내기)로 번지면 한 번에 두 단계가 넘어감
          event.stopPropagation();
          const submit =
            (isChord(event, "Enter") || isChord(event, "CmdOrCtrl+Enter")) && !event.nativeEvent.isComposing;
          submit && event.preventDefault();
          submit && onSubmit();
        }}
        className={cn(
          "h-control-md rounded-md border bg-surface px-4 text-body text-fg outline-none placeholder:text-fg-tertiary",
          "focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-solid",
          selection.other.trim() ? "border-accent" : "border-separator",
        )}
      />
    </div>
  );
};

type QuestionCardProps = {
  readonly question: ChatQuestion;
  // null이면 건너뛰기
  readonly onAnswer: (answer: QuestionAnswer | null) => void;
  // 가장 오래된 대기 질문만 포커스를 받음
  readonly active: boolean;
};

// 단계 표시: 질문마다 머리글 칩 (지금 질문 강조, 답한 질문 체크). 눌러서 오갈 수 있음
const StepChips: React.FC<{
  readonly questions: readonly AskQuestion[];
  readonly selections: readonly QuestionSelection[];
  readonly step: number;
  readonly onGo: (step: number) => void;
}> = ({ questions, selections, step, onGo }) => (
  <ol aria-label="질문 단계" className="flex min-w-0 items-center gap-1">
    {questions.map((item, index) => {
      const current = index === step;
      const done = answerOf(item, selections[index] ?? emptySelection) !== "";
      return (
        <li key={item.question} className="min-w-0">
          <button
            type="button"
            aria-current={current ? "step" : undefined}
            aria-label={`질문 ${index + 1}${done ? " (답함)" : ""}: ${item.header || item.question}`}
            onClick={() => onGo(index)}
            className={cn(
              "flex h-control-sm max-w-(--question-chip-max-w) items-center gap-1 rounded-full px-4 text-caption transition-colors",
              "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
              current ? "bg-accent-subtle text-accent" : "text-fg-secondary hover:bg-hover hover:text-fg",
            )}
          >
            {done && !current ? (
              <Icon concept="checked" size={12} className="shrink-0 text-success" />
            ) : (
              <span className="shrink-0 numeric">{index + 1}</span>
            )}
            <span className="truncate">{item.header || `질문 ${index + 1}`}</span>
          </button>
        </li>
      );
    })}
  </ol>
);

// 주 버튼 글자: 마지막 질문이면 답하기 전에도 "답변 보내기"
const actionLabel = (action: StepAction, last: boolean): string =>
  action.kind === "goto"
    ? "남은 질문으로"
    : action.kind === "submit" || (action.kind === "blocked" && last)
      ? "답변 보내기"
      : "다음";

/**
 * 질문 카드 (AskUserQuestion, M0-S15): 승인 카드처럼 입력창 위에 고정
 * 질문이 여러 개면 한 번에 하나씩 (단계 칩·이전/다음), 마지막에 모두 보냄. ⌘⏎ 다음·보내기
 */
export const QuestionCard: React.FC<QuestionCardProps> = ({ question, onAnswer, active }) => {
  const [selections, setSelections] = useState<readonly QuestionSelection[]>(() =>
    question.questions.map(() => emptySelection),
  );
  const [step, setStep] = useState(0);
  // 단계를 옮기면 새 질문 첫 선택지로 포커스 (처음 나타날 때는 active일 때만)
  const [moved, setMoved] = useState(false);
  const total = question.questions.length;
  const current = question.questions[step];
  const action = stepAction(question.questions, selections, step);
  // 답하거나 건너뛰면 카드가 접힘: 포커스가 사라지지 않게 입력창으로
  useFocusFallbackOnEnd(question.status === "pending", requestComposerFocus);
  // ⌘⇧A: 다른 곳에서 작업하다 질문으로 (현재 단계 첫 선택지)
  const cardRef = useRef<HTMLElement>(null);
  const pending = question.status === "pending";
  const scope = useChatScope();
  useEffect(
    () =>
      active && pending && hasAdeBridge()
        ? onChatEvent(scope, (event) => {
            event.type === "menu.command" &&
              event.command === "chat.focusPending" &&
              cardRef.current?.querySelector<HTMLElement>("[role=radio], [role=checkbox]")?.focus();
          })
        : undefined,
    [active, pending, scope],
  );
  const go = (to: number): void => {
    setStep(to);
    setMoved(true);
  };
  const advance = (): void => {
    action.kind === "submit" && onAnswer(toAnswer(question.questions, selections));
    (action.kind === "next" || action.kind === "goto") && go(action.to);
  };
  return question.status === "pending" ? (
    <section
      ref={cardRef}
      data-component="QuestionCard"
      data-step={step + 1}
      role="group"
      aria-label={total > 1 ? `Claude의 질문 ${step + 1}/${total}` : "Claude의 질문"}
      onKeyDown={(event) => {
        const send = isChord(event, "CmdOrCtrl+Enter");
        send && event.preventDefault();
        send && advance();
      }}
      className="group flex flex-col gap-stack-sm rounded-composer border border-separator-strong bg-surface-raised py-inset-card elevation-md"
    >
      <div className="flex min-w-0 items-center gap-2 px-inset-card text-callout">
        <Icon concept="question" size={12} className="shrink-0 text-accent" />
        <span className="shrink-0 font-semibold text-fg">Claude의 질문</span>
        {/* 단계 칩과 섞여 보이지 않게 구분선으로 떨어뜨림 */}
        {active && <PendingHint className={cn("order-last ml-auto", total > 1 && "border-l border-separator pl-2")} />}
        {total > 1 && (
          <>
            <span className="shrink-0 text-caption text-fg-secondary numeric">
              {step + 1}/{total}
            </span>
            <span className="flex-1" />
            <StepChips questions={question.questions} selections={selections} step={step} onGo={go} />
          </>
        )}
      </div>
      <div className="flex max-h-(--question-max-h) flex-col overflow-y-auto px-inset-card">
        {current && (
          <QuestionBlock
            // 단계가 바뀌면 새로 그려 미리보기·포커스를 그 질문 기준으로
            key={step}
            question={current}
            index={step}
            selection={selections[step] ?? emptySelection}
            onChange={(next) => setSelections((all) => all.with(step, next))}
            onSubmit={advance}
            autoFocus={moved || active}
            showHeader={total === 1}
          />
        )}
      </div>
      <div className="flex items-center gap-2 px-inset-card">
        <Button variant="plain" className="-ml-4" onClick={() => onAnswer(null)}>
          {total > 1 ? "모두 건너뛰기" : "건너뛰기"}
        </Button>
        <span className="flex-1" />
        {step > 0 && (
          <Button variant="secondary" onClick={() => go(step - 1)}>
            이전
          </Button>
        )}
        {action.kind === "blocked" ? (
          // 비활성 이유는 툴팁으로 (DS 11.0). 비활성 버튼은 포인터 이벤트가 없어 감싼 요소가 받음
          <Tooltip label="선택지를 고르거나 직접 입력하세요">
            <span className="flex">
              <Button variant="primary" disabled>
                {actionLabel(action, step === total - 1)}
                <kbd className="text-caption-2 opacity-70">⌘⏎</kbd>
              </Button>
            </span>
          </Tooltip>
        ) : (
          <Button variant="primary" onClick={advance}>
            {actionLabel(action, step === total - 1)}
            <kbd className="text-caption-2 opacity-70">⌘⏎</kbd>
          </Button>
        )}
      </div>
    </section>
  ) : (
    <p
      data-component="QuestionCard"
      data-status={question.status}
      className="flex min-w-0 items-center gap-2 px-1 text-caption text-fg-secondary"
    >
      <Icon concept={question.status === "answered" ? "approved" : "blocked"} size={12} />
      <span className="shrink-0">{DECIDED[question.status]}</span>
      {question.answers && (
        <span className="truncate">
          ·{" "}
          {question.questions
            .map((item) => `${item.header || item.question}: ${question.answers?.[item.question] ?? ""}`)
            .join(" · ")}
        </span>
      )}
    </p>
  );
};

/**
 * 질문 도크: 대기 중인 질문은 스크롤과 상관없이 입력창 위에서 바로 답하게 (승인 도크와 같은 자리)
 */
export const QuestionDock: React.FC<{
  readonly questions: readonly ChatQuestion[];
  readonly onAnswer: (question: ChatQuestion, answer: QuestionAnswer | null) => void;
}> = ({ questions, onAnswer }) => {
  const firstPending = questions.find((question) => question.status === "pending")?.requestId;
  return questions.length > 0 ? (
    <div data-component="QuestionDock" aria-live="assertive" className="flex flex-col gap-stack-xs">
      {questions.map((question) => (
        <QuestionCard
          key={question.requestId}
          question={question}
          active={question.requestId === firstPending}
          onAnswer={(answer) => onAnswer(question, answer)}
        />
      ))}
    </div>
  ) : null;
};
