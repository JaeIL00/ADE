import { Select as BaseSelect } from "@base-ui/react/select";
import { cn } from "../../lib/cn.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";

type SelectOption<V extends string> = { readonly value: V; readonly label: string; readonly disabled?: boolean };

type SelectProps<V extends string> = {
  readonly value: V;
  readonly onValueChange: (value: V) => void;
  readonly options: readonly SelectOption<V>[];
  // 스크린 리더 이름 (행 라벨과 같게)
  readonly label: string;
  // sm 22px: 툴바·바 안, md 28px: 폼 (Input과 같은 높이)
  readonly size?: "sm" | "md";
  // 값 앞 아이콘 (예: 프리뷰 대상 종류)
  readonly icon?: IconConcept | undefined;
  readonly className?: string;
};

/**
 * 선택 상자 (ARCH 9.3 Select, 목업 12 설정 행): 팝업은 L3 유리, 선택 표시는 check
 */
export const Select = <V extends string>({
  value,
  onValueChange,
  options,
  label,
  size = "sm",
  icon,
  className,
}: SelectProps<V>) => (
  <BaseSelect.Root
    value={value}
    items={options.map((option) => ({ value: option.value, label: option.label }))}
    onValueChange={(next) => typeof next === "string" && onValueChange(next as V)}
  >
    <BaseSelect.Trigger
      aria-label={label}
      className={cn(
        "flex min-w-(--select-min-w) items-center justify-between gap-2 rounded-md border border-separator-strong bg-surface-raised px-4 text-fg elevation-sm",
        size === "md" ? "h-control-md text-body" : "h-control-sm text-callout",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-disabled:opacity-40",
        className,
      )}
    >
      {icon ? (
        <span className="flex min-w-0 items-center gap-1">
          <Icon concept={icon} size={12} />
          <BaseSelect.Value />
        </span>
      ) : (
        <BaseSelect.Value />
      )}
      <BaseSelect.Icon className="text-fg-secondary">
        <Icon concept="dropdown" size={12} />
      </BaseSelect.Icon>
    </BaseSelect.Trigger>
    <BaseSelect.Portal>
      <BaseSelect.Positioner sideOffset={8} alignItemWithTrigger={false}>
        <BaseSelect.Popup className="flex min-w-(--anchor-width) flex-col rounded-lg p-2 text-body text-fg popover-solid outline-none">
          <BaseSelect.List>
            {options.map((option) => (
              <BaseSelect.Item
                key={option.value}
                value={option.value}
                disabled={option.disabled ?? false}
                className={cn(
                  "flex h-control-sm cursor-default items-center gap-2 rounded-md px-4 outline-none select-none",
                  "data-disabled:opacity-40 data-highlighted:bg-accent-fill data-highlighted:text-on-accent",
                )}
              >
                {/* 체크 칸 16px (Menu와 같은 라벨 시작선) */}
                <span className="flex size-6 shrink-0 items-center justify-center">
                  <BaseSelect.ItemIndicator>
                    <Icon concept="checked" size={12} />
                  </BaseSelect.ItemIndicator>
                </span>
                <BaseSelect.ItemText>{option.label}</BaseSelect.ItemText>
              </BaseSelect.Item>
            ))}
          </BaseSelect.List>
        </BaseSelect.Popup>
      </BaseSelect.Positioner>
    </BaseSelect.Portal>
  </BaseSelect.Root>
);
