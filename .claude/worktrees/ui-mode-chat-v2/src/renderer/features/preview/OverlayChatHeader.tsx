import { useEffect, useRef, useState } from "react";
import type { SessionListItem } from "#shared/domain/session.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/Popover.tsx";
import { cn } from "../../lib/cn.mts";
import { useChatStore } from "../../stores/chat.mts";
import { useChatConfigStore } from "../../stores/chat-config.mts";
import { type WorkspaceScope, chatScopeFor, useChatScope, useScope } from "../../stores/scope.mts";
import { Icon } from "../../theme/icons.tsx";
import { CloseBusyTabDialog, TabStatusIcon, tabLabelOf, useTabState } from "../chat-tabs/ChatTabStrip.tsx";
import {
  activateChatTab,
  closeChatTab,
  sessionIdOf,
  tabSessionsOf,
  useAddChatTab,
  useChatTabs,
} from "../chat-tabs/chat-tabs.mts";
import { refreshResources } from "../resources/use-resources.mts";
import { type SessionsPanelProps, SessionsPanel } from "../sessions/SessionsPanel.tsx";
import { DONE_MS, openTabsMatching, overlayTitleOf } from "./preview-model.mts";

type OverlayChatHeaderProps = {
  readonly sessions: readonly SessionListItem[];
  readonly onCollapse: () => void;
  // 대화 목록 팝오버 안 SessionsPanel (사이드 대화 목록과 같은 값, onResume은 이어가기 공용 규칙)
  readonly panel: Omit<SessionsPanelProps, "lead" | "openInTabs">;
  // 팝오버 높이 min(560, 대화 높이 − 48) (V2 3.3)
  readonly popoverHeight: number;
};

type OpenTab = { readonly chat: WorkspaceScope; readonly name: string };

type OpenTabRowProps = OpenTab & {
  readonly current: boolean;
  readonly onPick: () => void;
  readonly onClose: (busy: boolean) => void;
};

// 열린 탭 한 행: 상태 아이콘 · 이름 · 지금 탭 "현재" · hover ×
const OpenTabRow: React.FC<OpenTabRowProps> = ({ chat, name, current, onPick, onClose }) => {
  const { running, waiting, queued } = useTabState(chat);
  return (
    <li className="group flex h-bar-md items-center rounded-md hover:bg-hover">
      <button
        type="button"
        data-session-open
        aria-current={current || undefined}
        onClick={onPick}
        className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-callout text-fg outline-accent focus-visible:outline-2"
      >
        <TabStatusIcon running={running} waiting={waiting} queued={queued} />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {current && (
          <Badge tone="neutral" className="shrink-0">
            현재
          </Badge>
        )}
      </button>
      <button
        type="button"
        aria-label={`${name} 닫기`}
        onClick={() => onClose(running || waiting || queued)}
        className="mr-1 flex size-control-sm shrink-0 items-center justify-center rounded-md text-fg-secondary opacity-0 group-hover:opacity-100 hover:bg-pressed focus-visible:opacity-100"
      >
        <Icon concept="close" size={12} />
      </button>
    </li>
  );
};

type OpenTabsProps = {
  readonly tabs: readonly OpenTab[];
  readonly active: string;
  readonly query: string;
  readonly onPick: (chat: WorkspaceScope) => void;
  readonly onClose: (chat: WorkspaceScope, busy: boolean) => void;
};

// 열린 탭 섹션 (V2 3.3): 탭 1개거나 검색에 맞는 탭이 없으면 그리지 않음
const OpenTabs: React.FC<OpenTabsProps> = ({ tabs, active, query, onPick, onClose }) => {
  const shown = openTabsMatching(tabs, query);
  return tabs.length < 2 || shown.length === 0 ? null : (
    <section aria-label="열린 탭" className="flex shrink-0 flex-col border-b border-separator pb-1">
      <h3 className="px-inset-panel pt-2 pb-1 section-label">열린 탭</h3>
      <ul className="flex max-h-(--open-tabs-max-h) flex-col overflow-y-auto px-2">
        {shown.map((tab) => (
          <OpenTabRow
            key={tab.chat.id}
            {...tab}
            current={tab.chat.id === active}
            onPick={() => onPick(tab.chat)}
            onClose={(busy) => onClose(tab.chat, busy)}
          />
        ))}
      </ul>
    </section>
  );
};

type SessionsPopoverBodyProps = {
  readonly sessions: readonly SessionListItem[];
  readonly panel: Omit<SessionsPanelProps, "lead" | "openInTabs">;
  readonly onDone: () => void;
  readonly onCloseTab: (chat: WorkspaceScope, busy: boolean) => void;
};

// 팝오버 안: 열린 탭 + SessionsPanel 그대로 (열려 있을 때만 그려 탭마다 세션 id를 그때 읽음)
const SessionsPopoverBody: React.FC<SessionsPopoverBodyProps> = ({ sessions, panel, onDone, onCloseTab }) => {
  const scope = useScope();
  const { ids, active } = useChatTabs();
  const tabSessions = tabSessionsOf(scope);
  const tabs = ids.map((id, index): OpenTab => {
    const chat = chatScopeFor(scope, id);
    const sessionId = tabSessions.find((tab) => tab.id === id)?.sessionId ?? null;
    const title = sessions.find((item) => item.sessionId === sessionId)?.title ?? null;
    return { chat, name: title ?? tabLabelOf(useChatStore.of(chat).getState()) ?? `대화 ${index + 1}` };
  });
  const openInTabs = new Set(
    tabSessions.flatMap((tab) => (tab.id !== active && tab.sessionId !== null ? [tab.sessionId] : [])),
  );
  return (
    <SessionsPanel
      {...panel}
      // 고르면 닫힘 (전환 확인을 취소해도 닫힘, V2 4장)
      onResume={(sessionId) => {
        onDone();
        panel.onResume(sessionId);
      }}
      onNewChat={() => {
        onDone();
        panel.onNewChat();
      }}
      openInTabs={openInTabs}
      lead={(query) => (
        <OpenTabs
          tabs={tabs}
          active={active}
          query={query}
          onPick={(chat) => {
            onDone();
            activateChatTab(scope, chat.id);
          }}
          onClose={onCloseTab}
        />
      )}
    />
  );
};

/**
 * 겹친 대화 머리 한 줄 (V2 C5·3.2): [상태 · 제목 ▾ · 탭 N] … [전체 허용] [+] [─]
 * UI 모드에서 탭 막대·ChatHeader·개요 열 대신 (제목이 한 번만 보이게)
 */
export const OverlayChatHeader: React.FC<OverlayChatHeaderProps> = ({ sessions, onCollapse, panel, popoverHeight }) => {
  const scope = useScope();
  const chat = useChatScope();
  const { label, running, waiting, queued } = useTabState(chat);
  const tabCount = useChatTabs().ids.length;
  const add = useAddChatTab();
  const sessionId = useChatStore(sessionIdOf);
  const bypass = useChatConfigStore((state) => state.settings.permissionMode === "bypassPermissions");
  const title = overlayTitleOf(sessions.find((item) => item.sessionId === sessionId)?.title ?? null, label);
  // "완료" 3초: 어느 탭의 턴이 끝났는지 같이 둠 (탭을 바꾸면 그 탭 것만)
  const [done, setDone] = useState<{ readonly chatId: string; readonly at: number } | null>(null);
  const chatApi = useChatStore.useApi();
  useEffect(
    () =>
      chatApi.subscribe((next, prev) => {
        prev.running && !next.running && setDone({ chatId: chat.id, at: Date.now() });
      }),
    [chatApi, chat.id],
  );
  useEffect(() => {
    const timer = done === null ? null : setTimeout(() => setDone(null), DONE_MS);
    return () => {
      timer && clearTimeout(timer);
    };
  }, [done]);
  // 대화 목록 팝오버 (V2 C7·3.3)
  const [open, setOpen] = useState(false);
  const popupRef = useRef<HTMLDivElement>(null);
  // 응답 중·승인 대기인 탭을 팝오버에서 닫으려 할 때 확인 (탭 막대와 같은 대화상자)
  const [pendingClose, setPendingClose] = useState<WorkspaceScope | null>(null);
  const closeTab = (target: WorkspaceScope): void => {
    closeChatTab(scope, target.id);
    void refreshResources();
  };
  return (
    <div
      data-component="OverlayChatHeader"
      className="@container/overlay-head flex h-bar-md shrink-0 items-center gap-2 border-b border-separator bg-surface-sunken pr-2 pl-inset-panel"
    >
      <TabStatusIcon running={running} waiting={waiting} queued={queued} done={done?.chatId === chat.id} />
      <Popover
        open={open}
        onOpenChange={(next, details) => {
          // 필드 안 Esc는 그 필드 몫 (검색어 지움·이름 변경 취소). 빈 검색어면 SessionsPanel이 필드를 떠나므로 그때 닫힘
          const target = details.event.target;
          const clearing =
            !next &&
            details.reason === "escape-key" &&
            target instanceof HTMLInputElement &&
            (target.type !== "search" || target === document.activeElement);
          clearing ? details.cancel() : setOpen(next);
        }}
      >
        <PopoverTrigger
          aria-haspopup="dialog"
          aria-label={`대화 목록 · 지금: ${title}`}
          // 머리에 포커스 후 ↓로도 엶 (V2 F3)
          onKeyDown={(event) => {
            const down = event.key === "ArrowDown";
            down && event.preventDefault();
            down && setOpen(true);
          }}
          className="flex min-w-0 items-center gap-1 rounded-xs text-fg hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent data-popup-open:bg-hover"
        >
          <span className="min-w-0 truncate text-headline">{title}</span>
          <Icon concept="dropdown" size={12} className="shrink-0 text-fg-secondary" />
          {tabCount > 1 && <span className="shrink-0 text-caption text-fg-tertiary">· {tabCount}</span>}
        </PopoverTrigger>
        <PopoverContent
          ref={popupRef}
          side="bottom"
          align="start"
          material="solid"
          data-component="SessionsPopover"
          aria-label="대화 목록"
          initialFocus={() => popupRef.current?.querySelector<HTMLInputElement>('input[type="search"]') ?? true}
          style={{ height: popoverHeight }}
          // 등장 160ms scale 0.97→1 + 페이드 (V2 10.3, 동작 줄이기면 a11y.css가 전환을 끔)
          className="w-(--session-popover-w) gap-0 overflow-hidden p-0 transition-(--transition-enter) duration-(--duration-fast) ease-standard data-ending-style:scale-97 data-starting-style:scale-97"
        >
          <SessionsPopoverBody
            sessions={sessions}
            panel={panel}
            onDone={() => setOpen(false)}
            onCloseTab={(target, busy) => (busy ? setPendingClose(target) : closeTab(target))}
          />
        </PopoverContent>
      </Popover>
      <CloseBusyTabDialog chat={pendingClose} onDismiss={() => setPendingClose(null)} onConfirm={closeTab} />
      <span className="flex-1" />
      {/* 전체 허용 모드는 대화 내내 보이게 (CF-05), 좁으면 아이콘만 */}
      {bypass && (
        <Badge tone="danger" className="shrink-0">
          <Icon concept="bypassPermissions" size={12} />
          <span data-overlay-head-compact-label>전체 허용</span>
        </Badge>
      )}
      <IconButton
        icon="newChat"
        label={add.title}
        ariaLabel="새 대화 탭"
        onClick={() => add.open()}
        className={cn(add.level === "caution" && "text-warning", add.level === "danger" && "text-danger")}
      />
      <IconButton icon="minimize" label="대화 접기" shortcut="preview.toggleChat" onClick={onCollapse} />
    </div>
  );
};
