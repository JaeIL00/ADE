import { useEffect, useState } from "react";

/**
 * 현재 시각 (intervalMs마다, 그리고 창으로 돌아올 때 갱신): 렌더 중 Date.now()를 부르지 않기 위함
 * 창으로 돌아올 때도: 몇 시간 뒤 돌아와도 "방금"·"오늘" 묶음이 남지 않게 (백그라운드 창은 타이머가 늦춰지기도 함, MM)
 */
export const useNow = (intervalMs = 60_000): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = (): void => setNow(Date.now());
    const timer = setInterval(tick, intervalMs);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [intervalMs]);
  return now;
};
