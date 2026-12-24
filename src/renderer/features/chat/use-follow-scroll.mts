import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

// 바닥까지 남은 거리가 이 이하면 바닥 (반올림 오차 여유)
export const BOTTOM_EPSILON = 4;

// 따라가기 판단 입력
export type FollowEvent =
  // 휠·키로 위로 올리려 함 (room: 스크롤할 수 있는 높이 = scrollHeight − clientHeight)
  | { readonly type: "userUp"; readonly room: number }
  // 스크롤 위치 변화 (byUser: 스크롤바·터치로 끄는 중)
  | { readonly type: "scroll"; readonly distance: number; readonly byUser: boolean }
  // 최신으로 버튼·새 메시지
  | { readonly type: "jump" };

/**
 * 다음 따라가기 상태: 해제는 사용자 의도로만, 재개는 바닥 도달로
 * 프로그램 스크롤(따라가기·측정 보정)은 해제하지 않음. 스크롤할 내용이 없으면 위로 올려도 해제하지 않음
 * @param distance - 바닥까지 남은 px
 */
export const nextFollow = (following: boolean, event: FollowEvent): boolean =>
  event.type === "jump"
    ? true
    : event.type === "userUp"
      ? event.room > BOTTOM_EPSILON
        ? false
        : following
      : event.distance <= BOTTOM_EPSILON
        ? true
        : event.byUser
          ? false
          : following;

// 위로 올리는 키 (입력 요소 안이 아닐 때만)
const UP_KEYS = new Set(["ArrowUp", "PageUp", "Home"]);

const isUpKey = (event: KeyboardEvent): boolean =>
  !(event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) &&
  (UP_KEYS.has(event.key) || (event.key === " " && event.shiftKey));

const distanceOf = (element: HTMLElement): number => element.scrollHeight - element.scrollTop - element.clientHeight;

const roomOf = (element: HTMLElement | null): number => (element ? element.scrollHeight - element.clientHeight : 0);

// 펼침·접기 보정 시간: 높이 애니메이션(duration-fast)과 가상 스크롤의 다시 재기가 끝날 때까지
const SETTLE_MS = 400;

// 펼침·접기 토글: aria-expanded 버튼, 버튼이 아닌 제목 줄(data-expand-toggle)
const TOGGLE = "[aria-expanded], [data-expand-toggle]";

/**
 * 누른 펼침·접기가 화면에서 제자리에 있도록 스크롤 보정 (시선이 따라가지 않게)
 * 토글 버튼이 사라지면(예: "도구 N개 보기") 그 부모를 기준으로
 * @param scroller - 대화 스크롤 요소
 * @param target - 누른 요소
 * @returns 토글을 눌렀으면 true (따라가기를 멈춰야 바닥으로 끌려가지 않음)
 */
export const keepToggleInPlace = (scroller: HTMLElement, target: EventTarget | null): boolean => {
  const toggle = target instanceof Element ? target.closest(TOGGLE) : null;
  const parent = toggle?.parentElement ?? null;
  const anchorOf = (): Element | null => (toggle?.isConnected ? toggle : parent?.isConnected ? parent : null);
  const top = toggle?.getBoundingClientRect().top ?? 0;
  const until = performance.now() + SETTLE_MS;
  const step = (): void => {
    const shift = (anchorOf()?.getBoundingClientRect().top ?? top) - top;
    shift !== 0 && (scroller.scrollTop += shift);
    performance.now() < until && requestAnimationFrame(step);
  };
  toggle && scroller.contains(toggle) && requestAnimationFrame(step);
  return toggle !== null && scroller.contains(toggle);
};

/**
 * 대화 바닥 따라가기: 바닥에 있으면 내용 높이가 늘 때마다 내려가고, 사용자가 올리면 멈춤
 * @param scrollRef - 스크롤 요소
 * @param contentHeight - 내용 전체 높이 (바뀔 때마다 따라감)
 * @param tail - 마지막 턴 key (바뀌면 따라가기 재개, 없으면 null). 앞쪽에 턴이 붙거나 빠져도 그대로
 * @param signal - 대화 내용이 바뀔 때마다 달라지는 값 (읽는 중 새 응답 알림)
 */
export const useFollowScroll = (
  scrollRef: React.RefObject<HTMLDivElement | null>,
  contentHeight: number,
  tail: string | null,
  signal = "",
) => {
  const followRef = useRef(true);
  const [following, setFollowing] = useState(true);
  // 따라가기를 멈춘 순간의 대화 내용 신호 — 그 뒤 신호가 바뀌면 아래에 새 내용 (목업 05-11: accent 점 + "새 응답")
  // 높이로 판단하지 않음: 가상 스크롤은 위로 올리며 옛 턴을 잴 때도 전체 높이가 바뀜
  const signalAtLeave = useRef(signal);
  following && (signalAtLeave.current = signal);
  const unseen = !following && signal !== signalAtLeave.current;
  const dragging = useRef(false);
  const hasTurns = tail !== null;

  const apply = useCallback((event: FollowEvent): void => {
    const next = nextFollow(followRef.current, event);
    followRef.current = next;
    setFollowing(next);
  }, []);

  const toBottom = useCallback((): void => {
    const element = scrollRef.current;
    element && (element.scrollTop = element.scrollHeight);
  }, [scrollRef]);

  // 높이가 늘면 그리기 전에 바닥으로 (도구 결과·펼침·요약 카드 포함)
  // 내용이 한 화면 안으로 줄면(되감기 등) 바닥에 있는 것이므로 따라가기 재개
  useLayoutEffect(() => {
    followRef.current && toBottom();
    !followRef.current &&
      roomOf(scrollRef.current) <= BOTTOM_EPSILON &&
      apply({ type: "scroll", distance: 0, byUser: false });
  }, [contentHeight, toBottom, apply, scrollRef]);

  // 새 턴(보낸 메시지·세션 불러오기)은 바닥부터. 긴 대화 숨김으로 앞쪽이 바뀌는 것은 무시
  const lastTail = useRef(tail);
  useLayoutEffect(() => {
    const grew = tail !== null && tail !== lastTail.current;
    lastTail.current = tail;
    grew && apply({ type: "jump" });
    grew && toBottom();
  }, [tail, apply, toBottom]);

  // 사용자 의도 감지: 휠·키·스크롤바 끌기·터치
  useEffect(() => {
    const element = scrollRef.current;
    const onWheel = (event: WheelEvent): void => {
      event.deltaY < 0 && apply({ type: "userUp", room: roomOf(element ?? null) });
    };
    const onKey = (event: KeyboardEvent): void => {
      isUpKey(event) && apply({ type: "userUp", room: roomOf(element ?? null) });
    };
    const onDown = (): void => {
      dragging.current = true;
    };
    const onUp = (): void => {
      dragging.current = false;
    };
    element?.addEventListener("wheel", onWheel, { passive: true });
    element?.addEventListener("keydown", onKey);
    element?.addEventListener("pointerdown", onDown);
    element?.addEventListener("touchstart", onDown, { passive: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("touchend", onUp);
    return () => {
      element?.removeEventListener("wheel", onWheel);
      element?.removeEventListener("keydown", onKey);
      element?.removeEventListener("pointerdown", onDown);
      element?.removeEventListener("touchstart", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("touchend", onUp);
    };
    // 스크롤 요소는 대화가 비었다가 생길 때 바뀜
  }, [apply, hasTurns, scrollRef]);

  const onScroll = useCallback((): void => {
    const element = scrollRef.current;
    element && apply({ type: "scroll", distance: distanceOf(element), byUser: dragging.current });
  }, [apply, scrollRef]);

  const jump = useCallback((): void => {
    apply({ type: "jump" });
    toBottom();
  }, [apply, toBottom]);

  // 프로그램 이동(고정 헤더로 프롬프트 이동)도 사용자가 위로 올린 것으로: 이후 내용이 늘어도 끌려 내려가지 않게
  const hold = useCallback((): void => apply({ type: "userUp", room: roomOf(scrollRef.current) }), [apply, scrollRef]);

  return { following, unseen, onScroll, jump, hold };
};
