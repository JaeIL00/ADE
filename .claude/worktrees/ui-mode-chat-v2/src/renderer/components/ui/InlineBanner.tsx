import { type VariantProps, cva } from "class-variance-authority";
import { cn } from "../../lib/cn.mts";
import { type IconConcept, Icon } from "../../theme/icons.tsx";

// 패널 폭 배너 (DS 11.5 ①): 편집기·대화·문제 패널 위에 붙는 안내 바. 모서리 없음
const inlineBannerVariants = cva(
  "flex min-h-bar-md shrink-0 items-center gap-2 px-inset-panel py-1 text-callout text-fg",
  {
    variants: {
      tone: {
        info: "bg-info-subtle",
        success: "bg-success-subtle",
        warning: "bg-warning-subtle",
        danger: "bg-danger-subtle",
      },
    },
  },
);

type Tone = NonNullable<VariantProps<typeof inlineBannerVariants>["tone"]>;

// 왼쪽 16px 상태 아이콘 색
const ICON_TONE: Readonly<Record<Tone, string>> = {
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

type InlineBannerProps = React.ComponentProps<"div"> & {
  readonly tone: Tone;
  readonly icon: IconConcept;
};

// 문장과 동작(Plain 버튼 최대 2개)은 children으로
export const InlineBanner: React.FC<InlineBannerProps> = ({ tone, icon, className, children, ...props }) => (
  <div className={cn(inlineBannerVariants({ tone }), className)} {...props}>
    <Icon concept={icon} className={cn("shrink-0", ICON_TONE[tone])} />
    {children}
  </div>
);
