import { useEffect, useRef, useState } from "react";
import { useClaudeEditStore } from "../diagnostics/stale-diagnostics.mts";
import { latestEditOf } from "./claude-touched.mts";
import { cn } from "../../lib/cn.mts";
import { insetRow, insetRowIndent } from "../../lib/inset-row.mts";
import { Icon } from "../../theme/icons.tsx";
import { FileIcon } from "./FileIcon.tsx";
import { GIT_BADGE_TEXT, type GitBadge, type TreeRowModel } from "./tree-model.mts";
import type { NameIssue } from "./file-ops.mts";
import { descendantSeverity, severityCount, useDiagnosticsStore } from "../../stores/diagnostics.mts";
import { Spinner } from "../../components/ui/Spinner.tsx";

const BADGE_DOT: Readonly<Record<GitBadge, string>> = {
  M: "bg-git-modified",
  A: "bg-git-added",
  U: "bg-git-untracked",
  D: "bg-git-deleted",
  R: "bg-git-renamed",
  "!": "bg-git-conflict",
};

// 행이 생긴 시각과 Claude 수정 시각의 허용 차 (새 파일은 수정 기록 뒤 트리에 늦게 나타남)
const FLASH_WINDOW_MS = 1500;

// 이름 입력 확정: 오류 문구, 성공이면 null
export type SubmitName = (name: string) => Promise<string | null>;

// 이름 입력 중 실시간 검사 (같은 폴더 충돌·숨김 이름)
export type CheckName = (name: string) => NameIssue | null;

type NameInputProps = {
  readonly initial: string;
  readonly onSubmit: SubmitName;
  readonly onCancel: () => void;
  readonly check?: CheckName | undefined;
  // 안내할 것이 없을 때 아래에 보일 키 안내 (새 항목, 목업 03-07 A)
  readonly hint?: string | undefined;
};

// 확장자 앞까지 선택 (이름 변경 때 이름만 바로 고치도록, Finder 방식)
const selectStem = (input: HTMLInputElement): void => {
  const dot = input.value.lastIndexOf(".");
  input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
};

// 새 항목 키 안내: 키와 동작 사이·구분점 앞은 줄바꿈 없는 공백 — 좁은 패널에서 구분점 뒤에서만 나뉘게 ("Esc"와 "취소"가 갈라지거나 줄이 "·"로 시작하지 않게)
const CREATE_HINT = "⏎\u00a0만들기\u00a0· Esc\u00a0취소";
const NESTED_HINT = "/로\u00a0폴더\u00a0포함";

// 입력 아래 풍선 글자 색: 오류 · 정보 · 키 안내
const NOTE_TONE = { error: "text-danger", info: "text-info", hint: "text-fg-tertiary" } as const;

/**
 * 인라인 이름 입력 (FM-06, 목업 03-07): ⏎ 확정, Esc 취소, 포커스를 잃으면 바뀐 경우만 확정, 빈 이름 확정은 취소
 * 같은 폴더 충돌은 입력 중 바로 알리고 확정을 막음 (예전엔 확정한 뒤 경로가 섞인 오류) — 숨김 이름은 알리기만
 * 트리 키보드 처리로 새지 않게 키 이벤트를 막음
 */
const NameInput: React.FC<NameInputProps> = ({ initial, onSubmit, onCancel, check, hint }) => {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // 처음 한 번만 포커스·선택 (가상 스크롤 재렌더에서 선택이 풀리지 않게)
  useEffect(() => {
    const input = inputRef.current;
    input?.focus();
    input && selectStem(input);
  }, []);
  const issue = value === initial ? null : (check?.(value) ?? null);
  const blocked = issue?.tone === "error";
  const submit = async (): Promise<void> => {
    setBusy(true);
    const failed = await onSubmit(value.trim());
    setBusy(false);
    setError(failed);
  };
  const confirm = (): void => (value.trim() === "" ? onCancel() : blocked ? undefined : void submit());
  const note = error
    ? { tone: "error" as const, text: error }
    : issue
      ? issue
      : hint
        ? { tone: "hint" as const, text: hint }
        : null;
  return (
    <span className="relative min-w-0 flex-1">
      <input
        aria-label="이름"
        aria-invalid={error !== null || blocked}
        ref={inputRef}
        value={value}
        disabled={busy}
        spellCheck={false}
        onChange={(event) => {
          setValue(event.target.value);
          setError(null);
        }}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          event.stopPropagation();
          // 한글 조합을 끝내는 Enter는 제외 (macOS Chromium은 조합 Enter와 일반 Enter를 둘 다 보냄)
          event.key === "Enter" && !event.nativeEvent.isComposing && confirm();
          event.key === "Escape" && onCancel();
        }}
        // 충돌한 채 다른 곳을 누르면 쓰던 이름을 버리지 않고 안내를 남김 (고치거나 Esc)
        onBlur={() =>
          busy || blocked ? undefined : value.trim() === "" || value === initial ? onCancel() : void submit()
        }
        className={cn(
          "h-5 w-full rounded-xs bg-surface-sunken px-1 text-body text-fg outline-1 outline-accent",
          (error || blocked) && "outline-danger",
        )}
      />
      {note && (
        <span
          role={note.tone === "error" ? "alert" : "status"}
          data-component="NameInputNote"
          data-tone={note.tone}
          className={cn(
            "absolute inset-x-0 top-full z-10 rounded-xs px-1 py-px text-caption text-balance popover-solid",
            NOTE_TONE[note.tone],
          )}
        >
          {note.text}
        </span>
      )}
    </span>
  );
};

type TreeRowProps = {
  readonly row: TreeRowModel;
  // 이 대화에서 Claude가 고친 파일 (이름 옆 4px 액센트 점, 목업 03-04)
  readonly claudeTouched?: boolean;
  readonly selected: boolean;
  readonly focused: boolean;
  // 클릭 (⌘·⇧ 다중 선택을 위해 수정 키도 함께)
  readonly onActivate: (row: TreeRowModel, event: React.MouseEvent) => void;
  // 파일 두 번 클릭 (미리보기 탭 고정)
  readonly onPin?: (row: TreeRowModel) => void;
  // 이름 입력 중이면 확정·취소 콜백 (새 항목 행·이름 변경)
  readonly editing: {
    readonly onSubmit: SubmitName;
    readonly onCancel: () => void;
    readonly check?: CheckName | undefined;
  } | null;
  // 끌어 놓기 대상 폴더(또는 그 안)라 강조
  readonly dropHighlight: boolean;
  // 끄는 중인 원본 행 (목업 03: 흐리게 0.45)
  readonly dragSource?: boolean;
  // 우클릭 메뉴가 이 행을 대상으로 열려 있음 (목업 03-06: 선택과 함께 외곽선, 닫으면 외곽선만 사라짐)
  readonly menuTarget?: boolean;
  readonly onContextMenu: (row: TreeRowModel) => void;
  readonly onDragStart: (row: TreeRowModel, event: React.DragEvent) => void;
  readonly onDragOver: (row: TreeRowModel, event: React.DragEvent) => void;
  readonly onDrop: (row: TreeRowModel, event: React.DragEvent) => void;
  // 끌기가 끝남 (트리 밖에 놓거나 취소해도 불림)
  readonly onDragEnd?: () => void;
};

/**
 * 트리 행 (DS 11.3): 26px, 단계당 12px 들여쓰기, 오른쪽 Git 배지
 */
export const TreeRow: React.FC<TreeRowProps> = ({
  row,
  claudeTouched = false,
  selected,
  focused,
  onActivate,
  onPin,
  editing,
  dropHighlight,
  dragSource = false,
  menuTarget = false,
  onContextMenu,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}) => {
  const isDir = row.type === "dir";
  // 안내 행 (목업 03-10): 선택·열기·끌기 없이 한 줄 — 빈 폴더 tertiary, 실패 danger + 원인 툴팁
  const note = row.note;
  // 문제가 있는 파일 (VS Code·Xcode 탐색기처럼): 이름을 오류·경고 색으로, 오른쪽에 개수. 오류가 경고보다 우선
  const errors = useDiagnosticsStore((state) => severityCount(state.files[row.path], "error"));
  const warnings = useDiagnosticsStore((state) => severityCount(state.files[row.path], "warning"));
  // 폴더는 안쪽 파일의 가장 강한 문제 (문자열 선택자라 안정적)
  const inner = useDiagnosticsStore((state) =>
    isDir && !row.draft ? descendantSeverity(state.files, row.path) : null,
  );
  const problem = errors > 0 ? "error" : warnings > 0 ? "warning" : inner;
  // Claude가 방금 고친 파일이면 행이 1.2초 깜빡임 (목업 03-04 Tree Flash) — 접힌 폴더는 안쪽 파일 대신 그 폴더가
  // 행이 생긴 무렵(±1.5초)의 수정만: 스크롤로 다시 그려질 때 지난 수정으로 또 깜빡이지 않게
  const editedAt = useClaudeEditStore((state) =>
    row.draft ? 0 : latestEditOf(state.edits, row.path, isDir && !row.expanded),
  );
  const [mountedAt] = useState(() => Date.now());
  const flash = editedAt > 0 && editedAt >= mountedAt - FLASH_WINDOW_MS;
  return note ? (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-disabled
      data-component="TreeNote"
      data-note={note.kind}
      title={note.kind === "error" ? `이 폴더를 읽지 못했습니다: ${note.message}` : undefined}
      style={insetRowIndent(row.depth)}
      className={cn(
        "flex h-tree-row cursor-default items-center gap-2 text-caption select-none",
        insetRow,
        focused && "outline-2 -outline-offset-2 outline-accent",
        note.kind === "error" ? "text-danger" : "text-fg-tertiary",
      )}
    >
      {/* 펼침 화살표·아이콘 자리만큼 비워 형제 파일 이름과 줄을 맞춤 */}
      <span className="size-3 shrink-0" />
      <span className="flex size-tree-icon shrink-0 items-center justify-center">
        {note.kind === "error" && <Icon concept="blocked" size={12} />}
      </span>
      {/* 실패 원인(Host 문구는 "폴더를 읽을 수 없습니다: 경로…"처럼 길어 잘림)은 툴팁, 행은 짧게 */}
      <span className="min-w-0 flex-1 truncate">{note.kind === "error" ? "읽지 못함" : row.name}</span>
    </div>
  ) : (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={selected}
      {...(isDir && !row.draft ? { "aria-expanded": row.expanded } : {})}
      data-path={row.draft ? undefined : row.path}
      draggable={!row.draft && !editing}
      onClick={(event) => !row.draft && onActivate(row, event)}
      onDoubleClick={() => !row.draft && !isDir && onPin?.(row)}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        !row.draft && onContextMenu(row);
      }}
      onDragStart={(event) => onDragStart(row, event)}
      onDragOver={(event) => onDragOver(row, event)}
      onDrop={(event) => onDrop(row, event)}
      onDragEnd={() => onDragEnd?.()}
      data-drag-source={dragSource || undefined}
      data-menu-target={menuTarget || undefined}
      style={insetRowIndent(row.depth)}
      className={cn(
        "relative isolate flex h-tree-row cursor-default items-center gap-2 text-tree select-none",
        insetRow,
        "hover:bg-hover",
        selected && "bg-selected-inactive group-focus-within/tree:bg-accent-subtle",
        (focused || menuTarget) && "outline-2 -outline-offset-2 outline-accent",
        dropHighlight && "bg-accent-subtle",
        dragSource && "opacity-45",
        row.ignored
          ? "text-fg-tertiary"
          : problem === "error"
            ? "text-danger"
            : problem === "warning"
              ? "text-warning"
              : row.badge
                ? GIT_BADGE_TEXT[row.badge]
                : "text-fg",
      )}
    >
      {flash && (
        <span
          key={editedAt}
          aria-hidden
          data-sync-flash
          data-tree-flash
          // 행 안 쌓임 맥락(isolate)의 맨 뒤: 배경 위, 이름·배지 아래
          className="pointer-events-none absolute inset-0 -z-10"
        />
      )}
      <span className="flex size-3 shrink-0 items-center justify-center">
        {isDir && !row.draft && (
          <Icon
            concept="expand"
            size={12}
            className={cn(
              "text-fg-secondary transition-transform duration-(--duration-fast) ease-standard",
              row.expanded && "rotate-90",
            )}
          />
        )}
      </span>
      <FileIcon
        quiet
        name={row.name}
        isDir={isDir}
        expanded={isDir && row.expanded}
        className={cn(row.ignored && "opacity-50")}
      />
      {editing ? (
        <NameInput
          initial={row.name}
          onSubmit={editing.onSubmit}
          onCancel={editing.onCancel}
          check={editing.check}
          // 새 항목만 키 안내 (중간 폴더를 함께 만들 수 있음은 보이지 않으면 모름)
          hint={row.draft ? (row.type === "dir" ? CREATE_HINT : `${CREATE_HINT}\u00a0· ${NESTED_HINT}`) : undefined}
        />
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="min-w-0 truncate">{row.name}</span>
          {claudeTouched && !isDir && (
            <span
              data-component="ClaudeTouchedDot"
              title="이번 대화에서 Claude가 수정"
              className="size-2 shrink-0 rounded-full bg-accent"
            >
              <span className="sr-only">이번 대화에서 Claude가 수정</span>
            </span>
          )}
        </span>
      )}
      {row.loading && <Spinner className="text-fg-tertiary" />}
      {/* 접힌 폴더의 하위 표시는 점 하나: 문제가 Git 변경보다 우선 (점 두 개가 나란히 서지 않게) */}
      {isDir && inner && !row.expanded ? (
        <span
          data-component="TreeProblemDot"
          className={cn("size-2 shrink-0 rounded-full", inner === "error" ? "bg-danger" : "bg-warning")}
        >
          <span className="sr-only">{inner === "error" ? "안에 오류" : "안에 경고"}</span>
        </span>
      ) : (
        row.descendantBadge &&
        !row.expanded && (
          <span aria-hidden className={cn("size-2 shrink-0 rounded-full", BADGE_DOT[row.descendantBadge])} />
        )
      )}
      {problem && !isDir && (
        <span data-component="TreeProblemCount" className="shrink-0 text-caption font-semibold numeric">
          <span className="sr-only">{problem === "error" ? "오류 " : "경고 "}</span>
          {problem === "error" ? errors : warnings}
        </span>
      )}
      {row.badge && (
        <span className="w-6 shrink-0 text-center text-caption font-semibold">
          <span className="sr-only">Git 상태 </span>
          {row.badge}
        </span>
      )}
    </div>
  );
};
