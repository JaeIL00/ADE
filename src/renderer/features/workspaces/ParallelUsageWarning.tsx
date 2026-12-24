import { useEffect, useRef } from "react";
import { useScope } from "../../stores/scope.mts";
import { percentOf } from "#shared/domain/usage.mts";
import { parallelUsageText, shouldWarnParallelUsage } from "#shared/domain/workspace-status.mts";
import { useToast } from "../../components/ui/Toast.tsx";
import { useChatStore } from "../../stores/chat.mts";
import { setOverview, useWorkspacesStore } from "./use-workspaces.mts";

/**
 * 병렬 사용량 경고 (설계 8.3): 5시간 80% 이상 + 응답 중 2개 이상이면 Toast 한 번 [작업 공간 보기]
 * 보이는 화면만 알림 (같은 경고가 화면마다 쌓이지 않게)
 */
export const ParallelUsageWarning: React.FC = () => {
  const toast = useToast();
  const warned = useRef(false);
  const percent = useChatStore((state) => percentOf(state.rateLimit?.info.fiveHour ?? null));
  const running = useWorkspacesStore(
    (state) => Object.values(state.snapshot.runtime).filter((runtime) => runtime.status.running).length,
  );
  const selfId = useScope().id;
  const visible = useWorkspacesStore((state) => state.snapshot.activeId === selfId);
  useEffect(() => {
    const warn = visible && !warned.current && shouldWarnParallelUsage(percent, running);
    warn && (warned.current = true);
    warn &&
      percent !== null &&
      toast.add({
        title: parallelUsageText(percent, running),
        type: "warning",
        actionProps: { children: "작업 공간 보기", onClick: () => setOverview(true) },
      });
  }, [percent, running, visible, toast]);
  return null;
};
