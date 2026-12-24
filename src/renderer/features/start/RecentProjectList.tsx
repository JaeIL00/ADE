import { useEffect, useRef } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { Icon } from "../../theme/icons.tsx";
import { cn } from "../../lib/cn.mts";
import {
  RECENT_SHORTCUTS,
  formatRelativeTime,
  nextRecentFocus,
  projectNameOf,
  recentShortcutIndex,
  shortenHome,
} from "./start-model.mts";
import { useRecentContextMenu } from "./recent-menu.mts";
import { PathText } from "../../components/ui/PathText.tsx";
import { Badge } from "../../components/ui/Badge.tsx";
import { DelayedLoading } from "../../components/ui/DelayedLoading.tsx";
import { Spinner } from "../../components/ui/Spinner.tsx";

export type RecentProjectItem = {
  readonly root: string;
  readonly openedAt: number;
  readonly exists: boolean;
  // 지금 브랜치 (목업 01-02, 없으면 모름), git false = 저장소 아님
  readonly git?: boolean;
  readonly branch?: string | null;
  // 신뢰한 뒤 hooks·MCP·권한 설정이 바뀜 (목업 01-10 "설정 변경됨" — 열면 바뀐 항목을 다시 확인)
  readonly trustChanged?: boolean;
};

// 여는 중 표시는 이보다 오래 걸릴 때만 (빠르면 깜빡임, 목업 01-10)
const OPENING_SPINNER_DELAY_MS = 300;

type RecentProjectListProps = {
  readonly projects: readonly RecentProjectItem[];
  readonly now: number;
  // 연결 전·여는 중에는 비활성
  readonly disabled: boolean;
  readonly onOpen: (root: string) => void;
  readonly onRemove: (root: string) => void;
  // ⌘1~9 바로 열기를 받을지 (신뢰 확인 시트가 떠 있으면 꺼 둠)
  readonly shortcuts?: boolean;
  // 여는 중인 프로젝트 (그 행의 시각 자리에 스피너 — 누른 자리에서 진행이 보이게)
  readonly opening?: string | null;
};

// 최근 프로젝트 행 (목업 RecentProjectRow): 이름·경로·마지막 사용. 없는 폴더는 흐리게 + 목록에서 제거
const RecentProjectRow: React.FC<{
  readonly project: RecentProjectItem;
  // 목록 순번 (0부터): 앞 9개는 ⌘1~9
  readonly index: number;
  readonly now: number;
  readonly disabled: boolean;
  readonly opening: boolean;
  readonly onOpen: (root: string) => void;
  readonly onRemove: (root: string) => void;
  readonly onContextMenu: (event: React.MouseEvent) => void;
}> = ({ project, index, now, disabled, opening, onOpen, onRemove, onContextMenu }) => {
  const shortcut = project.exists && index < RECENT_SHORTCUTS ? `CmdOrCtrl+${index + 1}` : null;
  return (
    <li
      data-component="RecentProjectRow"
      data-opening={opening || undefined}
      onContextMenu={onContextMenu}
      className="group flex items-center gap-stack-sm"
    >
      <button
        type="button"
        data-recent-open
        aria-keyshortcuts={shortcut ? `Meta+${index + 1}` : undefined}
        disabled={!project.exists || disabled}
        onClick={() => onOpen(project.root)}
        title={project.exists ? project.root : `폴더를 찾을 수 없습니다: ${project.root}`}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-stack-md rounded-md px-5 py-3 text-left",
          "hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          "disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent",
        )}
      >
        {/* 창 배경 위 타일: sunken은 라이트 창 배경과 같은 색이라 raised + 가장자리 */}
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-surface-raised text-fg-secondary pane-edge">
          {/* 사라진 폴더는 모양으로도 (흐리기만 하면 색으로만 알림, 목업 01-10) */}
          <Icon concept={project.exists ? "folder" : "folderMissing"} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          {/* 이름 · 지금 브랜치 (어느 작업을 하던 곳인지 열기 전에) */}
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-headline text-fg">{projectNameOf(project.root)}</span>
            {project.exists && project.git === true && project.branch && (
              <span
                data-component="RecentBranch"
                className="flex min-w-0 shrink items-center gap-1 text-caption text-fg-secondary"
              >
                <Icon concept="git" size={12} className="shrink-0" />
                <span className="truncate font-mono">{project.branch}</span>
              </span>
            )}
            {project.exists && project.git === false && (
              <span data-component="RecentBranch" className="shrink-0 text-caption text-fg-tertiary">
                Git 저장소 아님
              </span>
            )}
            {project.exists && project.trustChanged && (
              <Badge
                data-component="RecentTrustChanged"
                tone="warning"
                title="지난번 신뢰한 뒤 hooks·MCP·권한 설정이 바뀌었습니다. 열면 바뀐 항목을 다시 확인합니다."
              >
                설정 변경됨
              </Badge>
            )}
          </span>
          <PathText
            path={shortenHome(project.root)}
            className={cn(
              "font-mono text-caption text-fg-secondary",
              !project.exists && "text-fg-tertiary line-through",
            )}
          />
        </span>
        {/* hover·포커스 때 시각 자리에 바로 열기 키캡 (목업 01-02) — 평소엔 마지막 사용 시각 */}
        <span
          className={cn(
            "shrink-0 text-caption text-fg-tertiary numeric",
            shortcut && !opening && "group-focus-within:hidden group-hover:hidden",
          )}
        >
          {/* 여는 중: 시각 자리에 스피너 (300ms 넘을 때만, 그 전엔 시각 그대로) */}
          {opening ? (
            <DelayedLoading delayMs={OPENING_SPINNER_DELAY_MS} fallback={formatRelativeTime(project.openedAt, now)}>
              <span data-component="RecentOpening" className="flex items-center gap-1">
                <Spinner />
                여는 중
              </span>
            </DelayedLoading>
          ) : project.exists ? (
            formatRelativeTime(project.openedAt, now)
          ) : (
            "폴더 없음"
          )}
        </span>
        {shortcut && !opening && (
          <span
            data-component="RecentShortcut"
            className="hidden shrink-0 group-focus-within:inline group-hover:inline"
          >
            <Kbd accelerator={shortcut} />
          </span>
        )}
      </button>
      {/* 없는 폴더는 늘 보이는 버튼, 있는 폴더는 hover·포커스 때만 × (목업 01-02, 폴더는 건드리지 않고 되돌릴 수 있음) */}
      {project.exists ? (
        <IconButton
          icon="close"
          label={`${projectNameOf(project.root)} 목록에서 제거`}
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          onClick={() => onRemove(project.root)}
        />
      ) : (
        <Button variant="plain" size="sm" onClick={() => onRemove(project.root)}>
          목록에서 제거
        </Button>
      )}
    </li>
  );
};

// 최근 프로젝트 목록 (WS-02): 행 안쪽 여백만큼 바깥으로 당겨 글자·아이콘을 제목 정렬선에 맞춤 (hover 배경만 바깥, DS 5.6)
export const RecentProjectList: React.FC<RecentProjectListProps> = ({
  projects,
  now,
  disabled,
  onOpen,
  onRemove,
  shortcuts = true,
  opening = null,
}) => {
  // 우클릭: Finder에서 보기 · 경로 복사 · 목록에서 제거 (UX 리서치 7.3)
  const contextMenu = useRecentContextMenu(onRemove);
  const list = useRef<HTMLUListElement>(null);
  // ⌘1~9 바로 열기 (목업 01-02): 창 어디에 포커스가 있어도 — 최신 값은 ref로 (매 렌더 다시 구독하지 않게)
  const latest = useRef({ projects, disabled, onOpen, shortcuts });
  useEffect(() => {
    latest.current = { projects, disabled, onOpen, shortcuts };
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const current = latest.current;
      const index = recentShortcutIndex(event);
      const project = index === null ? undefined : current.projects[index];
      const open = current.shortcuts && !current.disabled && project?.exists === true;
      open && event.preventDefault();
      open && project && current.onOpen(project.root);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  // ↑↓·Home·End: 열 수 있는 행 사이 이동 (Tab은 행마다 ×까지 거쳐 느림)
  const moveFocus = (event: React.KeyboardEvent): void => {
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>("button[data-recent-open]") ?? [])];
    const current = buttons.findIndex((button) => button === document.activeElement);
    const next = nextRecentFocus(
      event.key,
      current,
      buttons.map((button) => !button.disabled),
    );
    next !== null && event.preventDefault();
    next !== null && buttons[next]?.focus();
  };
  return (
    <section data-component="RecentProjectList" aria-label="최근 프로젝트" className="-mx-5 flex flex-col gap-stack-xs">
      <h2 className="px-5 text-caption text-fg-secondary">최근 프로젝트</h2>
      <ul ref={list} onKeyDown={moveFocus} className="flex flex-col">
        {projects.map((project, index) => (
          <RecentProjectRow
            key={project.root}
            project={project}
            index={index}
            now={now}
            disabled={disabled}
            opening={opening === project.root}
            onOpen={onOpen}
            onRemove={onRemove}
            onContextMenu={contextMenu(project)}
          />
        ))}
      </ul>
    </section>
  );
};
