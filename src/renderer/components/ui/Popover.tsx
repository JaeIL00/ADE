import { Popover as BasePopover } from "@base-ui/react/popover";
import { cn } from "../../lib/cn.mts";

// 팝오버 (DS 11.17): L3, 화살표 없음, 트리거와 8px 간격 — 사용량 상세 등
export const Popover = BasePopover.Root;
export const PopoverTrigger = BasePopover.Trigger;

type PopoverContentProps = React.ComponentProps<typeof BasePopover.Popup> & {
  readonly side?: "top" | "bottom" | "left" | "right";
  // 트리거 없이 여는 팝오버의 기준 요소 (예: ⌃Tab 작업 공간 전환기)
  readonly anchor?: React.ComponentProps<typeof BasePopover.Positioner>["anchor"];
  readonly align?: "start" | "center" | "end";
  // glass: L3 유리 (짧은 정보), solid: 불투명 (목록·긴 글자처럼 뒤가 비치면 읽기 어려운 내용)
  readonly material?: "glass" | "solid";
};

export const PopoverContent: React.FC<PopoverContentProps> = ({
  side = "top",
  align = "start",
  anchor,
  material = "glass",
  className,
  ...props
}) => (
  <BasePopover.Portal>
    <BasePopover.Positioner side={side} align={align} sideOffset={8} anchor={anchor}>
      <BasePopover.Popup
        className={cn(
          "flex max-w-(--popover-max-w) min-w-(--menu-min-w) flex-col gap-stack-xs rounded-lg p-inset-card text-callout text-fg outline-none",
          material === "glass" ? "glass-l3" : "popover-solid",
          "transition-opacity duration-(--duration-base) data-ending-style:opacity-0 data-starting-style:opacity-0",
          className,
        )}
        {...props}
      />
    </BasePopover.Positioner>
  </BasePopover.Portal>
);
