import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { cn } from "../../lib/cn.mts";

type SegmentedOption<V extends string> = {
  readonly value: V;
  readonly label: React.ReactNode;
  readonly disabled?: boolean;
};

type SegmentedProps<V extends string> = {
  readonly value: V;
  readonly onValueChange: (value: V) => void;
  readonly options: readonly SegmentedOption<V>[];
  // 스크린 리더용 그룹 이름 (예: "레이아웃 프리셋")
  readonly label: string;
  // sm 22px: 툴바·바 안, md 28px: 폼 (Input과 같은 높이)
  readonly size?: "sm" | "md";
  // 너비를 채우고 칸을 같은 폭으로 (설정 창 범위 전환)
  readonly fill?: boolean;
  readonly className?: string;
};

/**
 * 세그먼트 컨트롤 (ARCH 9.3): 하나만 선택, 선택 해제 불가
 * @returns 레이아웃 프리셋·테마 선택 등
 */
export const Segmented = <V extends string>({
  value,
  onValueChange,
  options,
  label,
  size = "sm",
  fill = false,
  className,
}: SegmentedProps<V>) => (
  <ToggleGroup
    aria-label={label}
    value={[value]}
    // 눌린 항목을 다시 눌러 빈 선택이 되는 것은 무시
    onValueChange={(next: readonly unknown[]) => {
      const [picked] = next;
      typeof picked === "string" && onValueChange(picked as V);
    }}
    className={cn(
      fill ? "flex w-full" : "inline-flex",
      "items-stretch gap-px rounded-md bg-surface-sunken p-px",
      size === "md" ? "h-control-md" : "h-control-sm",
      className,
    )}
  >
    {options.map((option) => (
      <Toggle
        key={option.value}
        value={option.value}
        disabled={option.disabled ?? false}
        className={cn(
          "flex items-center gap-1 rounded-md text-fg-secondary transition-colors select-none",
          fill ? "flex-1 justify-center px-2" : "px-4",
          size === "md" ? "text-body" : "text-callout",
          "hover:text-fg data-pressed:bg-surface-raised data-pressed:text-fg data-pressed:elevation-sm",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          "data-disabled:opacity-40",
        )}
      >
        {option.label}
      </Toggle>
    ))}
  </ToggleGroup>
);
