import { type VariantProps, cva } from "class-variance-authority";
import { cn } from "../../lib/cn.mts";

// 배지 (DS 11.1a): 상태·개수·브랜치 같은 짧은 라벨. 누를 수 없음
export const badgeVariants = cva(
  "inline-flex h-control-mini min-w-control-mini shrink-0 items-center justify-center gap-1 rounded-full px-4 text-caption whitespace-nowrap numeric",
  {
    variants: {
      tone: {
        neutral: "bg-hover text-fg-secondary",
        accent: "bg-accent-subtle text-accent",
        success: "bg-success-subtle text-success",
        warning: "bg-warning-subtle text-warning",
        danger: "bg-danger-subtle text-danger",
        info: "bg-info-subtle text-info",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

type BadgeProps = React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>;

export const Badge: React.FC<BadgeProps> = ({ tone, className, ...props }) => (
  <span className={cn(badgeVariants({ tone }), className)} {...props} />
);
