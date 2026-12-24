import { DelayedLoading } from "../../components/ui/DelayedLoading.tsx";
import { useEffect, useRef, useState } from "react";
import { SpotlightDialog } from "../../components/ui/SpotlightDialog.tsx";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import type { PromptEntry } from "#shared/domain/replay.mts";
import { filterPrompts } from "./history-window.mts";
import { LoadingText } from "../../components/ui/Spinner.tsx";

// 한 번에 보여줄 항목 수 (수천 개여도 열 때 DOM이 커지지 않게, 나머지는 검색으로)
const SHOWN_LIMIT = 300;
const LIST_ID = "prompt-navigator-list";
const optionId = (index: number): string => `prompt-navigator-option-${index}`;

type PromptNavigatorProps = {
  // 열 때 한 번 불러옴
  readonly load: () => Promise<readonly PromptEntry[]>;
  // 지금 창에 있는 프롬프트 uuid (고르면 바로 이동, 나머지는 불러온 뒤 이동)
  readonly loaded: ReadonlySet<string>;
  readonly onChoose: (prompt: PromptEntry) => void;
  readonly onClose: () => void;
};

/**
 * 프롬프트 목록 (긴 대화 탐색): 세션 전체 프롬프트를 검색해 고르면 그 턴으로 이동
 * 지연 로딩한 대화에서 처음으로 바로 가는 수단 (목차가 없어 탐색이 어려웠던 사례 대응)
 */
export const PromptNavigator: React.FC<PromptNavigatorProps> = ({ load, loaded, onChoose, onClose }) => {
  const [prompts, setPrompts] = useState<readonly PromptEntry[] | null>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    void load().then(setPrompts);
  }, [load]);

  const { shown, rest } = filterPrompts(prompts ?? [], query, SHOWN_LIMIT);
  const active = Math.min(activeIndex, shown.length - 1);

  // 키보드로 옮긴 항목이 보이도록
  useEffect(() => {
    listRef.current?.querySelector(`#${CSS.escape(optionId(active))}`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (prompt: PromptEntry | undefined): void => {
    prompt && onChoose(prompt);
    prompt && onClose();
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    const move = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    const enter = event.key === "Enter" && !event.nativeEvent.isComposing;
    (move !== 0 || enter) && event.preventDefault();
    move !== 0 && shown.length > 0 && setActiveIndex((active + move + shown.length) % shown.length);
    enter && choose(shown[active]);
  };

  return (
    <SpotlightDialog onClose={onClose} label="프롬프트 목록">
      <div data-component="PromptNavigator" className="flex flex-col">
        <div className="flex h-bar-lg items-center gap-2 px-inset-card">
          <Icon concept="listView" size={16} className="text-fg-tertiary" />
          <input
            autoFocus
            aria-label="프롬프트 검색"
            role="combobox"
            aria-expanded
            aria-controls={LIST_ID}
            aria-activedescendant={shown.length > 0 ? optionId(active) : undefined}
            placeholder="이 대화의 프롬프트 검색"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onKeyDown}
            className="min-w-0 flex-1 bg-transparent text-title-2 font-regular outline-none placeholder:text-fg-tertiary"
          />
        </div>
        <div className="h-px bg-separator" />
        <ul
          ref={listRef}
          id={LIST_ID}
          role="listbox"
          aria-label="프롬프트"
          className="flex max-h-(--palette-list-max-h) flex-col overflow-y-auto p-2"
        >
          {prompts === null && (
            <DelayedLoading>
              <li className="px-4 py-4 text-center text-callout text-fg-tertiary">
                <LoadingText>불러오는 중…</LoadingText>
              </li>
            </DelayedLoading>
          )}
          {prompts !== null && shown.length === 0 && (
            <li className="px-4 py-4 text-center text-callout text-fg-tertiary">
              {query ? "결과 없음" : "프롬프트가 없습니다"}
            </li>
          )}
          {shown.map((prompt, index) => {
            const inWindow = loaded.has(prompt.uuid);
            return (
              <li
                key={prompt.uuid}
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                onMouseMove={() => index !== active && setActiveIndex(index)}
                onClick={() => choose(prompt)}
                className={cn(
                  "flex min-h-control-lg cursor-default items-center gap-3 rounded-md px-4 py-1",
                  index === active && "bg-accent-subtle",
                )}
              >
                <span className="w-10 shrink-0 text-right text-caption text-fg-tertiary tabular-nums">
                  {prompt.turn + 1}
                </span>
                {/* 창 밖 프롬프트는 흐리게: 고르면 불러오는 동작이 다름 */}
                <span className={cn("min-w-0 truncate text-body", inWindow ? "text-fg" : "text-fg-secondary")}>
                  {prompt.text}
                </span>
                <span className="flex-1" />
                {index === active && (
                  <span className="shrink-0 text-caption text-fg-tertiary">
                    {inWindow ? "⏎ 이동" : "⏎ 불러와서 이동"}
                  </span>
                )}
              </li>
            );
          })}
          {rest > 0 && (
            <li className="px-4 py-2 text-center text-caption text-fg-tertiary">
              {rest}개 더 있습니다. 검색어로 좁히세요.
            </li>
          )}
        </ul>
        <div className="flex h-bar-sm items-center gap-stack-md border-t border-separator px-inset-card text-caption text-fg-tertiary">
          {prompts !== null && (
            <span>
              {shown.length + rest}개{query ? " 일치" : ""}
            </span>
          )}
          <span>↑↓ 이동</span>
          <span>⏎ 그 턴으로</span>
          <span className="flex-1" />
          <span>Esc 닫기</span>
        </div>
      </div>
    </SpotlightDialog>
  );
};
