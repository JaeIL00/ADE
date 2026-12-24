import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";

type CheckboxProps = {
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
  // 옆에 보이는 글자 (누르면 함께 바뀜)
  readonly children: React.ReactNode;
  readonly disabled?: boolean;
  readonly className?: string;
};

// 체크 상자 + 글자 (시트 안 선택 항목: 원격에서 가져오기·복사할 파일)
export const Checkbox: React.FC<CheckboxProps> = ({
  checked,
  onCheckedChange,
  children,
  disabled = false,
  className,
}) => (
  <label className={cn("flex items-center gap-2 text-callout text-fg", disabled && "opacity-40", className)}>
    <BaseCheckbox.Root
      checked={checked}
      disabled={disabled}
      onCheckedChange={(next) => onCheckedChange(next)}
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-md border border-separator-strong bg-surface-raised",
        "data-checked:border-accent-fill data-checked:bg-accent-fill data-checked:text-on-accent",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
      )}
    >
      <BaseCheckbox.Indicator>
        <Icon concept="checked" size={12} />
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
    {children}
  </label>
);
