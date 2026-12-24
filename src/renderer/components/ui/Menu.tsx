import { Menu as BaseMenu } from "@base-ui/react/menu";
import type { ShortcutId } from "#shared/shortcuts.mts";
import { cn } from "../../lib/cn.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";
import { Kbd } from "./Kbd.tsx";

// 팝업 메뉴 (ARCH 9.3 PopupMenu): 모델·effort·권한 모드 선택 등. 우클릭 메뉴는 네이티브 Menu.popup() 사용
export const Menu = BaseMenu.Root;
export const MenuTrigger = BaseMenu.Trigger;
export const MenuRadioGroup = BaseMenu.RadioGroup;

type MenuContentProps = React.ComponentProps<typeof BaseMenu.Popup> & {
  readonly side?: "top" | "bottom" | "left" | "right";
  readonly align?: "start" | "center" | "end";
  // 트리거 없이 띄울 자리 (예: 프리뷰 <select> 대체 목록)
  readonly anchor?: React.ComponentProps<typeof BaseMenu.Positioner>["anchor"];
};

// 메뉴 팝업: L3 유리, 트리거와 8px 간격 (DS 11.17 Popover 규칙)
export const MenuContent: React.FC<MenuContentProps> = ({
  side = "bottom",
  align = "start",
  anchor,
  className,
  ...props
}) => (
  <BaseMenu.Portal>
    <BaseMenu.Positioner side={side} align={align} anchor={anchor} sideOffset={8}>
      <BaseMenu.Popup
        className={cn(
          "flex min-w-(--menu-min-w) flex-col rounded-lg p-2 text-body text-fg popover-solid outline-none",
          "transition-opacity duration-(--duration-base) data-ending-style:opacity-0 data-starting-style:opacity-0",
          className,
        )}
        {...props}
      />
    </BaseMenu.Positioner>
  </BaseMenu.Portal>
);

// 항목 공통: 강조(키보드·hover)는 macOS처럼 액센트 배경
// 동심원 (DS 6.1): 팝업 12 − 안쪽 여백 4 = 항목 8. 글자는 팝업 가장자리에서 12px
const itemClass = cn(
  "flex h-control-sm cursor-default items-center gap-2 rounded-md px-4 outline-none select-none",
  "data-highlighted:bg-accent-fill data-highlighted:text-on-accent",
  "data-disabled:opacity-40",
);

type MenuItemProps = React.ComponentProps<typeof BaseMenu.Item> & {
  readonly icon?: IconConcept;
  readonly shortcut?: ShortcutId;
  // 같은 메뉴에 체크 항목이 있으면 체크 칸만큼 비워 라벨 시작선을 맞춤 (macOS 메뉴의 공통 체크 칸)
  readonly inset?: boolean;
};

export const MenuItem: React.FC<MenuItemProps> = ({ icon, shortcut, inset = false, className, children, ...props }) => (
  <BaseMenu.Item className={cn(itemClass, className)} {...props}>
    {icon ? <Icon concept={icon} /> : inset && <span aria-hidden className="size-6 shrink-0" />}
    <span className="flex-1">{children}</span>
    {shortcut && <Kbd shortcut={shortcut} className="bg-transparent text-current" />}
  </BaseMenu.Item>
);

type MenuRadioItemProps = React.ComponentProps<typeof BaseMenu.RadioItem>;

// 선택지 항목: 선택 표시는 check (DS 9.3 "선택·완료 표시")
// macOS 메뉴처럼 선택하면 닫힘 (Base UI 기본값은 열린 채 유지)
export const MenuRadioItem: React.FC<MenuRadioItemProps> = ({ className, children, closeOnClick = true, ...props }) => (
  <BaseMenu.RadioItem className={cn(itemClass, className)} closeOnClick={closeOnClick} {...props}>
    {/* 체크 칸 16px: 아이콘 있는 MenuItem(16px)과 라벨 시작선을 맞춤 (macOS 메뉴의 고정 체크 칸) */}
    <span className="flex size-6 shrink-0 items-center justify-center">
      <BaseMenu.RadioItemIndicator>
        <Icon concept="checked" size={12} />
      </BaseMenu.RadioItemIndicator>
    </span>
    <span className="flex-1">{children}</span>
  </BaseMenu.RadioItem>
);

// 켜고 끄는 항목 (CM-07 "Co-Authored-By 줄 추가" 등): 선택지 항목과 같은 체크 칸, 누르면 닫힘
export const MenuCheckboxItem: React.FC<React.ComponentProps<typeof BaseMenu.CheckboxItem>> = ({
  className,
  children,
  closeOnClick = true,
  ...props
}) => (
  <BaseMenu.CheckboxItem className={cn(itemClass, className)} closeOnClick={closeOnClick} {...props}>
    <span className="flex size-6 shrink-0 items-center justify-center">
      <BaseMenu.CheckboxItemIndicator>
        <Icon concept="checked" size={12} />
      </BaseMenu.CheckboxItemIndicator>
    </span>
    <span className="flex-1">{children as React.ReactNode}</span>
  </BaseMenu.CheckboxItem>
);

export const MenuGroupLabel: React.FC<React.ComponentProps<typeof BaseMenu.GroupLabel>> = ({ className, ...props }) => (
  <BaseMenu.GroupLabel className={cn("px-4 py-1 text-caption text-fg-tertiary", className)} {...props} />
);

export const MenuSeparator: React.FC<React.ComponentProps<typeof BaseMenu.Separator>> = ({ className, ...props }) => (
  <BaseMenu.Separator className={cn("mx-4 my-1 h-px bg-separator", className)} {...props} />
);
