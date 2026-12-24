import type { IpcError } from "#shared/ipc/rpc.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Disclosure } from "../../components/ui/Disclosure.tsx";
import { EmptyState } from "../../components/ui/EmptyState.tsx";
import { terminalErrorCopy } from "./terminal-error.mts";

/**
 * 셸 시작 실패 (목업 09 TerminalError): 빈 터미널 자리에 아이콘 + 제목 + 원인·할 일 + 다시 시도 + 자세히
 * 예전에는 잠깐 뜨는 토스트뿐이라 하단 패널이 빈 채로 남고, 다시 열어도 다시 시도하지 않았음
 */
export const TerminalError: React.FC<{
  readonly error: IpcError;
  readonly cwd: string;
  readonly onRetry: () => void;
}> = ({ error, cwd, onRetry }) => {
  const copy = terminalErrorCopy(error, cwd);
  return (
    <EmptyState
      component="TerminalError"
      role="alert"
      icon="blocked"
      tone="danger"
      title="터미널을 시작하지 못했습니다"
      description={`${copy.cause} ${copy.action}`}
      actions={
        <Button variant="secondary" onClick={onRetry}>
          다시 시도
        </Button>
      }
    >
      <Disclosure summary="자세히" className="w-full max-w-(--empty-text-max) text-left">
        <pre className="rounded-md bg-surface-sunken p-inset-card font-mono text-code wrap-anywhere whitespace-pre-wrap text-fg-secondary">
          {`${error.code}: ${error.message}\ncwd = ${cwd}`}
        </pre>
      </Disclosure>
    </EmptyState>
  );
};
