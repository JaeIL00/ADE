import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { IpcResult } from "#shared/ipc/rpc.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { parentDirOf, queryKeys } from "../../queries/workspace-events.mts";
import { movedPathOf, useEditorStore } from "../../stores/editor.mts";
import { useExplorerStore } from "../../stores/explorer.mts";
import { type WorkspaceScope, useScope } from "../../stores/scope.mts";
import { languageOf } from "../../theme/shiki-theme.mts";
import { loadMonaco, modelPathOf } from "../editor/monaco-loader.mts";
import { carryAppliedReload } from "../editor/model-reload.mts";
import { absolutePathOf, baseNameOf, joinPath } from "./file-ops.mts";
import { invokeMain, usePathActions } from "./use-path-actions.mts";

export type FileActions = {
  // 성공하면 null, 실패하면 오류 문구 (입력 행에 표시)
  readonly create: (parent: ProjectPath, name: string, type: "file" | "dir") => Promise<string | null>;
  readonly rename: (path: ProjectPath, name: string) => Promise<string | null>;
  // 여럿이면 한 폴더로 함께 (다중 선택 끌기, NB)
  readonly move: (froms: readonly ProjectPath[], dir: ProjectPath) => Promise<void>;
  // 밖(Finder)에서 끌어 온 절대 경로들을 폴더로 복사
  readonly importFiles: (sources: readonly string[], dir: ProjectPath) => Promise<void>;
  // 여럿이면 한 번에 (다중 선택, 목업 03-06b)
  readonly trash: (paths: readonly ProjectPath[]) => Promise<void>;
  readonly reveal: (path: ProjectPath) => Promise<void>;
  // 여럿이면 줄마다 하나
  readonly copyPaths: (paths: readonly ProjectPath[], relative: boolean) => Promise<void>;
};

type FileActionsDeps = {
  readonly client: WorkspaceClient;
  readonly root: string;
  readonly onOpenFile: (path: ProjectPath) => void;
  readonly showError: (message: string) => void;
  readonly notify: (title: string) => void;
};

// 결과 → 오류 문구 (성공이면 null)
const errorOf = <T,>(result: IpcResult<T>): string | null => (result.ok ? null : result.error.message);

type PathMove = { readonly from: ProjectPath; readonly to: ProjectPath };

// Monaco 모델 URI는 바꿀 수 없어 새 경로에 지금 본문(저장 안 한 변경 포함)으로 새 모델을 만듦 (다시 불러오기 차례도 이어 받음). 옛 모델은 renamed가 정리
const copyModels = (
  { monaco }: Awaited<ReturnType<typeof loadMonaco>>,
  moves: readonly PathMove[],
  workspaceId: string,
): void =>
  moves.forEach((move) => {
    const uri = monaco.Uri.parse(modelPathOf(move.to, workspaceId));
    const model = monaco.editor.getModel(monaco.Uri.parse(modelPathOf(move.from, workspaceId)));
    model &&
      !monaco.editor.getModel(uri) &&
      carryAppliedReload(model, monaco.editor.createModel(model.getValue(), languageOf(move.to), uri));
  });

/**
 * 열린 탭이 옮긴 경로를 따라가게 (VS Code처럼): 외부 삭제로 보고 닫거나 '삭제됨'으로 두지 않음
 */
const followInEditor = async (from: ProjectPath, to: ProjectPath, scope: WorkspaceScope): Promise<void> => {
  const editor = useEditorStore.of(scope);
  const moves = editor
    .getState()
    .tabs.filter((tab) => !tab.diff)
    .flatMap((tab): PathMove[] => {
      const path = movedPathOf(tab.path, from, to);
      return path ? [{ from: tab.path, to: path }] : [];
    });
  // 옮긴 파일이 열려 있지 않으면 Monaco를 불러오지 않음
  moves.length > 0 && copyModels(await loadMonaco(), moves, scope.id);
  editor.getState().dispatch({ type: "renamed", from, to });
};

/**
 * 탐색기 파일 동작 (FM-06): 생성·이동은 Workspace Host, 휴지통·Finder·클립보드는 Main
 * 감시 이벤트를 기다리지 않고 바로 목록을 다시 읽음 (폴링 모드에서도 즉시 반영)
 */
export const useFileActions = ({ client, root, onOpenFile, showError, notify }: FileActionsDeps): FileActions => {
  const queryClient = useQueryClient();
  const scope = useScope();
  const explorerApi = useExplorerStore.useApi();
  const moved = useExplorerStore((state) => state.moved);
  const select = useExplorerStore((state) => state.select);
  const setExpanded = useExplorerStore((state) => state.setExpanded);
  const paths = usePathActions({ root, showError, notify });

  return useMemo(() => {
    const refresh = (...dirs: readonly ProjectPath[]): void => {
      [...new Set(dirs)].forEach((dir) => void queryClient.invalidateQueries({ queryKey: queryKeys.fsList(dir) }));
      void queryClient.invalidateQueries({ queryKey: queryKeys.gitStatus });
    };

    // 이동 공통: 성공하면 펼침·선택·열린 탭을 새 경로로
    const moveTo = async (from: ProjectPath, to: ProjectPath): Promise<string | null> => {
      const error = errorOf(await client.request("fs.move", { from, to }));
      const done = (): void => {
        moved(from, to);
        // 고른 것을 함께 옮기면(다중 선택) 다시 매긴 선택을 그대로 — 하나로 돌리지 않음
        explorerApi.getState().selection.includes(to) || select(to);
        refresh(parentDirOf(from), parentDirOf(to));
      };
      // 선택을 먼저 옮김: 탭이 먼저 옮겨지면 활성 파일 드러내기가 아직 옛 경로인 다중 선택을 하나로 지움
      error === null && done();
      // 감시 이벤트(옛 경로 delete)는 묶음 지연 뒤에 오므로 그 전에 탭을 옮겨 둠 → 탭이 닫히지 않음
      error === null && (await followInEditor(from, to, scope));
      return error;
    };

    return {
      create: async (parent, name, type) => {
        const path = joinPath(parent, name);
        const error = errorOf(await client.request("fs.create", { path, type }));
        const done = (): void => {
          refresh(parentDirOf(path));
          setExpanded(parentDirOf(path), true);
          select(path);
          type === "file" && onOpenFile(path);
        };
        error === null && done();
        return error;
      },
      rename: (path, name) => {
        const to = joinPath(parentDirOf(path), name);
        return to === path ? Promise.resolve(null) : moveTo(path, to);
      },
      move: async (froms, dir) => {
        const errors = await Promise.all(froms.map((from) => moveTo(from, joinPath(dir, baseNameOf(from)))));
        const error = errors.find((item) => item !== null) ?? null;
        error === null && dir !== "" && setExpanded(dir, true);
        error
          ? showError(error)
          : notify(
              froms.length > 1
                ? `${froms.length}개 항목 이동함 → ${dir || "/"}`
                : `${baseNameOf(froms[0] ?? ("" as ProjectPath))} 이동함 → ${dir || "/"}`,
            );
      },
      importFiles: async (sources, dir) => {
        const pairs = sources.map((from) => ({ from, to: joinPath(dir, baseNameOf(from as ProjectPath)) }));
        const errors = await Promise.all(pairs.map((pair) => client.request("fs.import", pair).then(errorOf)));
        const error = errors.find((item) => item !== null) ?? null;
        const first = pairs[0]?.to ?? ("" as ProjectPath);
        // 일부만 실패해도 복사된 것은 보이게 목록을 다시 읽음
        refresh(dir);
        dir !== "" && setExpanded(dir, true);
        error === null && select(first);
        error
          ? showError(error)
          : notify(
              pairs.length > 1
                ? `${pairs.length}개 항목 가져옴 → ${dir || "/"}`
                : `${baseNameOf(first)} 가져옴 → ${dir || "/"}`,
            );
      },
      trash: async (targets) => {
        const error = await invokeMain(() => window.ade.invoke("fs.trash", { root, paths: [...targets] }));
        const done = (): void => {
          targets.forEach((path) => moved(path, null));
          refresh(...new Set(targets.map(parentDirOf)));
          notify(
            targets.length > 1
              ? `${targets.length}개 항목을 휴지통으로 옮김`
              : `${baseNameOf(targets[0] ?? ("" as ProjectPath))} 항목을 휴지통으로 옮김`,
          );
        };
        error ? showError(error) : done();
      },
      reveal: paths.reveal,
      copyPaths: (targets, relative) =>
        targets.length > 1
          ? paths.copyText(
              targets.map((path) => (relative ? path : absolutePathOf(root, path))).join("\n"),
              `${relative ? "상대 경로" : "경로"} ${targets.length}개 복사함`,
            )
          : paths.copyPath(targets[0] ?? ("" as ProjectPath), relative),
    };
  }, [client, root, onOpenFile, showError, notify, queryClient, moved, select, setExpanded, paths, scope, explorerApi]);
};
