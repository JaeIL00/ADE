import { useQueryClient } from "@tanstack/react-query";
import { ScopeHead } from "../workspaces/ScopeHead.tsx";
import { DelayedLoading } from "../../components/ui/DelayedLoading.tsx";
import { InlineError } from "../../components/ui/InlineError.tsx";
import { parentDirOf, queryKeys } from "../../queries/workspace-events.mts";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { AlertDialog } from "../../components/ui/AlertDialog.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { useEditorStore } from "../../stores/editor.mts";
import { useChatStore } from "../../stores/chat.mts";
import { claudeTouchedPaths } from "./claude-touched.mts";
import { hasOpenChildren, useExplorerStore } from "../../stores/explorer.mts";
import { targetsOf } from "./multi-select.mts";
import { type WorkspaceClient, useDirEntries, useGitStatus } from "../../queries/fs.mts";
import { FileTree } from "./FileTree.tsx";
import {
  type FileCommand,
  baseNameOf,
  explorerMenuItems,
  explorerMultiMenuItems,
  trashTitle,
  insertDraftRow,
  isWithin,
  nameError,
  nameIssue,
  type NameIssue,
  targetDirOf,
  type TrashFacts,
  trashDescription,
} from "./file-ops.mts";
import { buildGitIndex, expandableDirs, flattenTree, hasPendingDirs, type TreeRowModel } from "./tree-model.mts";
import { useFileActions } from "./use-file-actions.mts";
import { useBranchActions } from "../git/use-branch-actions.mts";
import { BranchCapsule } from "./BranchCapsule.tsx";
import { LoadingText } from "../../components/ui/Spinner.tsx";

type ExplorerPanelProps = {
  readonly client: WorkspaceClient;
  readonly root: string;
  readonly projectName: string;
  // preview: 한 번 클릭으로 연 미리보기 탭
  readonly onOpenFile: (path: ProjectPath, preview?: boolean) => void;
  readonly showError: (message: string) => void;
  readonly notify: (title: string) => void;
  // 파일을 대화 입력창에 첨부 (FM-07)
  readonly onAttachToChat?: (path: ProjectPath) => void;
  // 폴더에서 새 셸 (우클릭 "터미널에서 열기", 목업 03-06b)
  readonly onOpenTerminal?: (dir: ProjectPath) => void;
};

// 전체 펼치기 상한: 큰 저장소에서 fs.list 요청이 폭주하지 않게
const EXPAND_ALL_LIMIT = 1000;

// 탐색기 (FM-01~04·06, 목업 ExplorerPanel): 헤더 32px + 가상 스크롤 트리
export const ExplorerPanel: React.FC<ExplorerPanelProps> = ({
  client,
  root,
  projectName,
  onOpenFile,
  showError,
  notify,
  onAttachToChat,
  onOpenTerminal,
}) => {
  const editorApi = useEditorStore.useApi();
  const chatApi = useChatStore.useApi();
  const explorerApi = useExplorerStore.useApi();
  const expanded = useExplorerStore((state) => state.expanded);
  const selected = useExplorerStore((state) => state.selected);
  const selection = useExplorerStore((state) => state.selection);
  const toggle = useExplorerStore((state) => state.toggle);
  const select = useExplorerStore((state) => state.select);
  const setExpanded = useExplorerStore((state) => state.setExpanded);
  const expandMany = useExplorerStore((state) => state.expandMany);
  const collapseAll = useExplorerStore((state) => state.collapseAll);
  const expandingAll = useExplorerStore((state) => state.expandingAll);
  const setExpandingAll = useExplorerStore((state) => state.setExpandingAll);
  const reveal = useExplorerStore((state) => state.reveal);
  const edit = useExplorerStore((state) => state.edit);
  const setEdit = useExplorerStore((state) => state.setEdit);
  const { entries, errors } = useDirEntries(client, expanded);
  const queryClient = useQueryClient();
  const gitStatus = useGitStatus(client);
  const branchActions = useBranchActions(client);
  const chatRunning = useChatStore((state) => state.running);
  const git = useMemo(() => buildGitIndex(gitStatus.data?.files ?? []), [gitStatus.data]);
  const tree = useMemo(() => flattenTree({ expanded, entries, git, errors }), [expanded, entries, git, errors]);
  const rows = useMemo(() => insertDraftRow(tree, edit), [tree, edit]);
  const actions = useFileActions({ client, root, onOpenFile, showError, notify });
  // 휴지통 확인 대상 (R3: 반드시 확인, 기본 포커스 취소)
  const [trashTarget, setTrashTarget] = useState<readonly ProjectPath[] | null>(null);
  // 확인 대화상자를 열 때의 사실 (목업 03-08): 변경·Claude 수정·탭 — 무엇이 함께 사라지는지. 연 순간의 값으로 고정
  const [trashFacts, setTrashFacts] = useState<TrashFacts | null>(null);
  const changedFiles = gitStatus.data?.files;
  // 고른 경로가 폴더인지 (보이는 행 기준 — 접혀 안 보이면 파일로 봄)
  const isDirPath = useCallback(
    (path: ProjectPath): boolean => rows.some((row) => row.path === path && row.type === "dir"),
    [rows],
  );
  const openTrash = useCallback(
    (paths: readonly ProjectPath[]): void => {
      const within = (path: string): boolean => paths.some((target) => isWithin(path, target));
      const tabs = editorApi.getState().tabs.filter((tab) => !tab.diff && within(tab.path));
      setTrashFacts({
        isDir: paths.some(isDirPath),
        changed: (changedFiles ?? []).filter((file) => within(file.path)).length,
        touched: claudeTouchedPaths(chatApi.getState().turns, root).filter(within).length,
        openTabs: tabs.filter((tab) => !tab.dirty).length,
        dirtyTabs: tabs.filter((tab) => tab.dirty).length,
        count: paths.length,
      });
      setTrashTarget(paths);
    },
    [changedFiles, root, isDirPath, editorApi, chatApi],
  );
  // 전체 펼치기: 폴더 목록이 도착할 때마다 한 단계씩 더 펼치고, 더 없으면 종료
  useEffect(() => {
    const next = expandingAll ? expandableDirs(entries, expanded) : [];
    const room = EXPAND_ALL_LIMIT - expanded.size;
    const done = next.length === 0 ? !hasPendingDirs(entries, expanded, errors) : room <= 0;
    expandingAll && (done ? setExpandingAll(false) : next.length > 0 && expandMany(next.slice(0, room)));
  }, [expandingAll, entries, errors, expanded, expandMany, setExpandingAll]);

  // 보고 있는 파일 (diff 탭도 그 파일 경로)
  // 새 파일 탭은 디스크에 없어 드러내지 않음 (보던 위치가 저장 대화상자의 시작 폴더)
  const activePath = useEditorStore(
    (state) => state.tabs.find((tab) => tab.key === state.active && !tab.untitled)?.path ?? null,
  );
  // 활성 탭이 바뀌면 탐색기에서 그 파일을 드러냄 (접힌 조상 폴더 펼침 + 선택)
  useEffect(() => {
    activePath && reveal(activePath);
  }, [activePath, reveal]);

  // 새 항목 입력 시작: 부모 폴더를 펼쳐 입력 행이 보이게
  const startCreate = useCallback(
    (row: TreeRowModel | null, type: "file" | "dir") => {
      const parent = targetDirOf(row);
      parent && setExpanded(parent, true);
      setEdit({ kind: "create", parent, type });
    },
    [setExpanded, setEdit],
  );

  // 행 동작: 여럿 고른 행 중 하나에서 부르면 고른 것 모두 (목업 03-06b), 하나에만 맞는 동작은 하나일 때만
  const run = useCallback(
    (command: FileCommand, row: TreeRowModel | null): void => {
      const path = row?.path ?? ("" as ProjectPath);
      const targets = row ? targetsOf(selection, row.path) : [path];
      const single = targets.length === 1;
      const handlers: Readonly<Record<FileCommand, () => void>> = {
        newFile: () => single && startCreate(row, "file"),
        newFolder: () => single && startCreate(row, "dir"),
        reveal: () => void actions.reveal(path),
        openInTerminal: () => single && row?.type === "dir" && onOpenTerminal?.(path),
        copyPath: () => void actions.copyPaths(targets, false),
        copyRelativePath: () => void actions.copyPaths(targets, true),
        // 폴더는 첨부하지 않음 (파일만)
        attach: () => row && targets.forEach((target) => onAttachToChat?.(target)),
        collapseChildren: () => single && row?.type === "dir" && explorerApi.getState().collapseChildren(path),
        rename: () => single && row && setEdit({ kind: "rename", path }),
        trash: () => row && openTrash(targets),
      };
      handlers[command]();
    },
    [actions, startCreate, setEdit, onAttachToChat, onOpenTerminal, openTrash, selection, explorerApi],
  );

  // 네이티브 우클릭 메뉴 (D3): 고른 항목을 실행. 열린 동안 대상에 외곽선 (목업 03-06, 메뉴가 닫히면 응답이 옴)
  const [menuTarget, setMenuTarget] = useState<ProjectPath | null>(null);
  const openContextMenu = useCallback(
    async (row: TreeRowModel | null) => {
      setMenuTarget(row?.path ?? ("" as ProjectPath));
      const result = hasAdeBridge()
        ? await window.ade.invoke("contextMenu.popup", {
            items: [
              ...(row && targetsOf(selection, row.path).length > 1
                ? explorerMultiMenuItems(selection.length)
                : explorerMenuItems(
                    row,
                    row?.type === "dir" && hasOpenChildren(explorerApi.getState().expanded, row.path),
                  )),
            ],
          })
        : null;
      setMenuTarget(null);
      const id = result?.ok ? (result.value.id as FileCommand | null) : null;
      id && run(id, row);
    },
    [run, selection, explorerApi],
  );

  // 입력 확정: 이름 검사 → 생성 또는 이름 변경, 성공하면 입력 종료
  const submitEdit = useCallback(
    async (name: string): Promise<string | null> => {
      const invalid = nameError(name);
      const error =
        invalid ??
        (edit?.kind === "create"
          ? await actions.create(edit.parent, name, edit.type)
          : edit?.kind === "rename"
            ? await actions.rename(edit.path, name)
            : null);
      error === null && setEdit(null);
      return error;
    },
    [actions, edit, setEdit],
  );

  // 입력 중 검사: 이미 읽어 둔 대상 폴더 목록과 비교 (확정 전에 충돌을 알림, 목업 03-07)
  const checkEdit = useCallback(
    (name: string): NameIssue | null => {
      const dir = edit?.kind === "create" ? edit.parent : edit ? parentDirOf(edit.path) : null;
      const renaming = edit?.kind === "rename" ? rows.find((row) => row.path === edit.path) : undefined;
      return edit && dir !== null
        ? nameIssue(name, entries.get(dir) ?? [], {
            type: edit.kind === "create" ? edit.type : renaming?.type === "dir" ? "dir" : "file",
            current: edit.kind === "rename" ? baseNameOf(edit.path) : null,
          })
        : null;
    },
    [edit, entries, rows],
  );

  const selectedRow = rows.find((row) => row.path === selected) ?? null;

  return (
    // 파일 아이콘 컬러: 머무름·키보드 탐색일 때만 (파일을 클릭해 열면 흑백으로 돌아감, DS 11.3)
    <div
      data-component="ExplorerPanel"
      data-icon-zone="pointer"
      className="group/explorer flex min-h-0 flex-1 flex-col"
    >
      <header className="flex h-bar-md shrink-0 items-center gap-1 pr-4 pl-inset-panel section-label">
        {/* 머리글은 기능 이름으로 통일 (DS 4.2). 프로젝트 이름은 타이틀 바 스위처에 있음 */}
        <span title={projectName} className="min-w-0 flex-1 truncate">
          탐색기
        </span>
        <span className="flex opacity-0 group-focus-within/explorer:opacity-100 group-hover/explorer:opacity-100">
          <IconButton icon="newFile" label="새 파일" onClick={() => startCreate(selectedRow, "file")} />
          <IconButton icon="newFolder" label="새 폴더" onClick={() => startCreate(selectedRow, "dir")} />
          <IconButton icon="expandAll" label="전체 펼치기" onClick={() => setExpandingAll(true)} />
          <IconButton icon="collapseAll" label="전체 접기" onClick={collapseAll} />
        </span>
      </header>
      {/* 범위 머리 (설계 4.8): 이 패널은 지금 작업 공간만. 브랜치 전환은 여기서만 (Git 저장소일 때) */}
      <ScopeHead
        branchSlot={
          gitStatus.data?.branch && (
            <BranchCapsule branch={gitStatus.data.branch} actions={branchActions} busy={chatRunning} />
          )
        }
      />
      {entries.has("" as ProjectPath) ? (
        <FileTree
          root={root}
          rows={rows}
          selected={selected}
          selection={selection}
          revealPath={activePath}
          onToggle={toggle}
          onOpenFile={onOpenFile}
          onSelect={select}
          edit={edit}
          onSubmitEdit={submitEdit}
          onCheckEdit={checkEdit}
          onCancelEdit={() => setEdit(null)}
          onContextMenu={(row) => void openContextMenu(row)}
          menuTarget={menuTarget}
          onCommand={run}
          onMove={(froms, dir) => void actions.move(froms, dir)}
          // 웹 미리보기(브리지 없음)·브라우저에서 끈 그림처럼 디스크 경로가 없는 파일은 건너뜀
          onImport={(files, dir) => {
            const sources = hasAdeBridge() ? files.map((file) => window.ade.getPathForFile(file)).filter(Boolean) : [];
            sources.length > 0 && void actions.importFiles(sources, dir);
          }}
        />
      ) : errors.has("" as ProjectPath) ? (
        // 프로젝트 폴더 자체를 읽지 못함: "불러오는 중"에 머물지 않고 원인 + 다시 시도
        <div className="px-inset-panel">
          <InlineError
            component="ExplorerError"
            message="프로젝트 폴더를 읽지 못했습니다."
            detail={errors.get("" as ProjectPath)}
            onRetry={() => void queryClient.invalidateQueries({ queryKey: queryKeys.fsList("" as ProjectPath) })}
          />
        </div>
      ) : (
        <DelayedLoading>
          <p className="px-inset-panel text-callout text-fg-tertiary">
            <LoadingText>불러오는 중…</LoadingText>
          </p>
        </DelayedLoading>
      )}
      <AlertDialog
        open={trashTarget !== null}
        onOpenChange={(open) => !open && setTrashTarget(null)}
        title={trashTitle(trashTarget ?? [])}
        description={trashFacts ? trashDescription(trashFacts) : ""}
        confirmLabel="휴지통으로 이동"
        destructive
        onConfirm={() => trashTarget && void actions.trash(trashTarget)}
      />
    </div>
  );
};
