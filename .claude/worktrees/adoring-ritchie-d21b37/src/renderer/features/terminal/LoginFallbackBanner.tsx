import { Button } from "../../components/ui/Button.tsx";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import type { LoginFallback } from "../../stores/terminal.mts";
import { Icon } from "../../theme/icons.tsx";
import { loginFallbackMessageOf } from "./login-fallback.mts";

type LoginFallbackBannerProps = {
  readonly shell: string;
  readonly fallback: LoginFallback;
  readonly onRestart: () => void;
};

/**
 * 로그인 환경 경고 배너 (목업 09-09 ②): 탭 바 아래 bar-md warning, 터미널은 그대로 쓸 수 있음 (막지 않음)
 */
export const LoginFallbackBanner: React.FC<LoginFallbackBannerProps> = ({ shell, fallback, onRestart }) => {
  const message = loginFallbackMessageOf(shell, fallback);
  return (
    <div
      data-component="LoginFallbackBanner"
      role="status"
      className="flex min-h-bar-md shrink-0 items-center gap-2 bg-warning-subtle px-inset-panel py-1 text-callout text-fg"
    >
      <Icon concept="warning" className="shrink-0 text-warning" />
      {/* Claude의 Bash와 다를 수 있다는 안내는 툴팁 (키보드로도 닿게 포커스 가능) */}
      <Tooltip label={message.note}>
        <span tabIndex={0} className="min-w-0 flex-1 rounded-xs focus-visible:outline-1 focus-visible:outline-accent">
          {message.cause} {message.action}
          <span className="sr-only"> {message.note}</span>
        </span>
      </Tooltip>
      <Button variant="plain" size="sm" onClick={onRestart}>
        <Icon concept="restart" size={12} />
        다시 시작
      </Button>
    </div>
  );
};
