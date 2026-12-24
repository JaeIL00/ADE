import { DelayedLoading } from "../../components/ui/DelayedLoading.tsx";
import { ScopeHead } from "../workspaces/ScopeHead.tsx";
import { EmptyState } from "../../components/ui/EmptyState.tsx";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { CodeSearchResult } from "#shared/domain/code-search.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { cn } from "../../lib/cn.mts";
import { insetRow, insetRowIndent } from "../../lib/inset-row.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { useSearchStore } from "../../stores/search.mts";
import { useLayoutStore } from "../../stores/layout.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { FileIcon } from "../explorer/FileIcon.tsx";
import { usePathActions } from "../explorer/use-path-actions.mts";
import {
  type SearchCommand,
  type SearchRow,
  allNodeKeys,
  buildSearchTree,
  flattenSearchTree,
  locationOf,
  searchKeyEffect,
  searchMenuItems,
} from "./search-tree.mts";

// 입력 후 검색까지 대기 (ms), 행 높이 (DS 11.3, --tree-row-h)
const DEBOUNCE_MS = 250;
const ROW_HEIGHT = 24;

type SearchPanelProps = {
  readonly client: WorkspaceClient;
  // Finder·경로 복사 (우클릭 메뉴)
  readonly root: string;
  readonly showError: (message: string) => void;
  readonly notify: (title: string) => void;
  // 일치 위치로 이동: 파일을 열고 커서 이동
  readonly onOpenMatch: (path: ProjectPath, line: number, column: number) => void;
};

// 헤더 아이콘 버튼 (툴팁 필수, DS 9.1)
const HeaderButton: React.FC<{
  readonly icon: IconConcept;
  readonly label: string;
  readonly onClick: () => void;
  readonly disabled?: boolean;
}> = ({ icon, label, onClick, disabled = false }) => (
  <Tooltip label={label}>
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="hit-area relative flex size-control-sm items-center justify-center rounded-md text-fg-secondary hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40"
    >
      <Icon concept={icon} />
    </button>
  </Tooltip>
);

// 일치 개수 배지
const CountBadge: React.FC<{ readonly count: number }> = ({ count }) => <Badge>{count}</Badge>;

// 일치 줄 미리보기: 일치 부분 강조
const MatchPreview: React.FC<{ readonly row: Extract<SearchRow, { kind: "match" }> }> = ({ row }) => {
  const { preview, start, length } = row.match;
  return (
    <span className="min-w-0 flex-1 truncate font-mono text-caption">
      <span className="text-fg-secondary">{preview.slice(0, start)}</span>
      <mark className="rounded-xs bg-warning-subtle text-fg">{preview.slice(start, start + length)}</mark>
      <span className="text-fg-secondary">{preview.slice(start + length)}</span>
    </span>
  );
};

type ResultRowProps = {
  readonly row: SearchRow;
  readonly focused: boolean;
  readonly onActivate: (row: SearchRow) => void;
  readonly onToggle: (row: SearchRow) => void;
  readonly onContextMenu: (row: SearchRow) => void;
};

// 결과 행: 폴더는 접기 토글, 파일은 첫 일치로 열기(화살표는 접기), 일치 줄은 그 위치로 열기
const ResultRow: React.FC<ResultRowProps> = ({ row, focused, onActivate, onToggle, onContextMenu }) => {
  const branch = row.kind !== "match";
  return (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={focused}
      {...(branch ? { "aria-expanded": row.expanded } : {})}
      title={row.kind === "match" ? `${row.path}:${row.match.line}` : row.kind === "file" ? row.path : undefined}
      onClick={() => onActivate(row)}
      onContextMenu={(event) => {
        event.preventDefault();
        onContextMenu(row);
      }}
      style={insetRowIndent(row.depth)}
      className={cn(
        "flex h-tree-row cursor-default items-center gap-2 text-tree text-fg select-none hover:bg-hover",
        insetRow,
        focused && "outline-2 -outline-offset-2 outline-accent",
      )}
    >
      <span
        // 파일 행은 클릭하면 열리므로 접기는 화살표로
        onClick={(event) => row.kind === "file" && (event.stopPropagation(), onToggle(row))}
        className="flex size-3 shrink-0 items-center justify-center"
      >
        {branch && (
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
      {row.kind === "dir" && (
        <>
          <FileIcon name={row.name} isDir expanded={row.expanded} />
          <span className="min-w-0 flex-1 truncate">{row.name}</span>
          <CountBadge count={row.count} />
        </>
      )}
      {row.kind === "file" && (
        <>
          <FileIcon name={row.name} isDir={false} expanded={false} />
          {/* 폴더 행 아래에 있으므로 경로를 다시 쓰지 않음 (Git 패널 트리 보기·VS Code 검색 트리와 같음) */}
          <span className="min-w-0 flex-1 truncate">{row.name}</span>
          <CountBadge count={row.count} />
        </>
      )}
      {row.kind === "match" && (
        <>
          <MatchPreview row={row} />
          <span className="shrink-0 text-caption text-fg-tertiary tabular-nums">{row.match.line}</span>
        </>
      )}
    </div>
  );
};

// 결과 요약 문구
const summaryOf = (result: CodeSearchResult): string => {
  const total = result.files.reduce((sum, file) => sum + file.count, 0);
  return result.files.length === 0 ? "결과 없음" : `${result.files.length}개 파일에서 ${total}개 줄`;
};

// 입력값을 잠시 뒤 스토어에 반영 (타이핑마다 검색하지 않게)
const useDebouncedQuery = (): readonly [string, (value: string) => void] => {
  const stored = useSearchStore((state) => state.query);
  const setQuery = useSearchStore((state) => state.setQuery);
  const [draft, setDraft] = useState(stored);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(draft), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draft, setQuery]);
  return [draft, setDraft];
};

/**
 * 코드 검색 (파일 내용): 결과를 폴더 트리로, 폴더·파일은 접고 펼침
 */
export const SearchPanel: React.FC<SearchPanelProps> = ({ client, root, showError, notify, onOpenMatch }) => {
  const paths = usePathActions({ root, showError, notify });
  const [draft, setDraft] = useDebouncedQuery();
  const query = useSearchStore((state) => state.query);
  const caseSensitive = useSearchStore((state) => state.caseSensitive);
  const toggleCase = useSearchStore((state) => state.toggleCase);
  const collapsed = useSearchStore((state) => state.collapsed);
  const toggle = useSearchStore((state) => state.toggle);
  const setCollapsed = useSearchStore((state) => state.setCollapsed);
  const active = query.trim() !== "";
  // 패널에 들어올 때마다 검색어 입력 (⌘⇧F·활동 막대): 접혀 있던 패널은 이 효과 뒤에 펼쳐져 다음 프레임에 포커스
  const inputRef = useRef<HTMLInputElement>(null);
  const sideOpen = useLayoutStore((state) => !state.collapsed.side);
  useEffect(() => {
    const frame = sideOpen
      ? requestAnimationFrame(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        })
      : 0;
    return () => cancelAnimationFrame(frame);
  }, [sideOpen]);

  const search = useQuery({
    queryKey: ["codeSearch", query, caseSensitive],
    queryFn: async () => {
      const result = await client.request("fs.grep", { query, caseSensitive });
      return result.ok ? result.value : Promise.reject(new Error(result.error.message));
    },
    enabled: active,
    placeholderData: keepPreviousData,
    // 패널로 돌아올 때마다 저장소 전체를 다시 훑지 않음 (다시 검색 버튼·⏎로 새로 고침)
    staleTime: Infinity,
  });
  const result = active ? search.data : undefined;
  const tree = useMemo(() => buildSearchTree(result?.files ?? []), [result]);
  const rows = useMemo(() => flattenSearchTree(tree, collapsed), [tree, collapsed]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const [focusIndex, setFocusIndex] = useState(0);
  const [keyboard, setKeyboard] = useState(false);
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual은 매 렌더 새 함수를 반환하는 것이 정상
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });
  const clamped = Math.min(focusIndex, Math.max(rows.length - 1, 0));

  // 포커스 행 이동 + 보이도록 스크롤
  const moveFocus = (index: number): void => {
    setFocusIndex(index);
    virtualizer.scrollToIndex(index);
  };

  // 입력창 ↓: 결과 첫 행으로 포커스
  const enterResults = (event: React.KeyboardEvent): void => {
    event.preventDefault();
    setKeyboard(true);
    scrollRef.current?.focus();
  };

  const activate = (row: SearchRow): void =>
    row.kind === "match"
      ? onOpenMatch(row.path, row.match.line, row.match.column)
      : row.kind === "file"
        ? onOpenMatch(row.path, row.first?.line ?? 1, row.first?.column ?? 1)
        : toggle(row.key);

  // 네이티브 우클릭 메뉴 (D3): 고른 항목을 실행
  const openContextMenu = async (row: SearchRow): Promise<void> => {
    const result = hasAdeBridge()
      ? await window.ade.invoke("contextMenu.popup", { items: [...searchMenuItems(row)] })
      : null;
    const id = result?.ok ? (result.value.id as SearchCommand | null) : null;
    const handlers: Readonly<Record<SearchCommand, () => void>> = {
      reveal: () => void paths.reveal(row.path),
      copyPath: () => void paths.copyPath(row.path, false),
      copyRelativePath: () => void paths.copyPath(row.path, true),
      copyLocation: () => void paths.copyText(locationOf(row), "경로:줄 복사함"),
    };
    id && handlers[id]();
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    const effect = searchKeyEffect(rows, clamped, event.key);
    const target = effect.type === "none" ? undefined : rows[effect.index];
    effect.type !== "none" && event.preventDefault();
    setKeyboard(true);
    effect.type === "focus" && moveFocus(effect.index);
    effect.type === "toggle" && target && toggle(target.key);
    effect.type === "activate" && target && activate(target);
  };

  const hasResults = rows.length > 0;
  return (
    // 파일 아이콘 컬러: 머무름 또는 검색 입력·결과에 포커스가 있는 동안 (DS 11.3)
    <div data-component="SearchPanel" className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-bar-md shrink-0 items-center gap-1 pr-4 pl-inset-panel section-label">
        <span className="min-w-0 flex-1 truncate">코드 검색</span>
        <HeaderButton icon="restart" label="다시 검색" disabled={!active} onClick={() => void search.refetch()} />
        <HeaderButton
          icon="collapseAll"
          label="모두 접기"
          disabled={!hasResults}
          onClick={() => setCollapsed(allNodeKeys(tree))}
        />
        <HeaderButton icon="expandAll" label="모두 펼치기" disabled={!hasResults} onClick={() => setCollapsed([])} />
      </header>
      {/* 범위 머리 (설계 4.8): 이 패널은 지금 작업 공간만 */}
      <ScopeHead />
      <div className="shrink-0 px-inset-panel pb-2">
        <div className="relative">
          <input
            ref={inputRef}
            aria-label="검색어"
            placeholder="파일 내용 검색"
            spellCheck={false}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              event.key === "Enter" && !event.nativeEvent.isComposing && void search.refetch();
              event.key === "ArrowDown" && hasResults && enterResults(event);
            }}
            className={cn(
              "h-control-md w-full rounded-md border border-separator-strong bg-surface-raised pr-8 pl-2 text-body text-fg",
              "placeholder:text-fg-tertiary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent",
            )}
          />
          <Tooltip label="대소문자 구분">
            <button
              type="button"
              aria-label="대소문자 구분"
              aria-pressed={caseSensitive}
              onClick={toggleCase}
              className={cn(
                "hit-area absolute top-1/2 right-1 flex size-control-sm -translate-y-1/2 items-center justify-center rounded-md text-fg-secondary hover:bg-hover",
                "focus-visible:outline-2 focus-visible:outline-accent",
                caseSensitive && "bg-accent-subtle text-accent hover:bg-accent-subtle",
              )}
            >
              <Icon concept="caseSensitive" />
            </button>
          </Tooltip>
        </div>
        <p role="status" className="mt-1 min-h-4 text-caption text-fg-tertiary">
          {!active ? (
            // 빈 상태: 무엇을 하면 되는지 (다른 패널의 빈 상태처럼, DS 16). 입력하면 잠시 뒤 바로 검색 — ⏎는 다시 검색일 뿐이라
            // "⏎로 검색"이라고 하면 눌러야 검색되는 것처럼 읽혔음
            "찾을 글자를 입력하면 바로 검색합니다. ↓로 결과로 이동합니다."
          ) : search.isError ? (
            // 다음 행동까지 (DS 16)
            `검색하지 못했습니다. ${search.error.message} 검색어를 바꾸거나 다시 검색하세요.`
          ) : !result || search.isFetching ? (
            <DelayedLoading>검색 중…</DelayedLoading>
          ) : result.files.length === 0 ? (
            // 결과 없음은 아래 빈 상태 제목이 보여 줌 — 화면에는 두 번 쓰지 않고 읽기 프로그램 알림만 남김
            <span className="sr-only">{summaryOf(result)}</span>
          ) : (
            summaryOf(result)
          )}
          {active && result?.truncated && !search.isFetching && " · 결과가 많아 일부만 표시"}
        </p>
      </div>
      {/* 결과 없음: 요약 줄 한 마디로 끝나 아래가 빈 채였음 → 무엇을 바꿔 볼지까지 (Apple ContentUnavailableView.search) */}
      {active && result && !search.isFetching && result.files.length === 0 && (
        <EmptyState
          component="SearchEmpty"
          icon="search"
          title={`‘${query.trim()}’에 대한 결과 없음`}
          description={
            caseSensitive
              ? "철자를 확인하거나 대소문자 구분을 꺼 보세요."
              : "철자를 확인하거나 다른 낱말로 찾아 보세요."
          }
        />
      )}
      <div
        ref={scrollRef}
        role="tree"
        aria-label="검색 결과"
        tabIndex={hasResults ? 0 : -1}
        onKeyDown={onKeyDown}
        onMouseDown={() => setKeyboard(false)}
        className="min-h-0 flex-1 overflow-y-auto outline-none"
      >
        <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index];
            return row ? (
              <div
                key={row.key}
                className="absolute inset-x-0 top-0"
                style={{ transform: `translateY(${item.start}px)` }}
              >
                <ResultRow
                  row={row}
                  focused={keyboard && item.index === clamped}
                  onActivate={(clicked) => {
                    setFocusIndex(item.index);
                    activate(clicked);
                  }}
                  onToggle={(clicked) => {
                    setFocusIndex(item.index);
                    toggle(clicked.key);
                  }}
                  onContextMenu={(clicked) => {
                    setFocusIndex(item.index);
                    void openContextMenu(clicked);
                  }}
                />
              </div>
            ) : null;
          })}
        </div>
      </div>
    </div>
  );
};
