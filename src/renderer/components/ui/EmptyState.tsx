import { cn } from "../../lib/cn.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";

// 아이콘 색: 평소 · 확인된 정상(문제 없음) · 할 일이 있음(경고) · 진행 불가(오류)
type EmptyTone = "neutral" | "success" | "warning" | "danger";

const TONE: Readonly<Record<EmptyTone, string>> = {
  neutral: "text-fg-tertiary",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

type EmptyStateProps = {
  // 화면별 이름 (테스트·감사 선택자)
  readonly component: string;
  readonly icon: IconConcept;
  readonly tone?: EmptyTone;
  readonly title: React.ReactNode;
  readonly description?: React.ReactNode;
  // 동작 버튼 (DS: 되도록 하나)
  readonly actions?: React.ReactNode;
  // 버튼 아래 덧붙임 (자세히·오류 문구)
  readonly children?: React.ReactNode;
  // 남는 자리를 채워 가운데에 (패널 본문) — 목록 사이에 끼면 끔
  readonly fill?: boolean;
  readonly role?: "alert" | "status";
};

/**
 * 빈 상태 (DS 11.18, Apple ContentUnavailableView): 20px 아이콘 + 제목(Title 2) + 한 줄 설명 + 동작
 * 화면마다 따로 그려 제목 크기(Title 2 · Headline)·간격·버튼 크기가 제각각이던 것을 하나로
 */
export const EmptyState: React.FC<EmptyStateProps> = ({
  component,
  icon,
  tone = "neutral",
  title,
  description,
  actions,
  children,
  fill = true,
  role,
}) => (
  <div
    data-component={component}
    {...(role ? { role } : {})}
    className={cn(
      "flex flex-col items-center justify-center gap-stack-sm p-inset-content text-center",
      fill && "min-h-0 flex-1 overflow-y-auto",
    )}
  >
    <Icon concept={icon} size={20} className={cn("shrink-0", TONE[tone])} />
    <div className="flex flex-col items-center gap-stack-xs">
      <p data-empty-title className="text-title-2 text-fg">
        {title}
      </p>
      {description && (
        <div className="max-w-(--empty-text-max) text-callout wrap-break-word text-fg-secondary">{description}</div>
      )}
    </div>
    {actions && <div className="mt-stack-xs flex flex-wrap items-center justify-center gap-2">{actions}</div>}
    {children}
  </div>
);
