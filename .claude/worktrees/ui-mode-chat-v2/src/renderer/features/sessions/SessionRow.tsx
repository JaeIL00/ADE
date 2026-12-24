import { RunStatus } from "../chat/RunStatus.tsx";
import { requestComposerFocus } from "../../stores/composer-focus.mts";
import type { DraftSessionRow as DraftSessionRowModel } from "./session-list-model.mts";
import { useEffect, useRef, useState } from "react";
import type { SessionListItem } from "#shared/domain/session.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../../components/ui/Menu.tsx";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import { sessionMeta, branchBadgeOf, sessionRowKeyAction } from "./session-list-model.mts";
import { matchRange } from "#shared/domain/skill.mts";

export type SessionRowActions = {
  readonly onOpen: (sessionId: string) => void;
  readonly onRename: (sessionId: string, title: string | null) => void;
  readonly onTogglePin: (item: SessionListItem) => void;
  readonly onToggleArchive: (item: SessionListItem) => void;
  // 같은 기록을 새 대화로 복제해 바로 엶 (SS-06, 원본은 그대로)
  readonly onFork: (item: SessionListItem) => void;
  // 원본 JSONL을 Finder에서 (목업 10-04)
  readonly onReveal: (sessionId: string) => void;
  // 세션 id 복사 (터미널에서 claude --resume <id>로 이어가기)
  readonly onCopyId: (sessionId: string) => void;
};

type SessionRowProps = SessionRowActions & {
  readonly item: SessionListItem;
  readonly active: boolean;
  // 다른 대화 탭에 열려 있음 (누르면 그 탭으로, V2 C8)
  readonly openInTab?: boolean;
  readonly running: boolean;
  readonly now: number;
  // 지금 브랜치 (같은 브랜치면 행에 배지를 보이지 않음)
  readonly currentBranch: string | null;
  // 가상 스크롤 배치 (위치·측정)
  readonly style?: React.CSSProperties;
  readonly rowRef?: (element: HTMLLIElement | null) => void;
  readonly index?: number;
  // 검색어 (일치 표시, 목업 10-03a)
  readonly query?: string;
};

// 검색어 일치 표시 (목업 10-03a·DS 11.15: `--accent-subtle` 배경, 글자색 그대로)
const Highlighted: React.FC<{ readonly text: string; readonly query: string }> = ({ text, query }) => {
  const range = matchRange(text, query.trim());
  return range ? (
    <>
      {text.slice(0, range[0])}
      <mark className="rounded-xs bg-accent-subtle text-current">{text.slice(range[0], range[1])}</mark>
      {text.slice(range[1])}
    </>
  ) : (
    <>{text}</>
  );
};

// 이름 변경 입력: ⏎ 저장, Esc 취소, 비우면 원래 제목으로
// 이름 입력 (목업 10-05): ⏎ 저장 · Esc 취소 · 포커스 이탈은 저장(Finder 규칙 — 바꾼 글이 사라지지 않게), 빈 값은 자동 제목으로
// byKey: ⏎·Esc로 끝냄 (행으로 포커스를 돌려줄지 — 다른 곳을 눌러 끝냈으면 그쪽에 둠)
const RenameInput: React.FC<{
  readonly initial: string;
  readonly onDone: (title: string | null | undefined, byKey: boolean) => void;
}> = ({ initial, onDone }) => {
  const [value, setValue] = useState(initial);
  // ⏎·Esc 뒤 입력이 사라지며 오는 blur로 두 번 끝내지 않게
  const done = useRef(false);
  const finish = (title: string | null | undefined, byKey: boolean): void => {
    !done.current && onDone(title, byKey);
    done.current = true;
  };
  const edited = (): string | null | undefined => (value.trim() === initial ? undefined : value.trim() || null);
  return (
    <input
      aria-label="대화 이름"
      autoFocus
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        event.key === "Enter" && !event.nativeEvent.isComposing && finish(edited(), true);
        event.key === "Escape" && finish(undefined, true);
      }}
      onBlur={() => finish(edited(), false)}
      className="h-control-sm w-full rounded-md bg-surface-sunken px-2 text-headline text-fg outline-2 outline-accent"
    />
  );
};

/**
 * 대화 목록 한 행 (DS 11.15): 52px 2줄, 현재 대화 accent-subtle, 실행 중이면 제목 앞 점
 * 우클릭 또는 … 버튼으로 이름 변경·고정·보관
 */
export const SessionRow: React.FC<SessionRowProps> = ({
  item,
  active,
  openInTab = false,
  running,
  now,
  currentBranch,
  style,
  rowRef,
  index,
  query = "",
  ...actions
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const meta = sessionMeta(item, now, query);
  // 키보드로 이름을 바꾸고 나면 그 행으로 포커스를 돌려줌 (포커스가 body로 사라지지 않게, DS 키보드 원칙)
  const openButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    !renaming && refocus.current && openButton.current?.focus();
    !renaming && (refocus.current = false);
  }, [renaming]);
  const startRename = (fromKeyboard: boolean): void => {
    refocus.current = fromKeyboard;
    setRenaming(true);
  };
  // F2·⏎(지금 대화)·⌘⌫ (목업 10-05·10-06): 보관하면 행이 사라지므로 포커스는 이웃 행으로 먼저 옮김
  const onRowKey = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    const action = sessionRowKeyAction(event, active);
    action !== null && event.preventDefault();
    action === "rename" && startRename(true);
    const buttons = [
      ...(event.currentTarget
        .closest("[data-component=SessionList]")
        ?.querySelectorAll<HTMLButtonElement>("button[data-session-open]") ?? []),
    ];
    const at = buttons.indexOf(event.currentTarget);
    action === "archive" && (buttons[at + 1] ?? buttons[at - 1])?.focus();
    action === "archive" && actions.onToggleArchive(item);
  };
  const branch = branchBadgeOf(item.branch, currentBranch);
  return (
    <li
      ref={rowRef}
      style={style}
      data-index={index}
      data-component="SessionRow"
      onContextMenu={(event) => {
        event.preventDefault();
        setMenuOpen(true);
      }}
      className={cn(
        "group relative flex h-session-row items-center rounded-md hover:bg-hover",
        active && "bg-accent-subtle hover:bg-accent-subtle",
        // 메뉴 대상 표시 (목업 10-04 · macOS 컨텍스트 대상): 선택은 바꾸지 않고 테두리만
        menuOpen && "outline-2 -outline-offset-2 outline-accent",
      )}
    >
      {renaming ? (
        <div className="flex-1 px-2">
          <RenameInput
            initial={item.title}
            onDone={(title, byKey) => {
              refocus.current = refocus.current && byKey;
              setRenaming(false);
              title !== undefined && actions.onRename(item.sessionId, title);
            }}
          />
        </div>
      ) : (
        <button
          type="button"
          ref={openButton}
          data-session-open
          aria-current={active || undefined}
          aria-keyshortcuts="F2 Meta+Backspace"
          onClick={() => actions.onOpen(item.sessionId)}
          onDoubleClick={() => startRename(false)}
          onKeyDown={onRowKey}
          className="flex h-full min-w-0 flex-1 flex-col justify-center gap-px rounded-md px-4 text-left outline-accent focus-visible:outline-2"
        >
          <span className="flex min-w-0 items-center gap-1 text-headline text-fg">
            {running && <RunStatus />}
            {item.pinned && <Icon concept="pin" size={12} className="shrink-0 text-fg-tertiary" />}
            <span className="truncate">
              <Highlighted text={item.title} query={query} />
            </span>
            {openInTab && <span className="ml-auto shrink-0 text-caption text-fg-tertiary">탭에 열림</span>}
          </span>
          <span className="flex min-w-0 items-center gap-1 text-caption text-fg-secondary">
            <span className="truncate">
              <Highlighted text={meta} query={query} />
            </span>
            {branch && (
              <Badge className="min-w-0" title={`${branch} 브랜치에서 한 대화`}>
                <span className="truncate">{branch}</span>
              </Badge>
            )}
          </span>
        </button>
      )}
      <Menu open={menuOpen} onOpenChange={setMenuOpen}>
        <MenuTrigger
          aria-label="대화 메뉴"
          className={cn(
            "mr-1 flex size-control-sm shrink-0 items-center justify-center rounded-md text-fg-secondary",
            "opacity-0 group-hover:opacity-100 hover:bg-hover focus-visible:opacity-100 data-popup-open:opacity-100",
          )}
        >
          <Icon concept="dropdown" size={12} />
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem icon="rename" shortcut="sessions.rename" onClick={() => startRename(false)}>
            이름 변경
          </MenuItem>
          <MenuItem icon="pin" onClick={() => actions.onTogglePin(item)}>
            {item.pinned ? "고정 해제" : "고정"}
          </MenuItem>
          <MenuItem icon="branchNew" onClick={() => actions.onFork(item)}>
            복제해서 분기
          </MenuItem>
          <MenuSeparator />
          <MenuItem icon="folderOpen" onClick={() => actions.onReveal(item.sessionId)}>
            Finder에서 JSONL 보기
          </MenuItem>
          <MenuItem icon="copy" onClick={() => actions.onCopyId(item.sessionId)}>
            세션 ID 복사
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            icon={item.archived ? "unarchive" : "archive"}
            shortcut="sessions.archive"
            onClick={() => actions.onToggleArchive(item)}
          >
            {item.archived ? "보관 해제" : "보관"}
          </MenuItem>
        </MenuContent>
      </Menu>
    </li>
  );
};

/**
 * 목록에 아직 없는 지금 대화 (목업 10-09): 선택 상태로 맨 위 — 보내기 전엔 기울인 "새 대화", 보낸 뒤엔 첫 메시지
 * 누르면 입력창으로 (이미 열려 있는 대화)
 */
export const DraftSessionRow: React.FC<{ readonly row: DraftSessionRowModel; readonly running: boolean }> = ({
  row,
  running,
}) => (
  <div
    data-component="DraftSessionRow"
    data-kind={row.kind}
    className="flex h-session-row items-center rounded-md bg-accent-subtle"
  >
    <button
      type="button"
      data-session-open
      aria-current
      onClick={requestComposerFocus}
      className="flex h-full min-w-0 flex-1 flex-col justify-center gap-px rounded-md px-4 text-left outline-accent focus-visible:outline-2"
    >
      <span className="flex min-w-0 items-center gap-1 text-headline">
        {running && <RunStatus />}
        {row.kind === "new" ? (
          <span className="truncate text-fg-secondary italic">새 대화</span>
        ) : (
          <span className="truncate text-fg">{row.title}</span>
        )}
      </span>
      <span className="truncate text-caption text-fg-secondary">
        {row.kind === "new" ? "보내면 여기에 남습니다" : "지금 대화"}
      </span>
    </button>
  </div>
);
