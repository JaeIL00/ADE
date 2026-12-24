import { DelayedLoading } from "../../components/ui/DelayedLoading.tsx";
import { ScopeHead } from "../workspaces/ScopeHead.tsx";
import { InlineError } from "../../components/ui/InlineError.tsx";
import { EmptyState } from "../../components/ui/EmptyState.tsx";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef, useState } from "react";
import type { SessionListItem } from "#shared/domain/session.mts";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { useNow } from "../../lib/use-now.mts";
import { useForkSession, useSessions, useUpdateSessionMeta } from "../../queries/sessions.mts";
import { useChatStore } from "../../stores/chat.mts";
import { Icon } from "../../theme/icons.tsx";
import type { AgentClient } from "../chat/use-chat-controller.mts";
import {
  type SessionGroup,
  draftSessionRowOf,
  flattenGroups,
  groupSessions,
  sessionsEmptyOf,
} from "./session-list-model.mts";
import { Button } from "../../components/ui/Button.tsx";
import { DraftSessionRow, SessionRow } from "./SessionRow.tsx";
import { invokeMain } from "../explorer/use-path-actions.mts";

export type SessionsPanelProps = {
  readonly client: AgentClient | null;
  readonly cwd: string;
  readonly onResume: (sessionId: string) => void;
  readonly onNewChat: () => void;
  readonly onError: (message: string) => void;
  // 짧은 완료 알림 (세션 ID 복사함 — 탐색기 경로 복사와 같은 토스트)
  readonly onNotify?: (title: string) => void;
  // 보관 후 되돌리기 토스트
  readonly onArchived: (title: string, undo: () => void) => void;
  // 지금 브랜치 (저장소가 아니면 null)
  readonly currentBranch: string | null;
  // 목록 위에 더 그릴 것 (겹친 대화 팝오버의 열린 탭): 검색어를 받아 거름, 행 버튼에 data-session-open을 달면 ↑↓가 이어짐
  readonly lead?: (query: string) => React.ReactNode;
  // 다른 탭에 열린 대화 (행에 "탭에 열림")
  readonly openInTabs?: ReadonlySet<string>;
};

// 가상 스크롤 추정 높이 (실제 높이는 measureElement로 측정): 그룹 제목, 대화 행(DS 11.15 52px)
const HEADER_HEIGHT = 28;
const ROW_HEIGHT = 52;

const headerButton =
  "relative flex size-control-sm items-center justify-center rounded-md text-fg-secondary hit-area hover:bg-hover";

// 날짜 그룹 목록 (가상 스크롤: 보이는 행만 DOM에)
const SessionList: React.FC<{
  readonly groups: readonly SessionGroup[];
  readonly render: (
    item: SessionListItem,
    placement: {
      readonly style: React.CSSProperties;
      readonly rowRef: (el: HTMLLIElement | null) => void;
      readonly index: number;
    },
  ) => React.ReactNode;
}> = ({ groups, render }) => {
  const rows = flattenGroups(groups);
  const scrollRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual은 매 렌더 새 함수를 반환하는 것이 정상
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => (rows[index]?.kind === "header" ? HEADER_HEIGHT : ROW_HEIGHT),
    getItemKey: (index) => rows[index]?.key ?? index,
    overscan: 8,
  });
  return (
    <div
      ref={scrollRef}
      data-component="SessionList"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2"
    >
      <ul aria-label="대화" className="relative w-full shrink-0" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((virtual) => {
          const row = rows[virtual.index];
          const placement = {
            style: { position: "absolute", insetInline: 0, top: 0, transform: `translateY(${virtual.start}px)` },
            rowRef: virtualizer.measureElement,
            index: virtual.index,
          } as const;
          return row?.kind === "header" ? (
            <li
              key={row.key}
              ref={placement.rowRef}
              data-index={virtual.index}
              role="presentation"
              style={placement.style}
            >
              {/* 바깥 4 + 안쪽 8 = 정렬선 A 12px (행 글자·헤더·검색 필드와 같은 선, DS 5.6) */}
              <h3 className="px-4 pt-2 pb-1 section-label">{row.label}</h3>
            </li>
          ) : row ? (
            render(row.item, placement)
          ) : null;
        })}
      </ul>
    </div>
  );
};

/**
 * 대화 목록 패널 (M3-03, DS 11.15): 검색 + 날짜 그룹, 클릭하면 이어가기
 * 원본은 ~/.claude/projects JSONL (터미널 claude --resume과 공유), 제목·고정·보관만 앱이 저장
 */
export const SessionsPanel: React.FC<SessionsPanelProps> = ({
  client,
  cwd,
  onResume,
  onNewChat,
  onError,
  onNotify,
  onArchived,
  currentBranch,
  lead,
  openInTabs,
}) => {
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const sessions = useSessions(client, cwd);
  const updateMeta = useUpdateSessionMeta(cwd, onError);
  const fork = useForkSession(client, cwd, onError);
  // 지금 대화 (실행 표시 기준)와 선택 표시: 불러오는 중이면 고른 대화가 바로 선택 (목업 10-08)
  const liveId = useChatStore((state) => state.session?.id ?? state.resumed?.sessionId ?? null);
  const activeId = useChatStore((state) => state.loadingSession) ?? liveId;
  const running = useChatStore((state) => state.running);
  // 상대 시각·날짜 그룹의 기준: 흐르는 지금 (목록을 받은 시각이면 다시 받기 전까지 "방금"·"오늘"이 그대로였음, MM)
  const now = useNow();
  const groups = groupSessions(sessions.data ?? [], { query, showArchived, now });
  const archivedCount = (sessions.data ?? []).filter((item) => item.archived).length;
  const empty = sessionsEmptyOf(sessions.data ?? [], query, showArchived);
  // 지금 대화가 목록에 아직 없으면 맨 위에 임시 행 (목업 10-09)
  const firstPrompt = useChatStore((state) => state.turns.find((turn) => turn.userText !== null)?.userText ?? null);
  const loading = useChatStore((state) => state.loadingSession !== null);
  const draft = sessions.data
    ? draftSessionRowOf({ items: sessions.data, liveId, firstPrompt, query, showArchived, loading })
    : null;
  // 키보드 (목업 10-03a): 검색 필드 ↓ → 첫 결과, 행 사이 ↑↓, 첫 행에서 ↑ → 검색 필드, Esc는 검색어 지우기 → 한 번 더 필드에서 나감
  const searchRef = useRef<HTMLInputElement>(null);
  // 행 모으기는 패널 전체에서: lead(열린 탭) 행과 목록 행이 한 줄로 이어짐
  const root = useRef<HTMLDivElement>(null);
  const rowButtons = (): readonly HTMLButtonElement[] => [
    ...(root.current?.querySelectorAll<HTMLButtonElement>("button[data-session-open]") ?? []),
  ];
  const onSearchKey = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    const down = event.key === "ArrowDown" && rowButtons().length > 0;
    const escape = event.key === "Escape";
    (down || escape) && event.preventDefault();
    down && rowButtons()[0]?.focus();
    escape && (query === "" ? event.currentTarget.blur() : setQuery(""));
  };
  const onListKey = (event: React.KeyboardEvent): void => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    const buttons = rowButtons();
    // 검색 필드의 ↓도 여기로 올라오므로 행에서 누른 키만
    const current = buttons.findIndex((button) => button === event.target);
    const target = step === 0 || current < 0 ? undefined : current + step;
    target !== undefined && event.preventDefault();
    target !== undefined && (target < 0 ? searchRef.current?.focus() : buttons[target]?.focus());
  };
  // 보관할 때마다 늘어남: 보관함 개수를 다시 그려 강조를 처음부터 (목업 10-06)
  const [archiveFlash, setArchiveFlash] = useState(0);

  const toggleArchive = (item: SessionListItem): void => {
    void updateMeta(item.sessionId, { archived: !item.archived }).then((done) => {
      const archived = done && !item.archived;
      archived && setArchiveFlash((count) => count + 1);
      archived && onArchived(item.title, () => void updateMeta(item.sessionId, { archived: false }));
    });
  };

  return (
    <div ref={root} onKeyDown={onListKey} data-component="SessionsPanel" className="flex min-h-0 flex-1 flex-col">
      {lead?.(query)}
      <header className="flex h-bar-md shrink-0 items-center gap-1 pr-4 pl-inset-panel section-label">
        {showArchived ? (
          // 보관함 (SS-07, 목업 10): 한 단계 들어간 화면이라 왼쪽에 돌아가기 (같은 아이콘을 다시 눌러 나오던 토글 대신)
          <button
            type="button"
            onClick={() => setShowArchived(false)}
            className="-ml-1 flex h-control-sm items-center gap-1 rounded-md px-1 hover:bg-hover hover:text-fg"
          >
            <Icon concept="back" size={12} />
            대화 목록
          </button>
        ) : (
          <span>대화 목록</span>
        )}
        <span className="flex-1 text-center">{showArchived ? "보관함" : ""}</span>
        <Tooltip label="새 대화" shortcut="chat.new">
          <button type="button" aria-label="새 대화" onClick={onNewChat} className={headerButton}>
            <Icon concept="newChat" size={16} />
          </button>
        </Tooltip>
      </header>
      {/* 범위 머리 (설계 4.8): 이 패널은 지금 작업 공간만 */}
      <ScopeHead />
      <div className="px-inset-panel pb-2">
        {/* 코드 검색·공용 Input과 같은 표면: sunken은 라이트 창 배경과 같은 색이라 필드가 보이지 않았음 */}
        <input
          type="search"
          aria-label="대화 검색"
          placeholder="제목·첫 프롬프트 검색"
          ref={searchRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onSearchKey}
          className="h-control-sm w-full rounded-md border border-separator-strong bg-surface-raised px-2 text-callout text-fg placeholder:text-fg-tertiary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent"
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        {draft && (
          <div className="px-2 pb-1">
            <DraftSessionRow row={draft} running={running} />
          </div>
        )}
        {sessions.isPending ? (
          <DelayedLoading>
            <p className="px-inset-panel text-callout text-fg-tertiary">불러오는 중…</p>
          </DelayedLoading>
        ) : sessions.isError ? (
          <div className="px-inset-panel">
            <InlineError
              component="SessionsError"
              message="대화 목록을 읽지 못했습니다."
              detail={(sessions.error as { readonly message?: string } | null)?.message}
              onRetry={() => void sessions.refetch()}
              retrying={sessions.isFetching}
            />
          </div>
        ) : groups.length === 0 && draft === null ? (
          // 빈 목록도 빈 상태 공통 구조. 모두 보관했거나 다른 쪽에 맞는 대화가 있으면 그쪽을 알려 줌 (목업 10-03b·10-06)
          <EmptyState
            component="SessionsEmpty"
            icon={empty.icon}
            title={empty.title}
            description={empty.description}
            actions={
              empty.elsewhere && <Button onClick={() => setShowArchived(!showArchived)}>{empty.elsewhere}</Button>
            }
          />
        ) : (
          <SessionList
            groups={groups}
            render={(item, placement) => (
              <SessionRow
                key={item.sessionId}
                {...placement}
                item={item}
                query={query}
                now={now}
                currentBranch={currentBranch}
                active={item.sessionId === activeId}
                openInTab={openInTabs?.has(item.sessionId) ?? false}
                running={running && item.sessionId === liveId}
                onOpen={(sessionId) => sessionId !== activeId && onResume(sessionId)}
                onRename={(sessionId, title) => void updateMeta(sessionId, { title })}
                onTogglePin={(target) => void updateMeta(target.sessionId, { pinned: !target.pinned })}
                onToggleArchive={toggleArchive}
                // 분기한 대화를 바로 엶 (실행 중이면 이어가기와 같은 전환 확인)
                onFork={(target) => void fork(target).then((sessionId) => sessionId && onResume(sessionId))}
                onReveal={(sessionId) =>
                  void invokeMain(() => window.ade.invoke("sessions.reveal", { cwd, sessionId })).then(
                    (error) => error && onError(error),
                  )
                }
                onCopyId={(sessionId) =>
                  void invokeMain(() => window.ade.invoke("clipboard.writeText", { text: sessionId })).then((error) =>
                    error ? onError(error) : onNotify?.("세션 ID 복사함"),
                  )
                }
              />
            )}
          />
        )}
      </div>
      {/* 보관함 진입점 (SS-07, 목업 10): 목록 아래 고정, 보관한 대화가 있을 때만 개수와 함께
          (머리의 보관 아이콘은 "이 대화 보관"으로 읽혀 들어가는 길로 보이지 않았음) */}
      {!showArchived && archivedCount > 0 && (
        <button
          type="button"
          data-component="ArchiveEntry"
          onClick={() => setShowArchived(true)}
          className="mt-auto flex h-bar-md shrink-0 items-center gap-2 bg-hover px-inset-panel text-callout text-fg-secondary hover:text-fg"
        >
          <Icon concept="archive" size={12} />
          보관함
          <span
            key={archiveFlash}
            data-archive-flash={archiveFlash > 0 || undefined}
            className="text-fg-tertiary numeric"
          >
            {archivedCount}
          </span>
          <span className="flex-1" />
          <Icon concept="expand" size={12} className="text-fg-tertiary" />
        </button>
      )}
    </div>
  );
};
