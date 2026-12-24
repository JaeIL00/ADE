import { IconButton } from "../../components/ui/IconButton.tsx";
import { OverlapMark } from "../workspaces/OverlapMark.tsx";
import { PathText } from "../../components/ui/PathText.tsx";
import { cn } from "../../lib/cn.mts";
import { requestCommitFocus } from "../../stores/commit-focus.mts";
import { keepFocusInList } from "./row-focus.mts";
import { rowKeyAction } from "./row-keys.mts";
import { listKeyIndex } from "../../lib/list-keys.mts";
import { insetRow, insetRowIndent } from "../../lib/inset-row.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";
import { FileIcon } from "../explorer/FileIcon.tsx";
import { GIT_BADGE_TEXT } from "../explorer/tree-model.mts";
import { GitStatusBadge } from "./GitStatusBadge.tsx";
import type { GitFileRow as Row } from "./git-model.mts";

// 키보드 포커스: 탐색기 행과 같은 행 안쪽 액센트 링 (DS 11.0, 바깥 링은 잘림)
const FOCUS_RING = "has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-accent";

export type RowAction = { readonly icon: IconConcept; readonly label: string; readonly onClick: () => void };

type GitFileRowProps = {
  readonly row: Row;
  readonly onOpen: () => void;
  readonly actions: readonly RowAction[];
  // 트리 보기 (백로그 1): 들여쓰기 깊이, 폴더 표시는 트리가 대신함
  readonly depth?: number;
  readonly tree?: boolean;
  // 추가·삭제 줄 수 (없으면 표시 안 함)
  readonly stat?: { readonly added: number; readonly deleted: number } | undefined;
};

// 행 hover·포커스 동작 버튼: 행이 화면 밖 렌더링 생략(content-visibility)으로 바깥 링을 잘라서, 포커스는 행 안쪽 링 + 버튼 눌림 배경으로
const RowActions: React.FC<{ readonly name: string; readonly actions: readonly RowAction[] }> = ({ name, actions }) => (
  <span className="hidden items-center gap-1 group-focus-within:flex group-hover:flex">
    {actions.map((action) => (
      <IconButton
        key={action.label}
        icon={action.icon}
        label={action.label}
        ariaLabel={`${name} ${action.label}`}
        onClick={(event) => {
          keepFocusInList(event.currentTarget, action.label, requestCommitFocus);
          action.onClick();
        }}
        className="focus-visible:bg-pressed focus-visible:outline-none"
      />
    ))}
  </span>
);

// 행 키보드 (목업 08-02): ↑↓·Home/End 행 사이(앱 목록 공통 키) · Space stage 토글 · ⌘⌫ 변경 취소 — Tab으로 행마다 동작 버튼을 거치지 않게
const onRowKeyDown =
  (actions: readonly RowAction[]) =>
  (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    const action = rowKeyAction(event, actions);
    const rows = [
      ...(event.currentTarget.closest("[data-component=GitPanel]")?.querySelectorAll<HTMLElement>("[data-git-row]") ??
        []),
    ];
    const next = listKeyIndex(event.key, rows.indexOf(event.currentTarget), rows.length);
    (action || next !== null) && event.preventDefault();
    next !== null && rows[next]?.focus();
    // stage로 행이 옮겨 가면 같은 목록의 다음 행으로 (이어서 Space를 누름, VS Code 소스 제어)
    action && keepFocusInList(event.currentTarget, "", requestCommitFocus);
    action?.onClick();
  };

// Space는 버튼을 눌러 diff를 여는 기본 동작이 있어 놓을 때도 막음 (stage 토글만)
const onRowKeyUp =
  (actions: readonly RowAction[]) =>
  (event: React.KeyboardEvent<HTMLButtonElement>): void =>
    void (event.key === " " && rowKeyAction(event, actions) && event.preventDefault());

// 읽기 프로그램에 알리는 키 (있는 동작만)
const keyShortcutsOf = (actions: readonly RowAction[]): string | undefined => {
  const keys = [
    ...(rowKeyAction({ key: " ", metaKey: false, ctrlKey: false }, actions) ? ["Space"] : []),
    ...(rowKeyAction({ key: "Backspace", metaKey: true, ctrlKey: false }, actions) ? ["Meta+Backspace"] : []),
  ];
  return keys.length > 0 ? keys.join(" ") : undefined;
};

/**
 * 트리 보기 폴더 행 (백로그 1): 누르면 접고 펼침, hover 시 폴더 단위 동작
 */
export const GitDirRow: React.FC<{
  readonly name: string;
  readonly depth: number;
  readonly count: number;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly actions: readonly RowAction[];
}> = ({ name, depth, count, expanded, onToggle, actions }) => (
  <li
    data-component="GitDirRow"
    style={insetRowIndent(depth)}
    className={cn(
      "group flex h-control-sm items-center gap-2 text-body offscreen-row-sm hover:bg-hover",
      FOCUS_RING,
      insetRow,
    )}
  >
    <button
      type="button"
      data-git-row
      aria-expanded={expanded}
      aria-keyshortcuts={keyShortcutsOf(actions)}
      onClick={onToggle}
      onKeyDown={onRowKeyDown(actions)}
      onKeyUp={onRowKeyUp(actions)}
      className="flex min-w-0 flex-1 items-center gap-1 text-left focus-visible:outline-none"
    >
      <Icon
        concept="expand"
        size={12}
        className={cn(
          "shrink-0 text-fg-secondary transition-transform duration-(--duration-fast) ease-standard",
          expanded && "rotate-90",
        )}
      />
      {/* 탐색기와 같은 폴더 아이콘 (이름별 폴더 아이콘 포함) */}
      <FileIcon name={name} isDir expanded={expanded} />
      <span className="truncate">{name}</span>
    </button>
    <RowActions name={name} actions={actions} />
    <span className="shrink-0 text-caption text-fg-tertiary numeric">{count}</span>
  </li>
);

/**
 * Git 파일 행 (DS 11.13): 이름 + 폴더 + 줄 수 + 상태 배지(모양 글리프), hover·포커스 시 행 동작
 */
export const GitFileRow: React.FC<GitFileRowProps> = ({ row, onOpen, actions, depth = 0, tree = false, stat }) => (
  <li
    style={insetRowIndent(tree ? depth + 1 : 0)}
    className={cn(
      "group flex h-control-sm items-center gap-2 text-body offscreen-row-sm hover:bg-hover",
      FOCUS_RING,
      insetRow,
    )}
  >
    <button
      type="button"
      data-git-row
      aria-keyshortcuts={keyShortcutsOf(actions)}
      onClick={onOpen}
      onKeyDown={onRowKeyDown(actions)}
      onKeyUp={onRowKeyUp(actions)}
      title={row.origPath ? `${row.origPath} → ${row.path}` : row.path}
      className="flex min-w-0 flex-1 items-baseline gap-2 text-left focus-visible:outline-none"
    >
      {/* 탐색기와 같은 파일 아이콘: 확장자·이름으로 무슨 파일인지 한눈에 */}
      <FileIcon name={row.name} isDir={false} expanded={false} className="self-center" />
      {/* 삭제: 취소선 (VS Code 소스 제어) — 색을 못 봐도 지워진 파일임이 보임 */}
      <span className={cn("truncate", GIT_BADGE_TEXT[row.badge], row.badge === "D" && "line-through")}>{row.name}</span>
      {/* 이름 변경: 원래 이름 */}
      {row.origPath && (
        <span className="truncate text-caption text-fg-secondary">← {row.origPath.split("/").at(-1)}</span>
      )}
      {row.dir && !tree && <PathText path={row.dir} className="min-w-0 flex-1 text-caption text-fg-secondary" />}
    </button>
    <RowActions name={row.name} actions={actions} />
    {/* 줄 수 (0인 쪽 생략, git --shortstat처럼): hover·포커스 때는 동작 버튼에 자리를 내줌 */}
    {stat && (stat.added > 0 || stat.deleted > 0) && (
      <span
        data-component="GitLineStat"
        className="flex shrink-0 gap-1 text-caption numeric group-focus-within:hidden group-hover:hidden"
      >
        {stat.added > 0 && <span className="text-git-added">+{stat.added}</span>}
        {stat.deleted > 0 && <span className="text-git-deleted">−{stat.deleted}</span>}
      </span>
    )}
    {/* 다른 작업 공간과 겹침 (설계 6.4.2) */}
    <OverlapMark path={row.path} />
    <GitStatusBadge badge={row.badge} />
  </li>
);
