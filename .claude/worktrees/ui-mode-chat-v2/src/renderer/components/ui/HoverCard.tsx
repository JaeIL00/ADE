import { PreviewCard } from "@base-ui/react/preview-card";
import { cn } from "../../lib/cn.mts";

// 호버 카드 (작업 공간 레일 17-02): 300ms 뒤 열림, 불투명 (목록·여러 줄 글자)
export const HoverCard = PreviewCard.Root;

type HoverCardTriggerProps = React.ComponentProps<typeof PreviewCard.Trigger>;

export const HoverCardTrigger: React.FC<HoverCardTriggerProps> = ({ delay = 300, closeDelay = 100, ...props }) => (
  <PreviewCard.Trigger delay={delay} closeDelay={closeDelay} {...props} />
);

type HoverCardContentProps = React.ComponentProps<typeof PreviewCard.Popup> & {
  readonly side?: "top" | "bottom" | "left" | "right";
  readonly align?: "start" | "center" | "end";
};

export const HoverCardContent: React.FC<HoverCardContentProps> = ({
  side = "right",
  align = "start",
  className,
  ...props
}) => (
  <PreviewCard.Portal>
    <PreviewCard.Positioner side={side} align={align} sideOffset={8}>
      <PreviewCard.Popup
        className={cn(
          "flex flex-col gap-stack-sm rounded-lg p-inset-card text-callout text-fg popover-solid outline-none",
          "transition-opacity duration-(--duration-base) data-ending-style:opacity-0 data-starting-style:opacity-0",
          className,
        )}
        {...props}
      />
    </PreviewCard.Positioner>
  </PreviewCard.Portal>
);
