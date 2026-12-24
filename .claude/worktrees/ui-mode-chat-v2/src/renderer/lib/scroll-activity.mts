// 스크롤 중인 요소에 data-scrolling 표시 (오버레이 스크롤바, UX 6)
const IDLE_MS = 800;

/**
 * 문서 전체 스크롤 감지 시작 (캡처 단계: scroll은 버블링하지 않음)
 * @returns 정리 함수
 */
export const startScrollActivity = (): (() => void) => {
  const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();
  const onScroll = (event: Event): void => {
    const target = event.target instanceof Element ? event.target : document.scrollingElement;
    target && clearTimeout(timers.get(target));
    target?.setAttribute("data-scrolling", "");
    target &&
      timers.set(
        target,
        setTimeout(() => target.removeAttribute("data-scrolling"), IDLE_MS),
      );
  };
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => document.removeEventListener("scroll", onScroll, { capture: true });
};
