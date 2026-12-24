import { cn } from "../../lib/cn.mts";

// 그룹 제목 + 둥근 그룹 (목업 12: 그룹 제목 11px 600, 행 최소 44px, 행 사이 1px 선)
export const SettingsGroup: React.FC<{ readonly title: string; readonly children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <section className="flex flex-col gap-stack-sm" aria-label={title}>
    <h2 className="px-inset-card text-caption font-semibold text-fg-secondary">{title}</h2>
    <div className="flex flex-col divide-y divide-separator rounded-lg bg-surface-raised elevation-sm">{children}</div>
  </section>
);

type SettingsRowProps = {
  readonly label: string;
  readonly hint?: React.ReactNode;
  readonly error?: string | undefined;
  // 입력이 넓으면 라벨 아래로 (여러 줄 입력)
  readonly stacked?: boolean;
  readonly children: React.ReactNode;
};

// 설정 행: 라벨·설명 왼쪽, 컨트롤 오른쪽. 오류는 원인 + 다음 행동
export const SettingsRow: React.FC<SettingsRowProps> = ({ label, hint, error, stacked = false, children }) => (
  <div
    className={cn(
      "flex min-h-control-lg gap-stack-sm px-inset-card py-2",
      stacked ? "flex-col" : "items-center justify-between",
    )}
  >
    <div className="flex min-w-0 flex-col gap-px">
      <span className="text-body text-fg">{label}</span>
      {hint && <span className="text-caption text-fg-secondary">{hint}</span>}
      {error && (
        <span role="alert" className="text-caption text-danger">
          {error}
        </span>
      )}
    </div>
    <div className={cn("flex shrink-0 items-center gap-2", stacked && "w-full")}>{children}</div>
  </div>
);

type TextAreaFieldProps = {
  readonly label: string;
  readonly value: string;
  readonly onCommit: (value: string) => void;
  readonly rows?: number;
  readonly placeholder?: string;
  readonly invalid?: boolean;
  // 문장(프롬프트)이면 UI 글꼴: 한글을 고정폭으로 쓰면 어절 사이가 벌어짐 (DS 4.1, 목록·식별자만 고정폭)
  readonly prose?: boolean;
};

// 여러 줄 입력: 입력 중에는 저장하지 않고 포커스가 빠질 때 저장 (검증 실패 시 필드 오류)
// 다른 창에서 값이 바뀌면 key로 다시 그려 반영
export const TextAreaField: React.FC<TextAreaFieldProps> = ({
  label,
  value,
  onCommit,
  rows = 4,
  placeholder,
  invalid = false,
  prose = false,
}) => (
  <textarea
    key={value}
    aria-label={label}
    aria-invalid={invalid || undefined}
    rows={rows}
    defaultValue={value}
    placeholder={placeholder}
    onBlur={(event) => event.target.value !== value && onCommit(event.target.value)}
    className={cn(
      "w-full resize-y rounded-md border border-separator-strong bg-surface px-4 py-2 text-fg",
      prose ? "text-body" : "font-mono text-code",
      "placeholder:text-fg-tertiary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent",
      invalid && "border-danger",
    )}
  />
);

type PercentFieldProps = {
  readonly label: string;
  readonly value: number;
  readonly onCommit: (value: number) => void;
  readonly invalid?: boolean;
};

// 백분율 한 칸: 포커스가 빠지거나 ⏎에 저장 (TextAreaField와 같은 규칙), 단위는 칸 밖에
export const PercentField: React.FC<PercentFieldProps> = ({ label, value, onCommit, invalid = false }) => (
  <span className="flex items-center gap-1 text-body text-fg-secondary">
    <input
      key={value}
      type="number"
      inputMode="numeric"
      min={1}
      max={100}
      step={1}
      aria-label={label}
      aria-invalid={invalid || undefined}
      defaultValue={value}
      onBlur={(event) => Number(event.target.value) !== value && onCommit(Number(event.target.value))}
      onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && event.currentTarget.blur()}
      className={cn(
        "h-control-md w-number-field rounded-md border border-separator-strong bg-surface px-2 text-right text-body text-fg numeric",
        "focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent",
        invalid && "border-danger",
      )}
    />
    %
  </span>
);
