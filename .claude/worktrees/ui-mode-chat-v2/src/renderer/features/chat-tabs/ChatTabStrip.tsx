import { useCallback, useEffect, useState } from "react";
import { useStore } from "zustand";
import { AlertDialog } from "../../components/ui/AlertDialog.tsx";
import { Spinner } from "../../components/ui/Spinner.tsx";
import { onScopeEvent } from "../../ipc/main-events.mts";
import { cn } from "../../lib/cn.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { useSortable } from "../../lib/use-sortable.mts";
import { useOverflow } from "../../lib/use-overflow.mts";
import { type ChatState, useChatStore } from "../../stores/chat.mts";
import { type WorkspaceScope, chatScopeFor, useScope } from "../../stores/scope.mts";
import { Icon } from "../../theme/icons.tsx";
import { useTurnQueue } from "../workspaces/use-turn-gate.mts";
import { refreshResources } from "../resources/use-resources.mts";
import { activateChatTab, closeChatTab, reorderChatTabs, useAddChatTab, useChatTabs } from "./chat-tabs.mts";

// 탭 이름: 첫 프롬프트 첫 줄 (아직 없으면 null)
export const tabLabelOf = (state: Pick<ChatState, "history" | "turns">): string | null =>
  (state.history?.firstPrompt ?? state.turns.find((turn) => turn.userText)?.userText ?? null)?.split("\n")[0]?.trim() ||
  null;

// 대화 탭 하나의 상태 (탭 이름·표시): 그 탭 범위의 대화 스토어
export const useTabState = (chat: WorkspaceScope) => {
  const store = useChatStore.of(chat);
  const label = useStore(store, tabLabelOf);
  const running = useStore(store, (state) => state.running);
  const waiting = useStore(
    store,
    (state) =>
      state.approvals.some((approval) => approval.status === "pending") ||
      state.questions.some((question) => question.status === "pending"),
  );
  const queued = useStore(useTurnQueue.of(chat), (state) => state.pending.length > 0);
  return { label, running, waiting, queued };
};

// 쉬는 탭: 응답 중·승인·질문·차례 대기가 아님
export const isIdle = (chat: WorkspaceScope): boolean => {
  const state = useChatStore.of(chat).getState();
  return (
    !state.running &&
    !state.approvals.some((approval) => approval.status === "pending") &&
    !state.questions.some((question) => question.status === "pending") &&
    useTurnQueue.of(chat).getState().pending.length === 0
  );
};

type TabStatusIconProps = {
  readonly running: boolean;
  readonly waiting: boolean;
  readonly queued: boolean;
  // 턴이 막 끝남 ("완료" 3초, 겹친 대화 머리만)
  readonly done?: boolean;
};

// 탭 상태 아이콘 (탭 막대·겹친 대화 머리 공용): 모양이 달라 색만으로 구분하지 않음
export const TabStatusIcon: React.FC<TabStatusIconProps> = ({ running, waiting, queued, done = false }) =>
  running ? (
    <span aria-label="응답 중" className="flex">
      <Spinner className="text-accent" />
    </span>
  ) : waiting ? (
    <span aria-label="승인 대기" className="flex">
      <Icon concept="warning" size={12} className="text-warning" />
    </span>
  ) : queued ? (
    <span aria-label="차례 대기" className="text-caption text-fg-tertiary">
      ⏸
    </span>
  ) : done ? (
    <span aria-label="완료" className="flex">
      <Icon concept="resultSuccess" size={12} className="text-success" />
    </span>
  ) : (
    <Icon concept="sessions" size={12} className="text-fg-tertiary" />
  );

type CloseBusyTabDialogProps = {
  // 닫으려는 바쁜 탭 (null이면 닫힘)
  readonly chat: WorkspaceScope | null;
  readonly onDismiss: () => void;
  readonly onConfirm: (chat: WorkspaceScope) => void;
};

// 응답 중·승인 대기인 탭을 닫기 전 확인 (탭 막대·대화 목록 팝오버 공용)
export const CloseBusyTabDialog: React.FC<CloseBusyTabDialogProps> = ({ chat, onDismiss, onConfirm }) => (
  <AlertDialog
    open={chat !== null}
    onOpenChange={(next) => next || onDismiss()}
    title="응답 중인 대화 탭을 닫을까요?"
    description="진행 중인 응답과 승인 대기가 멈춥니다. 대화 기록은 대화 목록에서 이어갈 수 있습니다."
    confirmLabel="닫기"
    destructive
    defaultFocus="cancel"
    onConfirm={() => {
      chat && onConfirm(chat);
      onDismiss();
    }}
  />
);

type ChatTabItemProps = {
  readonly chat: WorkspaceScope;
  readonly index: number;
  readonly active: boolean;
  readonly closable: boolean;
  readonly dragging: boolean;
  readonly dropBefore: boolean;
  readonly dropAfter: boolean;
  readonly onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  readonly onClickCapture: (event: React.MouseEvent<HTMLElement>) => void;
  readonly onClose: (chat: WorkspaceScope, busy: boolean) => void;
};

// 탭 하나: 응답 중 스피너 · 승인·질문 대기 ⚠ · 차례 대기 ⏸ · 닫기 (DS 11.4 에디터 탭과 같은 모양)
const ChatTabItem: React.FC<ChatTabItemProps> = ({
  chat,
  index,
  active,
  closable,
  dragging,
  dropBefore,
  dropAfter,
  onPointerDown,
  onClickCapture,
  onClose,
}) => {
  const scope = useScope();
  const { label, running, waiting, queued } = useTabState(chat);
  const name = label ?? `대화 ${index + 1}`;
  const busy = running || waiting || queued;
  return (
    <div
      role="tab"
      aria-selected={active}
      data-component="ChatTab"
      data-chat-id={chat.id}
      data-sortable-id={chat.id}
      data-dragging={dragging || undefined}
      title={name}
      onPointerDown={onPointerDown}
      onClickCapture={onClickCapture}
      onClick={() => activateChatTab(scope, chat.id)}
      onAuxClick={(event) => event.button === 1 && closable && onClose(chat, busy)}
      className={cn(
        "group relative flex max-w-(--tab-max) min-w-(--tab-min) shrink-0 cursor-default touch-none items-center gap-2 border-r border-separator px-4 text-callout select-none",
        active ? "bg-surface text-fg" : "text-fg-secondary hover:bg-hover",
        dragging && "opacity-50",
      )}
    >
      {dropBefore && (
        <span aria-hidden className="pointer-events-none absolute inset-y-1 -left-px border-l-2 border-accent" />
      )}
      {dropAfter && (
        <span aria-hidden className="pointer-events-none absolute inset-y-1 -right-px border-r-2 border-accent" />
      )}
      <TabStatusIcon running={running} waiting={waiting} queued={queued} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {closable && (
        <button
          type="button"
          aria-label={`${name} 닫기`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onClose(chat, busy);
          }}
          className="hit-area relative flex size-6 shrink-0 items-center justify-center rounded-xs opacity-0 group-hover:opacity-100 group-aria-selected:opacity-100 hover:bg-pressed focus-visible:opacity-100"
        >
          <Icon concept="close" size={12} />
        </button>
      )}
    </div>
  );
};

/**
 * 대화 탭 막대 (작업 공간 하나에 Claude 대화 여러 개): 탭 고르기·닫기·끌어 놓아 순서 바꾸기·[+] 새 대화 탭
 * 탭마다 Claude 프로세스가 따로라 리소스가 빠듯하면 [+]에 알림, 위험이면 막대 아래 한 줄 안내 (막지는 않음)
 */
export const ChatTabStrip: React.FC = () => {
  const scope = useScope();
  const tabs = useChatTabs();
  const { level, title: addTitle, open: openTab } = useAddChatTab();
  const [warning, setWarning] = useState(false);
  // 응답 중·승인 대기인 탭을 닫으려 할 때 확인
  const [pendingClose, setPendingClose] = useState<WorkspaceScope | null>(null);
  const onReorder = useCallback((ids: readonly string[]) => reorderChatTabs(scope, ids), [scope]);
  const { dragging, slot, bindContainer, onPointerDown, onClickCapture } = useSortable(tabs.ids, "x", onReorder);
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const { hiddenRight } = useOverflow(list, tabs.ids.length);
  const bind = useCallback(
    (node: HTMLDivElement | null) => {
      setList(node);
      bindContainer(node);
    },
    [bindContainer],
  );
  const close = (chat: WorkspaceScope): void => {
    closeChatTab(scope, chat.id);
    void refreshResources();
  };
  const open = (): void => setWarning(openTab() === "danger");
  // 상태 바 리소스 팝오버 [쉬는 대화 닫기]: 이 작업 공간의 쉬는 더한 탭 (보이는 탭·첫 탭은 남김)
  useEffect(
    () =>
      hasAdeBridge()
        ? onScopeEvent(scope, (event) => {
            const { ids, active } = scope.tabs.getState();
            event.type === "chats.closeIdle" &&
              ids
                .filter((id) => id !== active && id !== ids[0])
                .filter((id) => isIdle(chatScopeFor(scope, id)))
                .forEach((id) => closeChatTab(scope, id));
          })
        : undefined,
    [scope],
  );
  // 활성 탭이 늘 보이게 (가려진 탭을 고르면 탭 막대가 따라감)
  useEffect(() => {
    list
      ?.querySelector(`[data-chat-id="${CSS.escape(tabs.active)}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [list, tabs.active]);
  return (
    <div data-component="ChatTabStrip" className="flex shrink-0 flex-col">
      <div className="flex h-bar-md items-stretch border-b border-separator bg-surface-sunken">
        <div
          ref={bind}
          role="tablist"
          aria-label="대화 탭"
          className={cn("flex min-w-0 flex-1 items-stretch overflow-x-auto", hiddenRight && "mask-fade-end")}
        >
          {tabs.ids.map((id, index) => (
            <ChatTabItem
              key={id}
              chat={chatScopeFor(scope, id)}
              index={index}
              active={id === tabs.active}
              closable={tabs.ids.length > 1}
              dragging={dragging === id}
              dropBefore={slot === index}
              dropAfter={slot === tabs.ids.length && index === tabs.ids.length - 1}
              onPointerDown={onPointerDown}
              onClickCapture={onClickCapture}
              onClose={(chat, busy) => (busy ? setPendingClose(chat) : close(chat))}
            />
          ))}
        </div>
        <button
          type="button"
          aria-label="대화 탭 추가"
          title={addTitle}
          data-level={level}
          onClick={open}
          className={cn(
            "flex w-(--tab-list-w) shrink-0 items-center justify-center border-l border-separator hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
            level === "normal" ? "text-fg-secondary" : level === "caution" ? "text-warning" : "text-danger",
          )}
        >
          <Icon concept="newChat" size={12} />
        </button>
      </div>
      {warning && (
        <div
          role="status"
          data-component="ChatTabResourceWarning"
          className="flex items-center gap-2 border-b border-separator bg-surface-sunken px-inset-panel py-1 text-caption text-danger"
        >
          <span className="min-w-0 flex-1">앱 메모리가 부족합니다. 쉬는 대화를 닫으면 나아집니다.</span>
          <button type="button" className="text-fg-secondary hover:underline" onClick={() => setWarning(false)}>
            닫기
          </button>
        </div>
      )}
      <CloseBusyTabDialog chat={pendingClose} onDismiss={() => setPendingClose(null)} onConfirm={close} />
    </div>
  );
};
