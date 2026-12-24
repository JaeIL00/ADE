import type { Virtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ChatTurn } from "../../stores/chat.mts";
import { promptOwnerOf, stickyPromptAt } from "./sticky-prompt.mts";

// 턴 행 안 말풍선의 아래쪽 (스크롤 내용 좌표). 행이 그려지지 않았으면 null
const promptBottomOf = (scroll: HTMLElement, index: number): number | null => {
  const anchor = scroll.querySelector(`[data-index="${index}"] [data-prompt-anchor]`);
  return anchor ? anchor.getBoundingClientRect().bottom - scroll.getBoundingClientRect().top + scroll.scrollTop : null;
};

/**
 * 프롬프트 고정 헤더: 상단 줄이 속한 턴의 프롬프트를 고름 (턴이 바뀔 때만 리렌더)
 * @param contentHeight - 내용 전체 높이 (바뀌면 다시 계산)
 * @param lead - 턴 앞의 경계 행 수 (행 index = 턴 index + lead)
 * @returns index - 고정할 턴 (없으면 null), onScroll - 스크롤 핸들러
 */
export const useStickyPrompt = (
  scrollRef: React.RefObject<HTMLDivElement | null>,
  virtualizer: Virtualizer<HTMLDivElement, Element>,
  turns: readonly ChatTurn[],
  contentHeight: number,
  lead: number,
) => {
  const [index, setIndex] = useState<number | null>(null);
  const frame = useRef(0);
  // 스크롤 핸들러가 매 턴 갱신마다 바뀌지 않게 최신 턴은 ref로
  const turnsRef = useRef(turns);
  const leadRef = useRef(lead);
  useLayoutEffect(() => {
    turnsRef.current = turns;
    leadRef.current = lead;
  }, [turns, lead]);

  const measure = useCallback((): void => {
    const scroll = scrollRef.current;
    const top = scroll ? virtualizer.getVirtualItemForOffset(scroll.scrollTop) : undefined;
    // 경계 행이 상단이면 -1 (주인 없음 → 숨김)
    const at = top ? top.index - leadRef.current : -1;
    const owner = top ? promptOwnerOf(turnsRef.current, at) : null;
    setIndex(
      scroll && top
        ? stickyPromptAt({
            owner,
            // 주인이 앞 턴이면 말풍선은 이미 상단 위
            promptBottom: owner === at ? promptBottomOf(scroll, top.index) : null,
            scrollTop: scroll.scrollTop,
          })
        : null,
    );
  }, [scrollRef, virtualizer]);

  // 한 프레임에 한 번만 계산
  const onScroll = useCallback((): void => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(measure);
  }, [measure]);

  // 스트리밍·펼침으로 높이가 바뀌거나 턴이 늘면 다시 계산
  useEffect(onScroll, [contentHeight, turns.length, lead, onScroll]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  return { index, onScroll };
};
