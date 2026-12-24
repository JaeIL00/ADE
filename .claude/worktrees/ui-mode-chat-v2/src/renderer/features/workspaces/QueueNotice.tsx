import { Button } from "../../components/ui/Button.tsx";
import { useScope } from "../../stores/scope.mts";
import { useTurnQueue } from "./use-turn-gate.mts";
import { useWorkspacesStore } from "./use-workspaces.mts";

/**
 * 차례 대기 안내 (설계 8.1): 입력창 위 "차례 대기 2번째 · [지금 시작]"
 */
export const QueueNotice: React.FC<{ readonly onStartNow: () => void; readonly onCancel: () => void }> = ({
  onStartNow,
  onCancel,
}) => {
  const pending = useTurnQueue((state) => state.pending);
  const first = pending[0];
  const selfId = useScope().id;
  const position = useWorkspacesStore((state) => state.snapshot.runtime[selfId]?.queued ?? null);
  return first ? (
    <div
      data-component="QueueNotice"
      role="status"
      className="flex items-center gap-2 rounded-lg bg-surface-sunken px-4 py-2 text-callout text-fg-secondary"
    >
      <span className="shrink-0 text-fg">⋯ 차례 대기{position ? ` ${position}번째` : ""}</span>
      <span className="min-w-0 flex-1 truncate text-fg-tertiary">
        {first.text.split("\n")[0]}
        {pending.length > 1 ? ` 외 ${pending.length - 1}개` : ""}
      </span>
      <Button size="sm" variant="plain" onClick={onCancel}>
        취소
      </Button>
      <Button size="sm" variant="secondary" onClick={onStartNow}>
        지금 시작
      </Button>
    </div>
  ) : null;
};
