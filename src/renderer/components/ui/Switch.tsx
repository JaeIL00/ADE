import { Switch as BaseSwitch } from "@base-ui/react/switch";
import { cn } from "../../lib/cn.mts";

type SwitchProps = {
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
  readonly label: string;
  readonly disabled?: boolean;
};

// 켜기/끄기 (목업 Toggle): 즉시 적용되는 설정에만 사용
export const Switch: React.FC<SwitchProps> = ({ checked, onCheckedChange, label, disabled = false }) => (
  <BaseSwitch.Root
    aria-label={label}
    checked={checked}
    disabled={disabled}
    onCheckedChange={(next) => onCheckedChange(next)}
    className={cn(
      "relative flex h-(--switch-h) w-(--switch-w) shrink-0 items-center rounded-full bg-separator-strong p-px transition-colors duration-(--duration-fast)",
      "data-checked:bg-accent data-disabled:opacity-40",
      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
    )}
  >
    <BaseSwitch.Thumb className="size-(--switch-thumb) rounded-full bg-(--switch-knob) elevation-sm transition-transform duration-(--duration-fast) ease-standard data-checked:translate-x-(--switch-travel)" />
  </BaseSwitch.Root>
);
