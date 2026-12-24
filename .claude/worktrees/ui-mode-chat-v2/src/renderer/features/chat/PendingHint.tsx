import { Kbd } from "../../components/ui/Kbd.tsx";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { cn } from "../../lib/cn.mts";

/**
 * 카드 헤더의 키보드 길 안내 (⌘⇧A): 포커스가 카드 밖에 있을 때만, 무엇인지는 툴팁으로
 * 카드에 group 클래스 필요 (group-focus-within)
 */
export const PendingHint: React.FC<{ readonly className?: string }> = ({ className }) => (
  <Tooltip label="승인·질문으로 이동">
    <span className={cn("flex shrink-0 group-focus-within:hidden", className)}>
      <Kbd shortcut="chat.focusPending" />
    </span>
  </Tooltip>
);
