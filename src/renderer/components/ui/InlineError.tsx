import { Icon } from "../../theme/icons.tsx";
import { Button } from "./Button.tsx";

type InlineErrorProps = {
  // 화면별 이름 (테스트·감사 선택자)
  readonly component: string;
  // 무엇이 안 됐는지 한 문장
  readonly message: string;
  // 원인 (오류 원문, 작게)
  readonly detail?: string | null | undefined;
  readonly onRetry?: () => void;
  readonly retrying?: boolean;
};

/**
 * 목록·패널 안 오류 (DS 13.1 "오류는 다음 행동 하나와 함께"): 무엇이 안 됐는지 + 원인 + 다시 시도
 * 화면마다 문구만 있거나(대화 목록·PR) 할 일을 글로만 알리던(사용량) 것을 하나로
 */
export const InlineError: React.FC<InlineErrorProps> = ({ component, message, detail, onRetry, retrying = false }) => (
  <div data-component={component} role="alert" className="flex flex-col items-start gap-stack-xs text-callout">
    <p className="flex items-start gap-2 text-danger">
      <Icon concept="blocked" size={12} className="mt-1 shrink-0" />
      {message}
    </p>
    {detail && <p className="text-caption wrap-anywhere text-fg-tertiary">{detail}</p>}
    {onRetry && (
      <Button size="sm" variant="secondary" loading={retrying} onClick={onRetry}>
        다시 시도
      </Button>
    )}
  </div>
);
