import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { GRID_GAP, type GridSize, gridLayoutOf, gridRowsOf } from "#shared/domain/workspace-grid.mts";
import { isQuiet, workspaceStateText } from "#shared/domain/workspace-status.mts";
import { resetLabel } from "#shared/domain/usage.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/Popover.tsx";
import { useQueryClients } from "../../app/query-clients.mts";
import { cn } from "../../lib/cn.mts";
import { useNow } from "../../lib/use-now.mts";
import { ChatScopeContext, ScopeContext, chatScopeFor, scopeFor } from "../../stores/scope.mts";
import { useStore } from "zustand";
import { Icon } from "../../theme/icons.tsx";
import { ChatCell } from "./ChatCell.tsx";
import { archive, forget, restore } from "./workspace-actions.mts";
import { enterWorkspace, openNewWorkspaceSheet, setOverview, useWorkspacesStore } from "./use-workspaces.mts";
import { FirstPrompt, WorkspaceCardActions } from "./WorkspaceCard.tsx";
import { IdentityDot } from "./WorkspaceTile.tsx";
import { overviewGroupsOf } from "./overview-model.mts";
import { type WorkspaceRow, displayNameOf, firstPromptOf, planLineOfRow } from "./workspace-model.mts";
import { LoadingText } from "../../components/ui/Spinner.tsx";

// 상태 글자 색 (DS 상태 토큰, 레일·카드와 같음)
const STATE_TONE: Readonly<Record<string, string>> = {
  approval: "text-warning",
  question: "text-warning",
  error: "text-danger",
  rateLimit: "text-info",
  running: "text-accent",
  setup: "text-info",
  unseen: "text-accent",
};

/**
 * 칸 머리: 정체성 색 점 · 브랜치 · 상태 · 첫 요청 · 출시 단계 — 누르면 들어가기
 */
const CellHead: React.FC<{ readonly row: WorkspaceRow }> = ({ row }) => {
  const now = useNow();
  const { info, state, runtime } = row;
  const resetText = state.kind === "rateLimit" && state.resetAt ? resetLabel(state.resetAt, now) : null;
  const steps = runtime?.ship?.steps ?? [];
  // 급한 상태(승인·질문·오류·한도·준비)가 없으면 계획 줄 (목업 24-14)
  const plan = planLineOfRow(row);
  return (
    <button
      type="button"
      data-component="WorkspaceCellHead"
      onClick={() => enterWorkspace(info.id)}
      aria-label={`${displayNameOf(info)}에 들어가기`}
      className="flex shrink-0 flex-col gap-px border-b border-separator px-inset-card py-2 text-left hover:bg-hover"
    >
      <span className="flex items-center gap-2">
        <IdentityDot color={info.color} />
        <span className="min-w-0 truncate text-callout font-semibold text-fg">{displayNameOf(info)}</span>
        {info.base && <span className="min-w-0 truncate text-caption text-fg-tertiary">← {info.base}</span>}
        <span className="flex-1" />
        {plan ? (
          <span className="min-w-0 truncate text-caption text-fg-secondary">
            {plan.goal} · {plan.where}
            {plan.suggestions > 0 && <span className="text-accent"> · Claude 제안 {plan.suggestions}</span>}
          </span>
        ) : (
          <span
            className={cn(
              "shrink-0 text-caption",
              isQuiet(state) ? "text-warning" : (STATE_TONE[state.kind] ?? "text-fg-tertiary"),
            )}
          >
            {workspaceStateText(state, now, resetText)}
          </span>
        )}
        <span className="shrink-0 text-caption text-fg-tertiary">들어가기 ⏎</span>
      </span>
      {info.note && (
        <span
          data-component="WorkspaceCellNote"
          title={info.note}
          className="flex min-w-0 items-center gap-1 text-caption text-fg"
        >
          <Icon concept="note" size={12} className="shrink-0 text-warning" />
          <span className="min-w-0 truncate">{info.note}</span>
        </span>
      )}
      <FirstPrompt text={firstPromptOf(row)} lines={1} />
      {steps.length > 0 && (
        <span className="truncate text-caption text-fg-secondary">{steps.map((step) => step.label).join(" › ")}</span>
      )}
    </button>
  );
};

/**
 * 칸 하나: 그 작업 공간 범위(스토어·쿼리 캐시)를 씌워 실시간 대화를 그대로 그림
 * 몸통 빈 곳을 두 번 누르면 들어가기 (스크롤·승인·질문은 그 자리에서)
 */
const GridCell: React.FC<{ readonly row: WorkspaceRow; readonly current: boolean }> = ({ row, current }) => {
  const scope = scopeFor(row.info.id);
  // 대화는 첫 탭 것 (탭 순서를 바꾸면 맨 앞으로 옮긴 탭)
  const firstChatId = useStore(scope.tabs, (state) => state.ids[0] ?? state.active);
  const firstChat = chatScopeFor(scope, firstChatId);
  const queryClient = useQueryClients((state) => state.byScope[row.info.id] ?? null);
  const body = row.info.missing ? (
    <div className="flex flex-1 items-center px-inset-card">
      <WorkspaceCardActions row={row} />
    </div>
  ) : queryClient ? (
    <QueryClientProvider client={queryClient}>
      <ChatScopeContext.Provider value={firstChat}>
        <ChatCell lastText={row.runtime?.status.lastText ?? null} />
      </ChatScopeContext.Provider>
    </QueryClientProvider>
  ) : (
    <div className="flex flex-1 items-center justify-center text-caption text-fg-tertiary">
      <LoadingText>여는 중…</LoadingText>
    </div>
  );
  return (
    <ScopeContext.Provider value={scope}>
      <article
        data-component="WorkspaceGridCell"
        data-workspace={row.info.id}
        data-state={row.state.kind}
        onDoubleClick={(event) => event.target === event.currentTarget && enterWorkspace(row.info.id)}
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-surface-raised elevation-sm",
          current ? "border-(--cell-ring)" : "border-separator",
        )}
        style={current ? ({ "--cell-ring": `var(--ws-${row.info.color})` } as React.CSSProperties) : undefined}
      >
        <CellHead row={row} />
        {body}
      </article>
    </ScopeContext.Provider>
  );
};

// 그리드 영역 크기 (창 크기·패널이 바뀌면 다시)
const useSize = (ref: React.RefObject<HTMLElement | null>): GridSize => {
  const [size, setSize] = useState<GridSize>({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    const observer = element
      ? new ResizeObserver(([entry]) =>
          entry ? setSize({ width: entry.contentRect.width, height: entry.contentRect.height }) : undefined,
        )
      : null;
    element && observer?.observe(element);
    return () => observer?.disconnect();
  }, [ref]);
  return size;
};

/**
 * 보관됨·정리할 수 있음 (그리드 머리의 팝오버)
 */
const ArchivedPopover: React.FC<{ readonly groups: ReturnType<typeof overviewGroupsOf> }> = ({ groups }) => {
  const count = groups.archived.length + groups.cleanable.length;
  return count > 0 ? (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="plain" data-component="GridArchived">
            보관됨 {groups.archived.length}
            {groups.cleanable.length > 0 ? ` · 정리할 수 있음 ${groups.cleanable.length}` : ""}
          </Button>
        }
      />
      <PopoverContent side="bottom" material="solid" className="flex w-sheet max-w-none flex-col gap-stack-sm">
        {groups.cleanable.length > 0 && (
          <section aria-label="정리할 수 있음" className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <h3 className="text-headline text-fg">정리할 수 있음 ({groups.cleanable.length})</h3>
              <span className="flex-1" />
              <Button
                size="sm"
                variant="secondary"
                onClick={() => groups.cleanable.forEach((row) => void archive(row.info.id, false))}
              >
                모두 보관
              </Button>
            </div>
            <span className="text-caption text-fg-tertiary">PR이 병합되고 7일 넘게 활동이 없음</span>
          </section>
        )}
        {groups.archived.length > 0 && (
          <section aria-label="보관됨" className="flex flex-col gap-1">
            <h3 className="text-headline text-fg">보관됨 ({groups.archived.length})</h3>
            <ul className="flex flex-col gap-1">
              {groups.archived.map((info) => (
                <li key={info.id} className="flex items-center gap-2 text-callout">
                  <IdentityDot color={info.color} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-fg">{info.name}</span>
                    {/* 무슨 작업이었는지: 보관 때 남긴 PR 제목 → 메모 → 처음 맡긴 일 */}
                    {(info.summary ?? info.note ?? info.firstPrompt) && (
                      <span
                        data-component="ArchivedSummary"
                        title={info.summary ?? info.note ?? info.firstPrompt ?? undefined}
                        className="truncate text-caption text-fg-tertiary"
                      >
                        {info.summary ?? info.note ?? info.firstPrompt}
                      </span>
                    )}
                  </span>
                  <span className="text-caption text-fg-tertiary">
                    {info.deleted ? "삭제함 · 대화 기록만" : info.branch}
                  </span>
                  {!info.deleted && (
                    <Button size="sm" variant="secondary" onClick={() => void restore(info.id)}>
                      다시 열고 들어가기
                    </Button>
                  )}
                  <Button size="sm" variant="plain" onClick={() => void forget(info.id)}>
                    목록에서 제거
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </PopoverContent>
    </Popover>
  ) : null;
};

/**
 * 모든 작업 공간 (설계 v0.4 4.7): 작업 공간마다 실시간 대화 칸 — 수에 맞춰 화면을 꽉 채우고, 최소 크기 아래면 세로 스크롤
 * 층 1(작업 공간 밖) 화면이라 여러 대화를 함께 보임. 칸에서는 보기·승인·질문만, 입력은 들어가서
 * Esc 또는 ▦로 방금 있던 작업 공간으로
 */
export const WorkspacesGrid: React.FC = () => {
  const snapshot = useWorkspacesStore((state) => state.snapshot);
  const now = useNow();
  const groups = overviewGroupsOf(snapshot, now);
  const rows = [...groups.active, ...groups.cleanable];
  const areaRef = useRef<HTMLDivElement>(null);
  const size = useSize(areaRef);
  const layout = gridLayoutOf(rows.length, size);
  // 방금 있던 작업 공간 (기록의 맨 앞)
  const current = snapshot.history[0] ?? snapshot.activeId;
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      event.key === "Escape" && setOverview(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <section
      data-component="WorkspacesGrid"
      aria-label="모든 작업 공간"
      className="flex min-h-0 flex-1 flex-col gap-stack-sm p-inset-panel"
    >
      <header className="flex shrink-0 items-center gap-4">
        <h2 className="text-headline text-fg">모든 작업 공간</h2>
        <span className="text-caption text-fg-tertiary numeric">{rows.length}개</span>
        <span className="flex-1" />
        <ArchivedPopover groups={groups} />
        <Button variant="secondary" onClick={() => openNewWorkspaceSheet("")}>
          <Icon concept="workspaceNew" size={12} />새 작업 공간
        </Button>
        <Button variant="plain" onClick={() => setOverview(false)}>
          닫기 · Esc
        </Button>
      </header>
      <div
        ref={areaRef}
        data-component="WorkspacesGridArea"
        data-cols={layout.cols}
        data-scroll={layout.scroll ? "" : undefined}
        className={cn("min-h-0 flex-1", layout.scroll ? "snap-y snap-mandatory overflow-y-auto" : "overflow-hidden")}
      >
        {size.height > 0 && (
          <div className="flex flex-col" style={{ gap: GRID_GAP }}>
            {gridRowsOf(rows, layout.cols).map((line) => (
              <div
                key={line.map((row) => row.info.id).join(" ")}
                className="flex shrink-0 snap-start"
                style={{ gap: GRID_GAP, height: layout.cellHeight }}
              >
                {line.map((row) => (
                  <GridCell key={row.info.id} row={row} current={row.info.id === current} />
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
