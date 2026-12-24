import { useEffect, useRef } from "react";
import { IconButton } from "../../components/ui/IconButton.tsx";

type ChatFindProps = {
  readonly query: string;
  readonly onQueryChange: (query: string) => void;
  // 결과 턴 수와 지금 위치 (0부터)
  readonly count: number;
  readonly current: number;
  readonly onStep: (step: 1 | -1) => void;
  readonly onClose: () => void;
  // 바뀌면 입력란을 다시 선택 (열려 있을 때 ⌘F를 또 누른 경우)
  readonly focusToken: number;
};

/**
 * 대화에서 찾기 막대 (⌘F, 대화 패널 안): 사용자 메시지·Claude 본문에서 찾고 턴 단위로 이동
 * 고정 프롬프트 줄(목록 버튼) 아래에 떠 있음
 * ⏎ 다음 · ⇧⏎ 이전 · Esc 닫기 (VS Code 채팅 찾기·브라우저 찾기 관례)
 */
export const ChatFind: React.FC<ChatFindProps> = ({
  query,
  onQueryChange,
  count,
  current,
  onStep,
  onClose,
  focusToken,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.select(), [focusToken]);
  const status = query.trim() === "" ? "" : count === 0 ? "결과 없음" : `턴 ${current + 1}/${count}`;
  return (
    <div
      data-component="ChatFind"
      role="search"
      className="absolute top-bar-lg right-inset-content z-20 flex items-center gap-1 rounded-lg py-1 pr-1 pl-2 popover-solid"
    >
      <input
        ref={inputRef}
        aria-label="대화에서 찾기"
        placeholder="대화에서 찾기"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          const enter = event.key === "Enter" && !event.nativeEvent.isComposing;
          const escape = event.key === "Escape";
          (enter || escape) && event.preventDefault();
          enter && onStep(event.shiftKey ? -1 : 1);
          escape && onClose();
        }}
        className="h-control-sm w-find-input bg-transparent text-callout text-fg outline-none placeholder:text-fg-tertiary"
      />
      <span role="status" className="min-w-find-status text-right text-caption text-fg-secondary numeric">
        {status}
      </span>
      <IconButton icon="findPrevious" label="이전 결과" disabled={count === 0} onClick={() => onStep(-1)} />
      <IconButton icon="findNext" label="다음 결과" disabled={count === 0} onClick={() => onStep(1)} />
      <IconButton icon="close" label="찾기 닫기" onClick={onClose} />
    </div>
  );
};
