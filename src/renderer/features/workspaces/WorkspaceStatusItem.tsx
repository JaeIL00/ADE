import { attentionParts } from "#shared/domain/workspace-status.mts";
import { cn } from "../../lib/cn.mts";
import { useNow } from "../../lib/use-now.mts";
import { setSwitcherOpen, useWorkspacesStore } from "./use-workspaces.mts";
import { attentionOf, isMultiWorkspace } from "./workspace-model.mts";

/**
 * 상태 바 주의 요약 (설계 4.6): "작업 공간 4 · 응답 중 1 · 승인 1", 승인·질문만 --warning. 누르면 전환기
 */
export const WorkspaceStatusItem: React.FC = () => {
  const snapshot = useWorkspacesStore((state) => state.snapshot);
  const now = useNow();
  const parts = attentionParts(attentionOf(snapshot), now);
  return isMultiWorkspace(snapshot) ? (
    <button
      type="button"
      data-component="WorkspaceStatusItem"
      onClick={() => setSwitcherOpen(true)}
      className="flex h-full items-center gap-1 px-2 text-caption text-fg-secondary hover:bg-hover hover:text-fg"
    >
      {parts.map((part, index) => (
        <span key={part.text} className={cn(part.warn && "text-warning")}>
          {index > 0 && <span className="text-fg-tertiary"> · </span>}
          {part.text}
        </span>
      ))}
    </button>
  ) : null;
};
