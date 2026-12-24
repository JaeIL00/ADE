import { useState } from "react";
import { AlertDialog } from "../../components/ui/AlertDialog.tsx";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/Popover.tsx";
import { cn } from "../../lib/cn.mts";
import { type ChatState, useChatStore } from "../../stores/chat.mts";
import { chatScopeFor, rootOf, useScope } from "../../stores/scope.mts";
import { useEditorStore } from "../../stores/editor.mts";
import { Icon } from "../../theme/icons.tsx";
import type { RecentProjectItem } from "../start/RecentProjectList.tsx";
import { formatRelativeTime, projectNameOf, shortenHome } from "../start/start-model.mts";
import { useRecentContextMenu } from "../start/recent-menu.mts";
import { PathText } from "../../components/ui/PathText.tsx";

export type ProjectSwitcherProps = {
  readonly root: string;
  readonly recent: readonly RecentProjectItem[];
  readonly now: number;
  readonly onOpen: (root: string) => void;
  readonly onOpenFolder: () => void;
  // 여러 창: 새 창에서 열기 (이 창의 작업은 그대로), 빈 새 창
  readonly onOpenInNewWindow: (root: string) => void;
  readonly onNewWindow: () => void;
  readonly onRemove: (root: string) => void;
};

/**
 * 전환하면 잃을 수 있는 작업 (UX 7): 응답 중·승인 대기·대기 메시지·저장 안 한 탭
 * 대화 전환 확인(새 대화·다른 대화)과 같은 말, 결과는 실제로 잃는 것만
 * @param pendingApprovals - 아직 결정하지 않은 승인만 (결정한 승인은 턴이 끝날 때까지 목록에 남음)
 * @returns 안내 문구, 없으면 null
 */
// 대화 탭들의 진행 중 작업 합산 (보이는 탭만 보면 뒤 탭의 응답을 묻지 않고 끊음)
export const chatWorkOf = (
  chats: readonly Pick<ChatState, "running" | "approvals" | "queued">[],
): { readonly running: boolean; readonly approvals: number; readonly queued: number } => ({
  running: chats.some((chat) => chat.running),
  approvals: chats.reduce(
    (sum, chat) => sum + chat.approvals.filter((approval) => approval.status === "pending").length,
    0,
  ),
  queued: chats.reduce((sum, chat) => sum + chat.queued.length, 0),
});

export const pendingWorkOf = (
  running: boolean,
  pendingApprovals: number,
  dirtyTabs: number,
  queued = 0,
): string | null => {
  const parts = [
    ...(running ? ["Claude가 응답 중입니다"] : []),
    ...(pendingApprovals > 0 ? [`승인을 기다리는 요청 ${pendingApprovals}개`] : []),
    ...(queued > 0 ? [`보내기를 기다리는 메시지 ${queued}개`] : []),
    ...(dirtyTabs > 0 ? [`저장하지 않은 파일 ${dirtyTabs}개`] : []),
  ];
  // [이어질 때, 끝날 때] 맺음 (한국어 연결 어미)
  const results: readonly (readonly [string, string])[] = [
    ...(running ? [["응답이 중단되고", "응답이 중단됩니다"] as const] : []),
    ...(pendingApprovals > 0 ? [["승인 요청이 취소되고", "승인 요청이 취소됩니다"] as const] : []),
    ...(queued > 0 ? [["대기 메시지가 사라지고", "대기 메시지가 사라집니다"] as const] : []),
    ...(dirtyTabs > 0 ? [["저장하지 않은 변경이 사라지고", "저장하지 않은 변경이 사라집니다"] as const] : []),
  ];
  const sentence = results.map(([middle, end], index) => (index === results.length - 1 ? end : middle)).join(", ");
  return parts.length > 0 ? `${parts.join(", ")}. 전환하면 ${sentence}.` : null;
};

// 이름·경로 검색 (대소문자 무시)
const matches = (project: RecentProjectItem, query: string): boolean =>
  project.root.toLowerCase().includes(query.trim().toLowerCase());

/**
 * 프로젝트 스위처 (UX 7): 타이틀 바 프로젝트 이름 → 최근 프로젝트 팝오버, 진행 중 작업이 있으면 확인
 */
export const ProjectSwitcher: React.FC<ProjectSwitcherProps> = ({
  root,
  recent,
  now,
  onOpen,
  onOpenFolder,
  onOpenInNewWindow,
  onNewWindow,
  onRemove,
}) => {
  const workspace = rootOf(useScope());
  const editorApi = useEditorStore.useApi();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // 확인이 필요한 전환 (열 폴더 또는 폴더 선택 대화상자)
  // newWindow: 같은 프로젝트를 새 창에서 여는 안전한 대안 (폴더 선택처럼 대상이 아직 없으면 없음)
  const [pending, setPending] = useState<{
    readonly action: () => void;
    readonly reason: string;
    readonly newWindow?: () => void;
  } | null>(null);
  const others = recent.filter((project) => project.root !== root && matches(project, query));

  // 진행 중 작업은 누르는 순간의 상태로 판단
  const guarded = (action: () => void, newWindow?: () => void): void => {
    const work = chatWorkOf(
      workspace.tabs.getState().ids.map((id) => useChatStore.of(chatScopeFor(workspace, id)).getState()),
    );
    const dirty = editorApi.getState().tabs.filter((tab) => tab.dirty).length;
    const reason = pendingWorkOf(work.running, work.approvals, dirty, work.queued);
    setOpen(false);
    setQuery("");
    reason ? setPending({ action, reason, ...(newWindow ? { newWindow } : {}) }) : action();
  };
  // 새 창은 이 창의 작업을 건드리지 않으므로 확인 없이
  const inNewWindow = (action: () => void): void => {
    setOpen(false);
    setQuery("");
    action();
  };

  // 우클릭: 새 창에서 열기 · Finder에서 보기 · 경로 복사 · 목록에서 제거 (UX 리서치 7.3)
  const contextMenu = useRecentContextMenu(onRemove, (target) => inNewWindow(() => onOpenInNewWindow(target)));

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          aria-label={`프로젝트: ${projectNameOf(root)}, 전환`}
          className={cn(
            "flex h-control-md items-center gap-2 rounded-full px-4 text-callout font-semibold app-no-drag",
            "hover:bg-hover data-popup-open:bg-hover",
          )}
        >
          <Icon concept="folder" size={16} />
          {projectNameOf(root)}
          <Icon concept="dropdown" size={12} className="text-fg-tertiary" />
        </PopoverTrigger>
        <PopoverContent
          side="bottom"
          // 최근 목록·경로를 읽는 팝오버라 뒤 내용이 비치지 않게 (가독성)
          material="solid"
          data-component="ProjectSwitcher"
          aria-label="프로젝트 전환"
          className="w-(--switcher-w) gap-1 p-2"
        >
          <div className="flex flex-col px-4 py-1">
            <span className="text-headline text-fg">{projectNameOf(root)}</span>
            {/* 최근 목록·시작 화면과 같은 표기: ~ 줄임, 넘치면 앞을 줄여 구분되는 끝쪽 폴더를 남김 */}
            <PathText path={shortenHome(root)} className="font-mono text-caption text-fg-tertiary" />
          </div>
          <div className="mx-4 my-1 h-px bg-separator" />
          <input
            aria-label="프로젝트 검색"
            placeholder="프로젝트 검색"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-control-md rounded-md bg-hover px-4 text-callout text-fg outline-none placeholder:text-fg-tertiary focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-solid"
          />
          <span className="px-4 pt-1 text-caption text-fg-tertiary">최근</span>
          <ul aria-label="최근 프로젝트" className="flex max-h-(--output-max-h) flex-col overflow-y-auto">
            {others.length === 0 && <li className="px-4 py-1 text-caption text-fg-tertiary">다른 프로젝트 없음</li>}
            {others.map((project) => (
              <li key={project.root} onContextMenu={contextMenu(project)} className="group flex items-center gap-1">
                <button
                  type="button"
                  disabled={!project.exists}
                  title={
                    project.exists
                      ? `${project.root}\n⌘-클릭: 새 창에서 열기`
                      : `폴더를 찾을 수 없습니다: ${project.root}`
                  }
                  onClick={(event) =>
                    event.metaKey
                      ? inNewWindow(() => onOpenInNewWindow(project.root))
                      : guarded(
                          () => onOpen(project.root),
                          () => onOpenInNewWindow(project.root),
                        )
                  }
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-4 py-1 text-left hover:bg-hover disabled:opacity-40 disabled:hover:bg-transparent"
                >
                  <Icon concept="folder" size={16} className="shrink-0 text-fg-secondary" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-callout text-fg">{projectNameOf(project.root)}</span>
                    <PathText path={shortenHome(project.root)} className="font-mono text-caption text-fg-secondary" />
                  </span>
                  <span className="shrink-0 text-caption text-fg-tertiary numeric">
                    {project.exists ? formatRelativeTime(project.openedAt, now) : "폴더 없음"}
                  </span>
                </button>
                {project.exists && (
                  <button
                    type="button"
                    aria-label={`${projectNameOf(project.root)} 새 창에서 열기`}
                    title="새 창에서 열기"
                    onClick={() => inNewWindow(() => onOpenInNewWindow(project.root))}
                    className={cn(
                      "flex size-control-md shrink-0 items-center justify-center rounded-md text-fg-secondary",
                      "opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-fg focus-visible:opacity-100",
                    )}
                  >
                    <Icon concept="newWindow" size={16} />
                  </button>
                )}
                {!project.exists && (
                  <button
                    type="button"
                    onClick={() => onRemove(project.root)}
                    className="hit-area relative shrink-0 rounded-xs px-2 py-1 text-caption text-fg-secondary hover:bg-hover hover:text-fg"
                  >
                    제거
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div className="mx-4 my-1 h-px bg-separator" />
          <button
            type="button"
            onClick={() => guarded(onOpenFolder)}
            className="flex items-center gap-2 rounded-md px-4 py-1 text-left text-callout hover:bg-hover"
          >
            <span className="flex-1">폴더 열기…</span>
            <Kbd shortcut="workspace.openFolder" className="bg-transparent" />
          </button>
          <button
            type="button"
            onClick={() => inNewWindow(onNewWindow)}
            className="flex items-center gap-2 rounded-md px-4 py-1 text-left text-callout hover:bg-hover"
          >
            <span className="flex-1">새 창</span>
            <Kbd shortcut="window.new" className="bg-transparent" />
          </button>
        </PopoverContent>
      </Popover>
      <AlertDialog
        open={pending !== null}
        onOpenChange={(next) => !next && setPending(null)}
        title="진행 중인 작업이 있습니다"
        description={pending?.reason ?? ""}
        // 새 창으로 열 수 있으면 잃는 것이 없는 쪽이 기본 (UX 리서치 7.3, macOS "저장 안 함" 배치: 파괴 동작은 왼쪽)
        {...(pending?.newWindow
          ? {
              confirmLabel: "새 창에서 열기",
              defaultFocus: "confirm" as const,
              onConfirm: () => {
                pending.newWindow?.();
                setPending(null);
              },
              extraAction: {
                label: "중단하고 전환",
                onClick: () => {
                  pending.action();
                  setPending(null);
                },
              },
            }
          : {
              confirmLabel: "중단하고 전환",
              destructive: true,
              defaultFocus: "cancel" as const,
              onConfirm: () => {
                pending?.action();
                setPending(null);
              },
            })}
      />
    </>
  );
};
