import { useEffect, useRef, useState } from "react";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import { type PromptStatus, promptStatusLabel } from "./sticky-prompt.mts";
import { Spinner } from "../../components/ui/Spinner.tsx";

// 잘린 프롬프트 전체를 펼치기까지 머무는 시간 (지나가는 마우스에 열리지 않게)
const EXPAND_DELAY_MS = 500;

type StickyPromptProps = {
  readonly text: string;
  readonly attachmentCount: number;
  readonly status: PromptStatus | null;
  readonly onJump: () => void;
  readonly onOpenList?: (() => void) | undefined;
};

// 첨부만 보낸 턴은 첨부 개수로 대신
const labelOf = (text: string, attachmentCount: number): string =>
  text.trim() !== "" ? text.trim() : `첨부 ${attachmentCount}개`;

// 상태 칸 (응답 중은 스피너, 오류는 위험 색)
const StatusText: React.FC<{ readonly status: PromptStatus }> = ({ status }) => (
  <span
    data-component="StickyPromptStatus"
    className={cn(
      "flex shrink-0 items-center gap-1 text-caption",
      status.kind === "error" ? "text-danger" : "text-fg-tertiary",
    )}
  >
    {status.kind === "running" && <Spinner />}
    {promptStatusLabel(status)}
  </span>
);

/**
 * 프롬프트 고정 헤더 (docs/design/STICKY-PROMPT-RESEARCH-2026-10.md A안): 채팅 상단에 붙은 불투명 띠 한 줄
 * 말풍선이 아니라 크롬이라 실제 메시지로 오인되지 않고, 높이가 고정돼 턴이 바뀌어도 들썩이지 않음
 * 누르면 원래 말풍선으로, 잘린 프롬프트는 머물거나 포커스하면 아래로 펼침
 */
export const StickyPrompt: React.FC<StickyPromptProps> = ({ text, attachmentCount, status, onJump, onOpenList }) => {
  const label = labelOf(text, attachmentCount);
  const [expanded, setExpanded] = useState(false);
  const labelRef = useRef<HTMLSpanElement>(null);
  const timer = useRef(0);

  // 말줄임이 생겼거나 여러 줄일 때만 펼침
  const expand = (): void => {
    const element = labelRef.current;
    setExpanded(label.includes("\n") || (element !== null && element.scrollWidth > element.clientWidth));
  };
  const schedule = (): void => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(expand, EXPAND_DELAY_MS);
  };
  const collapse = (): void => {
    window.clearTimeout(timer.current);
    setExpanded(false);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <div
      data-component="StickyPrompt"
      role="navigation"
      aria-label="현재 프롬프트"
      className="pointer-events-none absolute inset-x-0 top-0 z-10"
    >
      <div className="pointer-events-auto relative border-b border-separator bg-surface px-inset-content">
        <div className="mx-auto flex h-bar-md w-full max-w-(--prose-w) items-center gap-1">
          <button
            type="button"
            aria-label={`프롬프트로 이동: ${label.slice(0, 40)}`}
            onClick={onJump}
            onMouseEnter={schedule}
            onMouseLeave={collapse}
            onFocus={expand}
            onBlur={collapse}
            className="-ml-2 flex h-control-md min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
          >
            {/* 위 꺾쇠: 누르면 원래 말풍선으로 (최신으로 버튼의 꺾쇠를 뒤집은 것) */}
            <Icon concept="dropdown" size={12} className="shrink-0 rotate-180 text-fg-tertiary" />
            <span ref={labelRef} className="min-w-0 flex-1 truncate text-callout text-fg">
              {label.split("\n")[0]}
            </span>
            {/* 첨부는 프롬프트에 붙은 클립 + 수: 글자 "첨부 1"은 뒤 상태와 이어져 "첨부 1 완료"로 읽혔음 */}
            {attachmentCount > 0 && text.trim() !== "" && (
              <span
                data-component="StickyAttachments"
                title={`첨부 ${attachmentCount}개`}
                className="flex shrink-0 items-center gap-px text-caption text-fg-tertiary numeric"
              >
                <Icon concept="attach" size={12} />
                {attachmentCount}
              </span>
            )}
            {status && <StatusText status={status} />}
          </button>
          {onOpenList && <IconButton icon="listView" label="프롬프트 목록" onClick={onOpenList} />}
        </div>
        {expanded && (
          <div className="pointer-events-none absolute inset-x-0 top-full z-10 px-inset-content pt-1">
            <p
              data-component="StickyPromptFull"
              className="mx-auto line-clamp-6 w-full max-w-(--prose-w) rounded-lg px-inset-card py-2 text-callout wrap-anywhere whitespace-pre-wrap text-fg popover-solid"
            >
              {label}
            </p>
          </div>
        )}
      </div>
      {/* 아래 가장자리: 내용이 띠 밑으로 들어가듯 흐리게 (CodeBlock과 같은 방식) */}
      <div aria-hidden className="h-stack-md bg-linear-to-b from-surface to-transparent" />
    </div>
  );
};
