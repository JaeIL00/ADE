import { type ShortcutId, formatKeycap, formatShortcut } from "#shared/shortcuts.mts";
import { cn } from "../../lib/cn.mts";

type KbdProps =
  | { readonly shortcut: ShortcutId; readonly accelerator?: never; readonly className?: string }
  | { readonly accelerator: string; readonly shortcut?: never; readonly className?: string };

// 키캡: 툴팁·메뉴 항목 오른쪽의 단축키 표시 (DS 14장, 단일 원천 shortcuts.mts)
export const Kbd: React.FC<KbdProps> = ({ shortcut, accelerator, className }) => {
  const label = shortcut ? formatShortcut(shortcut) : formatKeycap(accelerator ?? "");
  return label ? (
    <kbd className={cn("rounded-xs bg-surface-sunken px-1 font-ui text-caption-2 text-fg-tertiary", className)}>
      {label}
    </kbd>
  ) : null;
};
