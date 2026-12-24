import { useEffect, useState } from "react";

// 이보다 빨리 끝나는 로딩은 아무것도 보이지 않음 (Primer: 1초 미만 표시 없음, HIG: 깜빡임 피하기)
const LOADING_DELAY_MS = 500;

type DelayedLoadingProps = {
  readonly children: React.ReactNode;
  // 기본 500ms (탭 저장 중 스피너는 목업 04-15 ②의 300ms)
  readonly delayMs?: number;
  // 지연 동안 보일 것 (탭 저장 중: 저장 안 됨 점을 그대로)
  readonly fallback?: React.ReactNode;
};

/**
 * 로딩 표시를 늦게 보여줌: 로컬 조회처럼 금방 끝나면 "불러오는 중…"이 깜빡이지 않음
 * @returns 지연 뒤 children, 그 전에는 fallback (없으면 아무것도)
 */
export const DelayedLoading: React.FC<DelayedLoadingProps> = ({
  children,
  delayMs = LOADING_DELAY_MS,
  fallback = null,
}) => {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), delayMs);
    return () => clearTimeout(timer);
  }, [delayMs]);
  return shown ? children : fallback;
};
