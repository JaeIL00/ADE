import { useEffect, useRef, useState } from "react";
import type { Point } from "#shared/domain/preview.mts";
import { UI_TARGETS_MAX } from "#shared/domain/ui-request.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { cn } from "../../lib/cn.mts";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { pickHintOf } from "./preview-model.mts";

type PickInputProps = {
  // 대상 칩 글 (pickChipOf)
  readonly chip: string;
  // 프리뷰 기준 자리 (placeInput)
  readonly position: Point;
  // 새로 고를 때마다 바뀌는 값: 다시 포커스
  readonly focusKey: unknown;
  readonly running: boolean;
  // 활성 탭 컴포저에 모은 UI 대상 수 (경고 배지·5개 제한)
  readonly collected: number;
  // 활성 탭에 붙일 수 있는지 (리뷰 탭이면 false)
  readonly attachable: boolean;
  readonly onSend: (prompt: string) => Promise<void>;
  // 쓴 글은 그 대상의 메모 (V2 C12)
  readonly onAttach: (note: string) => Promise<void>;
  readonly onClose: () => void;
};

// "앞 대상은 버렸어요" 표시 시간 (V2 3.5)
const DROPPED_MS = 2000;

/**
 * 선택 위치 입력창 (V2 3.5): ⏎ 보내기 · ⌘⏎ 대화에 붙이기 · Shift+Enter 줄바꿈 · Esc 닫기(확인 없음)
 */
export const PickInput: React.FC<PickInputProps> = ({
  chip,
  position,
  focusKey,
  running,
  collected,
  attachable,
  onSend,
  onAttach,
  onClose,
}) => {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"send" | "attach" | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => inputRef.current?.focus(), [focusKey]);
  const prompt = text.trim();
  // 글이 있는 채 대상이 바뀌면 말없이 버려지지 않게 잠깐 알림 (렌더 중 이전 값과 비교)
  const [seenKey, setSeenKey] = useState(focusKey);
  const [dropped, setDropped] = useState(false);
  const changed = seenKey !== focusKey;
  changed && setSeenKey(focusKey);
  changed && setDropped(prompt !== "");
  useEffect(() => {
    const timer = dropped ? setTimeout(() => setDropped(false), DROPPED_MS) : null;
    return () => {
      timer && clearTimeout(timer);
    };
  }, [dropped, focusKey]);
  const hint = pickHintOf({ collected, running, attachable });
  const send = (): void => {
    const go = prompt !== "" && busy === null;
    go && setBusy("send");
    go && void onSend(prompt).finally(() => setBusy(null));
  };
  const attach = (): void => {
    const go = !hint.attachDisabled && busy === null;
    go && setBusy("attach");
    go && void onAttach(prompt).finally(() => setBusy(null));
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    // 한글 조합 중 Enter는 글자 확정
    const enter = event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing;
    const withMod = event.metaKey || event.ctrlKey;
    const escape = event.key === "Escape";
    (enter || escape) && event.preventDefault();
    enter && (withMod ? attach() : send());
    // 선택 상태 끄기 등 바깥 Esc 처리로 번지지 않게 (U11)
    escape && event.stopPropagation();
    escape && onClose();
  };
  return (
    <div
      data-component="PickInput"
      role="dialog"
      aria-label="고른 대상 고치기"
      className="absolute z-30 flex w-(--pick-input-w) flex-col rounded-lg border border-separator-strong bg-surface-raised text-callout text-fg elevation-sm"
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
          placeholder="어떻게 바꿀까요?"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          className="field-sizing-content max-h-(--composer-max-h) min-w-0 flex-1 resize-none bg-transparent py-1 text-body outline-none placeholder:text-fg-tertiary"
        />
        <IconButton
          icon="attach"
          label={attachable ? "대화에 붙이기" : "이 대화는 리뷰 기록이라 붙일 수 없어요"}
          ariaLabel="대화에 붙이기"
          onClick={attach}
          disabled={hint.attachDisabled}
          loading={busy === "attach"}
        />
        <IconButton icon="send" label="보내기" onClick={send} disabled={!prompt} loading={busy === "send"} />
      </div>
      {/* 안내 줄은 늘 보임: 입력창 높이(INPUT_HEIGHT)가 자리 계산과 맞게 */}
      <p
        className={cn(
          "flex min-w-0 items-center gap-1 px-2 pb-1 text-caption",
          collected >= UI_TARGETS_MAX ? "text-warning" : "text-fg-tertiary",
        )}
      >
        {hint.badge && <Badge tone="warning">{hint.badge}</Badge>}
        <span className="min-w-0 truncate">
          {dropped && "앞 대상은 버렸어요 · "}
          {hint.line}
        </span>
      </p>
    </div>
  );
};
