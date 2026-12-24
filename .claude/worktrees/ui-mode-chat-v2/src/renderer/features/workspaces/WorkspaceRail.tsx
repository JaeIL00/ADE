import { HoverCard, HoverCardContent, HoverCardTrigger } from "../../components/ui/HoverCard.tsx";
import { useCallback, useLayoutEffect } from "react";
import { workspaceStateText } from "#shared/domain/workspace-status.mts";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { cn } from "../../lib/cn.mts";
import { useNow } from "../../lib/use-now.mts";
import { Icon } from "../../theme/icons.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { type Sortable, useSortable } from "../../lib/use-sortable.mts";
import { popupWorkspaceMenu } from "./workspace-actions.mts";
import { openSettings } from "../settings/open-settings.mts";
import { useScope } from "../../stores/scope.mts";
import {
  enterWorkspace,
  openNewWorkspaceSheet,
  setOverview,
  useIsEntered,
  useWorkspacesStore,
} from "./use-workspaces.mts";
import { WorkspaceCardActions, WorkspaceSummary } from "./WorkspaceCard.tsx";
import { WorkspaceTile } from "./WorkspaceTile.tsx";
import { type WorkspaceRow, colorVarOf, isMultiWorkspace, railAriaLabelOf, railRowsOf } from "./workspace-model.mts";

// 끌어 놓을 자리 표시 (항목 사이 가로선)
const DropLine: React.FC<{ readonly edge: "top" | "bottom" }> = ({ edge }) => (
  <span
    aria-hidden
    data-component="RailDropLine"
    className={cn(
      "pointer-events-none absolute right-2 left-2 h-0 border-t-2 border-accent",
      edge === "top" ? "-top-px" : "-bottom-px",
    )}
  />
);

// 레일 항목 하나: 아이콘 + 왼쪽 막대(지금) + 300ms 뒤 hover 카드
// 워크트리만 끌어 옮김 (저장소 폴더 작업 공간은 맨 위 고정)
const RailItem: React.FC<{
  readonly row: WorkspaceRow;
  // 옮길 수 있으면 끌기 핸들러 (저장소 폴더 작업 공간은 null)
  readonly sortable: Pick<Sortable, "onPointerDown" | "onClickCapture"> | null;
  readonly dropEdge: "top" | "bottom" | null;
  readonly dragging: boolean;
}> = ({ row, sortable, dropEdge, dragging }) => {
  const now = useNow();
  const label = railAriaLabelOf(row, workspaceStateText(row.state, now));
  return (
    <HoverCard>
      <HoverCardTrigger
        render={
          <button
            type="button"
            role="tab"
            aria-selected={row.active}
            aria-label={label}
            data-workspace={row.info.id}
            data-state={row.state.kind}
            tabIndex={row.active ? 0 : -1}
            data-sortable-id={sortable ? row.info.id : undefined}
            data-dragging={dragging || undefined}
            onPointerDown={sortable?.onPointerDown}
            onClickCapture={sortable?.onClickCapture}
            onClick={() => enterWorkspace(row.info.id)}
            onContextMenu={(event) => {
              event.preventDefault();
              popupWorkspaceMenu(row.info, true);
            }}
            className={cn(
              "relative flex h-(--rail-item-h) w-full touch-none items-center justify-center rounded-lg outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent focus-visible:outline-solid",
              dragging && "opacity-50",
            )}
          />
        }
      >
        {row.active && (
          <span
            aria-hidden
            className="absolute top-1/2 left-0 h-7 w-(--rail-active-bar) -translate-y-1/2 rounded-r-full"
            style={{ backgroundColor: colorVarOf(row.info.color) }}
          />
        )}
        <WorkspaceTile row={row} />
        {dropEdge && <DropLine edge={dropEdge} />}
      </HoverCardTrigger>
      <HoverCardContent side="right" data-component="WorkspaceHoverCard" className="w-(--workspace-card-w)">
        <WorkspaceSummary row={row} />
        <WorkspaceCardActions row={row} />
      </HoverCardContent>
    </HoverCard>
  );
};

/**
 * 레일 자리 (작업 공간 틀 안, 액티비티 바 왼쪽): 창에 하나뿐인 레일이 들어간 틀의 이 자리에 붙음
 * 들어간 틀에 자리가 있음을 알림 (그리기 전에 맞춤: 자리 없는 틀로 들어가면 레일도 바로 없음)
 */
export const WorkspaceRailSlot: React.FC = () => {
  const id = useScope().id;
  const entered = useIsEntered();
  const multi = useWorkspacesStore((state) => isMultiWorkspace(state.snapshot));
  useLayoutEffect(() => {
    multi && entered && useWorkspacesStore.setState({ railSlot: id });
    return () => {
      useWorkspacesStore.getState().railSlot === id && useWorkspacesStore.setState({ railSlot: null });
    };
  }, [id, entered, multi]);
  return multi ? <div aria-hidden data-rail-slot className="w-(--rail-w) shrink-0 workspace-rail-slot" /> : null;
};

/**
 * 작업 공간 레일 (설계 4.4, 층 1): 창 맨 왼쪽 52px. 두 번째 작업 공간이 생길 때만 보임
 * 창에 하나 (작업 공간 틀 밖): 들어가도 같은 요소라 스크롤·hover·배지 깜빡임이 이어짐 (MOTION-UX-RESEARCH 5장 A안)
 * 등장 애니메이션 없음: 틀마다 있던 때 들어갈 때마다 다시 재생됐음 (MOTION-UX-RESEARCH 1장)
 */
export const WorkspaceRail: React.FC = () => {
  const snapshot = useWorkspacesStore((state) => state.snapshot);
  const anchored = useWorkspacesStore((state) => state.railSlot !== null);
  const rows = railRowsOf(snapshot);
  // 옮길 수 있는 항목: 워크트리 작업 공간 (저장소 폴더 작업 공간은 맨 위 고정)
  const movable = rows.filter((row) => !row.info.isPrimary).map((row) => row.info.id);
  const onReorder = useCallback(
    (ids: readonly string[]) => void (hasAdeBridge() && window.ade.invoke("workspaces.reorder", { ids: [...ids] })),
    [],
  );
  const { dragging, slot, bindContainer, onPointerDown, onClickCapture } = useSortable(movable, "y", onReorder);
  const handlers = { onPointerDown, onClickCapture };
  // 자리 표시: n번째 옮길 항목 앞이면 그 항목 위, 맨 끝이면 마지막 항목 아래
  const dropEdgeOf = (id: string): "top" | "bottom" | null => {
    const index = movable.indexOf(id);
    return slot === null || index < 0
      ? null
      : slot === index
        ? "top"
        : slot === movable.length && index === movable.length - 1
          ? "bottom"
          : null;
  };
  // ↑↓로 레일 안에서 이동, ⏎는 버튼 기본 동작(들어가기)
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")];
    const index = tabs.indexOf(document.activeElement as HTMLElement);
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    step !== 0 && event.preventDefault();
    step !== 0 && tabs[(index + step + tabs.length) % tabs.length]?.focus();
  };
  return isMultiWorkspace(snapshot) && anchored ? (
    <nav
      data-component="WorkspaceRail"
      aria-label="작업 공간"
      // z-10: DOM에서 뒤에 오는 틀의 relative 행이 위에 그려져 포인터를 가로채지 않게 (팝업은 body 포털이라 그 위)
      className="workspace-rail-anchored z-10 flex w-(--rail-w) flex-col items-center gap-stack-xs border-r border-separator py-2"
    >
      <Tooltip label="모든 작업 공간 개요" shortcut="view.workspaces">
        <button
          type="button"
          aria-label="모든 작업 공간 개요"
          aria-pressed={snapshot.overview}
          onClick={() => setOverview(!snapshot.overview)}
          className={cn(
            "flex size-(--rail-tile) items-center justify-center rounded-lg text-fg-secondary hover:bg-hover hover:text-fg",
            snapshot.overview && "bg-pressed text-fg",
          )}
        >
          <Icon concept="workspaceOverview" size={16} />
        </button>
      </Tooltip>
      <span aria-hidden className="h-px w-6 bg-separator" />
      {/* 새 작업 공간은 목록 바로 아래를 따라 내려감: 맨 아래 설정과 묶여 액티비티 바 버튼과 한 덩어리로 읽히지 않게 */}
      <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-stack-xs overflow-y-auto">
        <div
          role="tablist"
          aria-orientation="vertical"
          aria-label="작업 공간 목록"
          onKeyDown={onKeyDown}
          ref={bindContainer}
          className="flex w-full flex-col"
        >
          {rows.map((row) => (
            <RailItem
              key={row.info.id}
              row={row}
              sortable={row.info.isPrimary ? null : handlers}
              dropEdge={dropEdgeOf(row.info.id)}
              dragging={dragging === row.info.id}
            />
          ))}
        </div>
        <Tooltip label="새 작업 공간" shortcut="workspace.new">
          <button
            type="button"
            aria-label="새 작업 공간"
            onClick={() => openNewWorkspaceSheet("")}
            className="flex size-(--rail-tile) items-center justify-center rounded-lg text-fg-secondary hover:bg-hover hover:text-fg"
          >
            <Icon concept="workspaceNew" size={16} />
          </button>
        </Tooltip>
      </div>
      <span aria-hidden className="h-px w-6 bg-separator" />
      {/* 층 1(밖)의 톱니 = 앱 설정 (DS 9.4: 톱니는 앱에 하나). 작업 공간 설정은 액티비티 바·작업 공간 메뉴 */}
      <Tooltip label="설정" shortcut="app.settings">
        <button
          type="button"
          aria-label="설정"
          onClick={() => openSettings(undefined, "global")}
          className="flex size-(--rail-tile) items-center justify-center rounded-lg text-fg-secondary hover:bg-hover hover:text-fg"
        >
          <Icon concept="settings" size={16} />
        </button>
      </Tooltip>
    </nav>
  ) : null;
};
