import { useCallback } from "react";
import { useScope } from "../stores/scope.mts";
import { useToast } from "../components/ui/Toast.tsx";
import type { HostName } from "#shared/ipc/rpc.mts";
import { Button } from "../components/ui/Button.tsx";
import {
  HOST_LABEL,
  restartHost,
  useHostRecoverySync,
  useHostStoppedNotice,
} from "../features/statusbar/host-recovery.mts";

// 멈춘 Host 알림: 작업 화면 마운트 여부와 관계없이 작업 공간 범위마다 (ToastProvider 안)
export const HostStoppedToasts: React.FC = () => {
  const scope = useScope();
  useHostRecoverySync(scope);
  const toast = useToast();
  const notify = useCallback(
    (host: HostName) =>
      void toast.add({
        title: `${HOST_LABEL[host]} 프로세스가 계속 종료되어 멈췄습니다`,
        description: "다시 시작해도 반복되면 도움말 > 로그 폴더 열기에서 원인을 확인하세요.",
        actionProps: { children: "다시 시작", onClick: () => void restartHost(host, scope.id) },
        // 오류 토스트와 같이 닫을 때까지 유지 (다시 시작 동작을 놓치지 않게)
        type: "error",
        timeout: 0,
      }),
    [toast, scope],
  );
  useHostStoppedNotice(notify);
  return null;
};

// Workspace Host가 멈추면 작업 화면을 그릴 수 없음: 빈 창 대신 원인과 다시 시작
export const WorkspaceStopped: React.FC = () => {
  const scope = useScope();
  return (
    <div
      role="alert"
      data-component="WorkspaceStopped"
      className="flex flex-1 flex-col items-center justify-center gap-stack-sm text-center"
    >
      <p className="text-body text-fg">{HOST_LABEL.workspace} 프로세스가 계속 종료되어 멈췄습니다.</p>
      <p className="text-caption text-fg-secondary">
        다시 시작하면 열려 있던 프로젝트를 다시 엽니다. 반복되면 도움말 &gt; 로그 폴더 열기에서 원인을 확인하세요.
      </p>
      <Button size="sm" onClick={() => void restartHost("workspace", scope.id)}>
        다시 시작
      </Button>
    </div>
  );
};
