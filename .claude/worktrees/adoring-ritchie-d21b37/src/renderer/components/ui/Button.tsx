import { Button as BaseButton } from "@base-ui/react/button";
import { type VariantProps, cva } from "class-variance-authority";
import { Icon } from "../../theme/icons.tsx";
import { cn } from "../../lib/cn.mts";

// 버튼 변형 (DS 11.1, ARCH 8.7)
export const buttonVariants = cva(
  [
    "inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-ui text-body whitespace-nowrap",
    // 눌림은 밝기로도 표시하므로 filter까지 전환
    "transition select-none",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
    "data-disabled:cursor-default data-disabled:opacity-40",
  ],
  {
    variants: {
      variant: {
        // 비활성은 흐린 브랜드색 대신 중립 표면 (눌러도 되는 버튼처럼 보이지 않게)
        primary: [
          // 눌림은 hover보다 한 단계 어둡게 (목업 13-06 — hover와 같은 색이면 눌렸는지 모름)
          "bg-accent-fill text-on-accent hover:bg-accent-fill-hover active:bg-accent-fill-hover active:brightness-92",
          "data-disabled:bg-surface-sunken data-disabled:text-fg-tertiary data-disabled:opacity-100",
        ],
        secondary:
          "border border-separator-strong bg-surface-raised text-fg elevation-sm hover:bg-hover active:bg-pressed",
        plain: "text-fg hover:bg-hover active:bg-pressed",
        // 거부·되돌리기 같은 무거운 동작일수록 누른 반응이 있어야 함 (목업 13-06: hover 밝게 · 눌림 어둡게)
        destructive: "bg-danger text-on-danger hover:brightness-108 active:brightness-90",
        destructivePlain: "text-danger hover:bg-danger-subtle active:bg-danger-subtle active:brightness-95",
      },
      size: {
        // 22px는 클릭 영역만 24px로 (DS 5.4)
        sm: "hit-area relative h-control-sm px-4",
        md: "h-control-md px-4",
        lg: "h-control-lg px-5",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

type ButtonProps = React.ComponentProps<typeof BaseButton> &
  VariantProps<typeof buttonVariants> & {
    // 라벨을 유지한 채 앞에 12px 스피너 (너비 고정, DS 11.0)
    readonly loading?: boolean;
  };

// 버튼: 라벨은 동사로 시작 ("확인"·"OK" 금지, DS 11.1)
export const Button: React.FC<ButtonProps> = ({ variant, size, loading = false, className, children, ...props }) => (
  <BaseButton className={cn(buttonVariants({ variant, size }), className)} aria-busy={loading || undefined} {...props}>
    {loading && <Icon concept="spinner" size={12} className="animate-spin" />}
    {children}
  </BaseButton>
);
