import type { ShortcutId } from "#shared/shortcuts.mts";
import { cn } from "../../lib/cn.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";
import { Tooltip } from "./Tooltip.tsx";

type IconButtonProps = {
  readonly icon: IconConcept;
  // 툴팁 글자 (ariaLabel이 없으면 스크린 리더 이름도 이것)
  readonly label: string;
  readonly ariaLabel?: string;
  readonly shortcut?: ShortcutId;
  readonly onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
  readonly disabled?: boolean;
  // 진행 중: 스피너로 바꿔 돌림
  readonly loading?: boolean;
  readonly className?: string;
};

/**
 * 아이콘 버튼 (DS 5.4 Small 22px, 아이콘 16px): 패널 헤더·섹션·행 동작 공통
 * 보이는 크기는 22px, 클릭 영역은 hit-area로 24px (DS 5.4 최소 클릭 영역)
 */
export const IconButton: React.FC<IconButtonProps> = ({
  icon,
  label,
  ariaLabel,
  shortcut,
  onClick,
  disabled = false,
  loading = false,
  className,
}) => (
  <Tooltip label={label} {...(shortcut ? { shortcut } : {})}>
    <button
      type="button"
      aria-label={ariaLabel ?? label}
      aria-busy={loading || undefined}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "hit-area relative flex size-control-sm shrink-0 items-center justify-center rounded-md text-fg-secondary",
        "hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-accent active:bg-pressed disabled:opacity-40",
        className,
      )}
    >
      <Icon concept={loading ? "spinner" : icon} size={16} className={loading ? "animate-spin" : ""} />
    </button>
  </Tooltip>
);
