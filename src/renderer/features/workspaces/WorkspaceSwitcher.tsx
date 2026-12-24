import { isQuiet, workspaceStateText } from "#shared/domain/workspace-status.mts";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { cn } from "../../lib/cn.mts";
import { useNow } from "../../lib/use-now.mts";
import { Icon } from "../../theme/icons.tsx";
import { enterWorkspace, openNewWorkspaceSheet, setOverview, useWorkspacesStore } from "./use-workspaces.mts";
import { IdentityDot } from "./WorkspaceTile.tsx";
import { type WorkspaceRow, displayNameOf, switcherRowsOf, firstPromptOf } from "./workspace-model.mts";

// 상태 칩 (주의는 칩으로만 — 순서를 흔들지 않음, 4.3)
const StateChip: React.FC<{ readonly row: WorkspaceRow }> = ({ row }) => {
  const now = useNow();
  const tone =
    row.state.kind === "approval" || row.state.kind === "question" || isQuiet(row.state)
      ? "text-warning"
      : row.state.kind === "error"
        ? "text-danger"
        : row.state.kind === "running" || row.state.kind === "unseen"
          ? "text-accent"
          : "text-fg-tertiary";
  return <span className={cn("shrink-0 text-caption", tone)}>{workspaceStateText(row.state, now)}</span>;
};

/**
 * 작업 공간 전환기 목록 (4.3, 17-05): 최근 사용순, 행의 동작은 들어가기 하나
 * @param highlighted - ⌃Tab을 누르고 있는 동안 고른 행
 */
export const WorkspaceSwitcherList: React.FC<{
  readonly highlighted: number | null;
  readonly onDone: () => void;
}> = ({ highlighted, onDone }) => {
  const snapshot = useWorkspacesStore((state) => state.snapshot);
  const rows = switcherRowsOf(snapshot);
  return (
    <div data-component="WorkspaceSwitcher" className="flex w-(--switcher-w) flex-col gap-1">
      <div className="flex items-center gap-2 px-1 pb-1">
        <span className="flex-1 text-callout font-semibold">작업 공간으로 이동…</span>
        <button
          type="button"
          aria-label="새 작업 공간"
          onClick={() => {
            onDone();
            openNewWorkspaceSheet("");
          }}
          className="flex size-7 items-center justify-center rounded-md text-fg-secondary hover:bg-hover hover:text-fg"
        >
          <Icon concept="workspaceNew" size={12} />
        </button>
      </div>
      <span className="px-1 text-caption-2 text-fg-tertiary">최근 순</span>
      <ul role="listbox" aria-label="작업 공간" className="flex flex-col">
        {rows.map((row, index) => (
          <li key={row.info.id} role="option" aria-selected={index === highlighted || row.active}>
            <button
              type="button"
              onClick={() => {
                onDone();
                enterWorkspace(row.info.id);
              }}
              className={cn(
                "flex w-full flex-col rounded-md px-2 py-1 text-left text-callout hover:bg-hover",
                index === highlighted && "bg-accent-subtle hover:bg-accent-subtle",
              )}
            >
              <span className="flex h-control-sm w-full items-center gap-2">
                <IdentityDot color={row.info.color} />
                <span className="min-w-0 truncate text-fg">{displayNameOf(row.info)}</span>
                {row.info.note && (
                  <span title={row.info.note} className="flex shrink-0 text-warning">
                    <Icon concept="note" size={12} />
                    <span className="sr-only">메모: {row.info.note}</span>
                  </span>
                )}
                {row.active ? (
                  <span className="shrink-0 text-caption text-fg-tertiary">✓ 지금</span>
                ) : (
                  row.number !== null && (
                    <span className="shrink-0 text-caption text-fg-tertiary numeric">⌃{row.number}</span>
                  )
                )}
                <span className="flex-1" />
                <StateChip row={row} />
                <span className="max-w-(--switcher-branch-max) shrink-0 truncate text-caption text-fg-tertiary">
                  {row.info.branch}
                </span>
              </span>
              {/* 2줄째: 무엇을 하려고 시작했는지 (설계 v0.4 첫 요청) */}
              <span
                data-component="SwitcherFirstPrompt"
                className={cn(
                  "truncate pl-4 text-caption",
                  firstPromptOf(row) ? "text-fg-secondary" : "text-fg-tertiary",
                )}
              >
                {firstPromptOf(row) ?? "아직 요청 없음"}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => {
          onDone();
          setOverview(true);
        }}
        className="mt-1 flex h-control-md items-center gap-2 rounded-md border-t border-separator px-2 pt-1 text-callout text-fg-secondary hover:bg-hover hover:text-fg"
      >
        <span className="flex-1 text-left">모든 작업 공간 개요</span>
        <Kbd shortcut="view.workspaces" />
      </button>
    </div>
  );
};
