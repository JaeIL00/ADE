import { TREE_DIR_DRAG_TYPE, TREE_DRAG_TYPE, TREE_ITEMS_DRAG_TYPE, draggedItemsOf } from "./drag-type.mts";
import { useShallow } from "zustand/react/shallow";
import { useChatStore } from "../../stores/chat.mts";
import { claudeTouchedPaths } from "./claude-touched.mts";
import { showDragGhost } from "./drag-ghost.mts";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { parentDirOf } from "../../queries/workspace-events.mts";
import { type FileCommand, type TreeEdit, fileCommandOfKey, movablePaths, targetDirOf } from "./file-ops.mts";
import { clickModeOf, rangeSelection, targetsOf } from "./multi-select.mts";
import { useExplorerStore } from "../../stores/explorer.mts";
import { TYPE_AHEAD_RESET_MS, isTypeAheadKey, treeKeyEffect, typeAheadIndex } from "./tree-keys.mts";
import type { TreeRowModel } from "./tree-model.mts";
import { type CheckName, type SubmitName, TreeRow } from "./TreeRow.tsx";

// 트리 안에서 끄는 항목의 경로 (외부 파일 드롭과 구분)
const DRAG_TYPE = TREE_DRAG_TYPE;

// 행 높이 (DS 11.3, --tree-row-h)
const ROW_HEIGHT = 24;

type FileTreeProps = {
  // 프로젝트 루트 (Claude가 고친 파일 경로를 프로젝트 기준으로)
  readonly root: string;
  readonly rows: readonly TreeRowModel[];
  readonly selected: ProjectPath | null;
  // 고른 행 모두 (다중 선택, 목업 03-06b)
  readonly selection: readonly ProjectPath[];
  // 보고 있는 파일: 바뀌면 그 행으로 포커스·스크롤
  readonly revealPath: ProjectPath | null;
  readonly onToggle: (dir: ProjectPath) => void;
  readonly onOpenFile: (path: ProjectPath, preview?: boolean) => void;
  readonly onSelect: (path: ProjectPath) => void;
  // 인라인 이름 입력 (FM-06)
  readonly edit: TreeEdit | null;
  readonly onSubmitEdit: SubmitName;
  // 이름 입력 중 실시간 검사 (같은 폴더 충돌·숨김 이름, 목업 03-07)
  readonly onCheckEdit?: CheckName;
  readonly onCancelEdit: () => void;
  // 우클릭 (빈 곳이면 null = 프로젝트 루트)
  readonly onContextMenu: (row: TreeRowModel | null) => void;
  // 우클릭 메뉴가 열린 대상 ("" = 빈 곳·트리 전체, null = 닫힘)
  readonly menuTarget?: ProjectPath | null;
  // 단축키 파일 동작 (F2·⌘⌫·⌥⌘C)
  readonly onCommand: (command: FileCommand, row: TreeRowModel) => void;
  // 끌어 놓기 이동: 원본 → 대상 폴더
  readonly onMove: (froms: readonly ProjectPath[], dir: ProjectPath) => void;
  // 밖(Finder)에서 끌어 온 파일을 대상 폴더로 복사
  readonly onImport: (files: readonly File[], dir: ProjectPath) => void;
};

/**
 * 가상 스크롤 파일 트리 (1만 파일 첫 화면 1초 목표, PRD 5.2)
 * 포커스는 트리 컨테이너 하나가 갖고 aria-activedescendant 대신 포커스 행 표시만 이동
 */
export const FileTree: React.FC<FileTreeProps> = ({
  root,
  rows,
  selected,
  selection,
  revealPath,
  onToggle,
  onOpenFile,
  onSelect,
  edit,
  onSubmitEdit,
  onCheckEdit,
  onCancelEdit,
  onContextMenu,
  onCommand,
  onMove,
  onImport,
  menuTarget = null,
}) => {
  const explorerApi = useExplorerStore.useApi();
  const scrollRef = useRef<HTMLDivElement>(null);
  // 이 대화에서 Claude가 고친 파일 (행 옆 점, 목업 03-04) — 내용이 같으면 다시 그리지 않음
  const touched = useChatStore(useShallow((state) => claudeTouchedPaths(state.turns, root)));
  const [focusIndex, setFocusIndex] = useState(0);
  const [keyboard, setKeyboard] = useState(false);
  // 끄는 중인 경로와 놓을 폴더 (강조용)
  const [dragging, setDragging] = useState<readonly ProjectPath[] | null>(null);
  const [dropDir, setDropDir] = useState<ProjectPath | null>(null);
  // React Compiler 도입 전이라 가상화 훅을 그대로 사용 (ARCH O6)
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual은 매 렌더 새 함수를 반환하는 것이 정상
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });
  const clamped = Math.min(focusIndex, Math.max(rows.length - 1, 0));
  const editIndex = rows.findIndex((row) => row.draft || (edit?.kind === "rename" && edit.path === row.path));

  // 입력 행이 화면 밖이면 가상 스크롤이 그리지 않으므로 보이게 스크롤
  useEffect(() => {
    editIndex >= 0 && virtualizer.scrollToIndex(editIndex);
  }, [editIndex, virtualizer]);

  // 드러낼 행으로 한 번만 스크롤 (조상 폴더 목록이 도착해 행이 생긴 뒤, 이후 행 이동엔 따라가지 않음)
  const revealIndex = revealPath ? rows.findIndex((row) => row.path === revealPath) : -1;
  const revealed = useRef<ProjectPath | null>(null);
  useEffect(() => {
    const pending = revealPath !== null && revealPath !== revealed.current && revealIndex >= 0;
    pending && setFocusIndex(revealIndex);
    pending && virtualizer.scrollToIndex(revealIndex, { align: "auto" });
    pending && (revealed.current = revealPath);
  }, [revealPath, revealIndex, virtualizer]);

  // 입력이 끝나면 트리로 포커스 복귀 (키보드로 이어서 조작)
  const editing = edit !== null;
  const wasEditing = useRef(editing);
  useEffect(() => {
    wasEditing.current && !editing && scrollRef.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  // 행 실행: 폴더는 펼침 토글, 파일은 미리보기 탭으로 열기 (다음 한 번 클릭이 대체, 목업 04)
  const activate = (row: TreeRowModel): void => {
    // 안내 행(비어 있음·읽지 못함)은 실제 파일이 아님
    row.note === undefined && onSelect(row.path);
    row.note === undefined && (row.type === "dir" ? onToggle(row.path) : onOpenFile(row.path, true));
  };

  // 포커스 행 이동 + 보이도록 스크롤
  const moveFocus = (index: number): void => {
    setFocusIndex(index);
    virtualizer.scrollToIndex(index);
  };

  // 놓을 폴더 판정: 폴더 행은 자신, 파일 행·빈 곳은 부모·루트
  const dragOver = (dir: ProjectPath, event: React.DragEvent): void => {
    // 밖(Finder)에서 끌어 온 파일: 트리 안 끌기가 아닐 때만
    const external = dragging === null && event.dataTransfer.types.includes("Files");
    const allowed = external || (dragging !== null && movablePaths(dragging, dir).length > 0);
    allowed && event.preventDefault();
    // 트리 안은 이동, 밖에서 온 파일은 복사 (입력창 위도 복사 표시 — DropZone)
    allowed && (event.dataTransfer.dropEffect = external ? "copy" : "move");
    event.stopPropagation();
    setDropDir(allowed ? dir : null);
  };
  const drop = (dir: ProjectPath, event: React.DragEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    const files = dragging === null ? Array.from(event.dataTransfer.files) : [];
    const froms = movablePaths(
      draggedItemsOf(event.dataTransfer).map((item) => item.path as ProjectPath),
      dir,
    );
    files.length > 0 && onImport(files, dir);
    froms.length > 0 && onMove(froms, dir);
    setDragging(null);
    setDropDir(null);
  };

  // 앞글자 이동 (목업 03-02): 잠깐 사이에 친 글자를 이어 붙여 이름으로 찾음
  const typed = useRef({ text: "", at: 0 });
  const typeAhead = (event: React.KeyboardEvent): void => {
    const now = event.timeStamp;
    const text = now - typed.current.at > TYPE_AHEAD_RESET_MS ? event.key : typed.current.text + event.key;
    typed.current = { text, at: now };
    const index = typeAheadIndex(rows, clamped, text);
    event.preventDefault();
    setKeyboard(true);
    index !== null && moveFocus(index);
    const target = index === null ? undefined : rows[index];
    target && onSelect(target.path);
  };

  const navigate = (event: React.KeyboardEvent): void => {
    const effect = treeKeyEffect(rows, clamped, event.key);
    // 화살표·Enter가 아닌 글자는 앞글자 이동
    effect.type === "none" && isTypeAheadKey(event) ? typeAhead(event) : move(event, effect);
  };

  const move = (event: React.KeyboardEvent, effect: ReturnType<typeof treeKeyEffect>): void => {
    const target = effect.type === "none" ? null : rows[effect.index];
    // ⇧↑↓: 기준 행은 두고 범위를 늘리거나 줄임 (Finder·WAI-ARIA 다중 선택 트리, NB)
    const extend = event.shiftKey && effect.type === "focus" && (event.key === "ArrowUp" || event.key === "ArrowDown");
    effect.type !== "none" && event.preventDefault();
    setKeyboard(true);
    effect.type === "focus" && moveFocus(effect.index);
    effect.type === "toggle" && target && onToggle(target.path);
    effect.type === "activate" && target && activate(target);
    extend && target && explorerApi.getState().setSelection(rangeSelection(rows, selected, target.path));
    !extend && target && target.note === undefined && onSelect(target.path);
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    // 파일 동작은 선택 행 기준 (클릭 선택 후 단축키)
    const current = rows.find((row) => row.path === selected) ?? rows[clamped];
    const command = current && !current.draft && !current.note ? fileCommandOfKey(event.nativeEvent) : null;
    command && event.preventDefault();
    return command && current ? onCommand(command, current) : navigate(event);
  };

  return (
    <div
      ref={scrollRef}
      role="tree"
      aria-label="파일"
      aria-multiselectable
      tabIndex={0}
      onKeyDown={onKeyDown}
      onMouseDown={() => setKeyboard(false)}
      // Tab으로 들어오면 바로 현재 행에 포커스 링 (화살표를 누르기 전에도 위치가 보이게, WCAG 2.4.7), 벗어나면 끔
      onFocus={(event) =>
        event.target === event.currentTarget && event.currentTarget.matches(":focus-visible") && setKeyboard(true)
      }
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setKeyboard(false)}
      onContextMenu={(event) => {
        event.preventDefault();
        onContextMenu(null);
      }}
      onDragOver={(event) => dragOver("" as ProjectPath, event)}
      onDragLeave={(event) => event.currentTarget === event.target && setDropDir(null)}
      onDrop={(event) => drop("" as ProjectPath, event)}
      onDragEnd={() => {
        setDragging(null);
        setDropDir(null);
      }}
      data-menu-target={menuTarget === "" || undefined}
      // 빈 곳 우클릭: 메뉴가 프로젝트 루트를 대상으로 하므로 트리 전체에 외곽선 (Finder 목록과 같음)
      className={cn(
        "group/tree min-h-0 flex-1 overflow-y-auto outline-none",
        dropDir === "" && "bg-accent-subtle",
        menuTarget === "" && "inset-ring-2 inset-ring-accent",
      )}
    >
      <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];
          const editing = row?.draft || (edit?.kind === "rename" && edit.path === row?.path);
          return row ? (
            <div
              key={row.path}
              // 입력 오류 풍선이 다음 행 위로 보이게
              className={cn("absolute inset-x-0 top-0", editing && "z-10")}
              style={{ transform: `translateY(${item.start}px)` }}
            >
              <TreeRow
                row={row}
                claudeTouched={touched.includes(row.path)}
                selected={selection.includes(row.path)}
                focused={keyboard && item.index === clamped}
                menuTarget={menuTarget === row.path}
                onActivate={(clicked, event) => {
                  setFocusIndex(item.index);
                  // ⌘클릭 더하기·빼기, ⇧클릭 범위 — 열지 않음 (Finder·VS Code)
                  const mode = clickModeOf(event);
                  mode === "single" && activate(clicked);
                  mode === "toggle" &&
                    clicked.note === undefined &&
                    explorerApi.getState().toggleSelection(clicked.path);
                  mode === "range" &&
                    clicked.note === undefined &&
                    explorerApi.getState().setSelection(rangeSelection(rows, selected, clicked.path));
                }}
                // 두 번 클릭: 그 파일을 고정 탭으로 (미리보기에서 벗어남)
                onPin={(clicked) => onOpenFile(clicked.path, false)}
                editing={editing ? { onSubmit: onSubmitEdit, onCancel: onCancelEdit, check: onCheckEdit } : null}
                dropHighlight={
                  dropDir !== null && dropDir !== "" && (row.path === dropDir || parentDirOf(row.path) === dropDir)
                }
                onContextMenu={(clicked) => {
                  setFocusIndex(item.index);
                  // 여럿 고른 행 중 하나를 우클릭하면 고른 것 그대로 (밖이면 그 행만 고름, Finder 규칙)
                  targetsOf(selection, clicked.path).length > 1 || onSelect(clicked.path);
                  onContextMenu(clicked);
                }}
                dragSource={dragging?.includes(row.path) ?? false}
                onDragStart={(dragged, event) => {
                  // 여럿 고른 행 중 하나를 끌면 고른 것 모두 (Finder·VS Code, NB)
                  const items = targetsOf(selection, dragged.path).map((path) => ({
                    path,
                    dir: rows.some((item) => item.path === path && item.type === "dir"),
                  }));
                  event.dataTransfer.setData(DRAG_TYPE, dragged.path);
                  event.dataTransfer.setData(TREE_ITEMS_DRAG_TYPE, JSON.stringify(items));
                  // 모두 폴더일 때만 폴더 표시 (에디터는 파일이 하나라도 있으면 받음)
                  items.every((item) => item.dir) && event.dataTransfer.setData(TREE_DIR_DRAG_TYPE, "");
                  // 트리 안은 이동, 입력창은 첨부(복사) — move만 허용하면 입력창 위에서 복사 표시(+)를 못 씀
                  event.dataTransfer.effectAllowed = "copyMove";
                  showDragGhost(event, items.length > 1 ? `${items.length}개 항목` : dragged.name);
                  setDragging(items.map((item) => item.path));
                }}
                // 트리 밖(입력창)에 놓거나 취소해도 끄는 상태를 풂 (남아 있으면 원본이 흐린 채로 남음)
                onDragEnd={() => {
                  setDragging(null);
                  setDropDir(null);
                }}
                onDragOver={(target, event) => dragOver(targetDirOf(target), event)}
                onDrop={(target, event) => drop(targetDirOf(target), event)}
              />
            </div>
          ) : null;
        })}
      </div>
    </div>
  );
};
