import { Field as BaseField } from "@base-ui/react/field";
import { cn } from "../../lib/cn.mts";

type FieldProps = {
  readonly label: string;
  // 입력 아래 안내 (오류가 없을 때)
  readonly description?: string;
  // 원인 + 다음 행동 (DS 13장). 있으면 invalid 상태
  readonly error?: string;
  readonly className?: string;
  readonly children: React.ReactNode;
};

// 라벨·설명·오류를 입력과 연결하는 필드 (aria-describedby 자동)
export const Field: React.FC<FieldProps> = ({ label, description, error, className, children }) => (
  <BaseField.Root invalid={error !== undefined} className={cn("flex flex-col gap-stack-xs", className)}>
    <BaseField.Label className="text-callout text-fg">{label}</BaseField.Label>
    {children}
    {error ? (
      <BaseField.Error match className="text-caption text-danger">
        {error}
      </BaseField.Error>
    ) : (
      description && (
        <BaseField.Description className="text-caption text-fg-secondary">{description}</BaseField.Description>
      )
    )}
  </BaseField.Root>
);

// 한 줄 입력: 포커스 링은 액센트, 오류면 danger 테두리
export const Input: React.FC<React.ComponentProps<typeof BaseField.Control>> = ({ className, ...props }) => (
  <BaseField.Control
    className={cn(
      "h-control-md rounded-md border border-separator-strong bg-surface-raised px-4 text-body text-fg",
      "placeholder:text-fg-tertiary",
      "focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent",
      "data-disabled:opacity-40 data-invalid:border-danger",
      className,
    )}
    {...props}
  />
);
