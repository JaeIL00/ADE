import { cn } from "../../lib/cn.mts";
import { Icon, type IconSize } from "../../theme/icons.tsx";

type SpinnerProps = {
  readonly size?: IconSize;
  readonly className?: string;
};

/**
 * 진행 표시 (DS 8.3 로딩 표시): 앱·도구·셸·Git 등 시스템이 일하는 동안. Claude의 생각·응답 생성은 Thinking Pulse
 * 동작 줄이기에서도 계속 돎 (a11y.css)
 */
export const Spinner: React.FC<SpinnerProps> = ({ size = 12, className }) => (
  <Icon concept="spinner" size={size} className={cn("animate-spin", className)} />
);

type LoadingTextProps = {
  readonly children: React.ReactNode;
  readonly className?: string;
};

// 스피너 + 문구: 글자만 있는 "불러오는 중…"은 멈춘 화면처럼 읽힘
export const LoadingText: React.FC<LoadingTextProps> = ({ children, className }) => (
  <span role="status" className={cn("inline-flex items-center gap-2", className)}>
    <Spinner />
    {children}
  </span>
);
