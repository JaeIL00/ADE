import { useEffect, useRef, useState } from "react";
import type { Point } from "#shared/domain/preview.mts";
import { IconButton } from "../../components/ui/IconButton.tsx";

type PickInputProps = {
  // 대상 칩 글 (pickChipOf)
  readonly chip: string;
  // 프리뷰 기준 자리 (placeInput)
  readonly position: Point;
  // 새로 고를 때마다 바뀌는 값: 다시 포커스
  readonly focusKey: unknown;
  readonly running: boolean;
  readonly onSend: (prompt: string) => Promise<void>;
  readonly onClose: () => void;
};

/**
 * 선택 위치 입력창 (설계 3.4): Enter 보내기 · Shift+Enter 줄바꿈 · Esc 닫기(확인 없음)
 */
export const PickInput: React.FC<PickInputProps> = ({ chip, position, focusKey, running, onSend, onClose }) => {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => inputRef.current?.focus(), [focusKey]);
  const prompt = text.trim();
  const send = (): void => {
    const go = prompt !== "" && !sending;
    go && setSending(true);
    go && void onSend(prompt).finally(() => setSending(false));
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    // 한글 조합 중 Enter는 글자 확정
    const enter = event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing;
    const escape = event.key === "Escape";
    (enter || escape) && event.preventDefault();
    enter && send();
    // 선택 상태 끄기 등 바깥 Esc 처리로 번지지 않게 (U11)
    escape && event.stopPropagation();
    escape && onClose();
  };
  return (
    <div
      data-component="PickInput"
      role="dialog"
      aria-label="고른 대상 고치기"
      className="absolute z-10 flex w-(--pick-input-w) flex-col rounded-lg border border-separator-strong bg-surface-raised text-callout text-fg elevation-sm"
      style={{ left: position.x, top: position.y }}
    >
      <div className="flex items-center gap-1 border-b border-separator py-1 pr-1 pl-2">
        <span className="min-w-0 flex-1 truncate text-caption text-fg-secondary">{chip}</span>
        <IconButton icon="close" label="선택 해제" onClick={onClose} />
      </div>
      <div className="flex items-end gap-1 py-1 pr-1 pl-2">
        <textarea
          ref={inputRef}
          aria-label="고칠 내용"
          rows={1}
          value={text}
          placeholder="어떻게 바꿀까요? · ⏎ 보내기"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          className="field-sizing-content max-h-(--composer-max-h) min-w-0 flex-1 resize-none bg-transparent py-1 text-body outline-none placeholder:text-fg-tertiary"
        />
        <IconButton icon="send" label="보내기" onClick={send} disabled={!prompt} loading={sending} />
      </div>
      {running && <p className="px-2 pb-1 text-caption text-fg-tertiary">지금 응답 중 · 보내면 대기열에 추가돼요</p>}
    </div>
  );
};
