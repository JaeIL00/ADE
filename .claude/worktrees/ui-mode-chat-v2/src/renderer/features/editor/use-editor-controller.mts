import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { onScopeEvent } from "../../ipc/main-events.mts";
import { failureMessage } from "../../lib/error-text.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { FsChange } from "#shared/domain/fs-events.mts";
import type { TreeEntry } from "#shared/domain/fs.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { parentDirOf, queryKeys } from "../../queries/workspace-events.mts";
import { useExplorerStore } from "../../stores/explorer.mts";
import { openablePathOf } from "#shared/domain/html-preview.mts";
import { isExternalPath } from "#shared/domain/fs.mts";
import { defaultSavePathOf, saveDirOf } from "./untitled.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { fileTab, useEditorStore } from "../../stores/editor.mts";
import { useLayoutStore } from "../../stores/layout.mts";
import { enteredScope, useScope } from "../../stores/scope.mts";
import { loadMonaco, modelPathOf } from "./monaco-loader.mts";

// 열린 탭 모델의 현재 본문
const modelText = async (path: ProjectPath, workspaceId: string): Promise<string | null> => {
  const { monaco } = await loadMonaco();
  return monaco.editor.getModel(monaco.Uri.parse(modelPathOf(path, workspaceId)))?.getValue() ?? null;
};

/**
 * 에디터 동작: 열기(ED-01) · 저장(ED-02) · 외부 변경 반영(ED-03) · 닫은 탭 모델 정리(R6)
 * @param onError - 원인 + 다음 행동 문구 (토스트)
 * @param root - 프로젝트 루트 절대 경로 (새 파일 탭 저장 위치)
 */
export const useEditorController = (client: WorkspaceClient, onError: (message: string) => void, root: string) => {
  const dispatch = useEditorStore((state) => state.dispatch);
  const editorApi = useEditorStore.useApi();
  const explorerApi = useExplorerStore.useApi();
  const queryClient = useQueryClient();
  const layoutApi = useLayoutStore.useApi();
  const scope = useScope();

  // quiet: 사용자가 요청하지 않은 자동 열기(Claude 변경 검토)는 실패해도 오류 토스트를 띄우지 않음
  // preview: 탐색기 한 번 클릭 (미리보기 탭, 목업 04). 고정 열기로 이미 연 미리보기 탭을 다시 열면 고정
  const openFile = useCallback(
    async (path: ProjectPath, quiet = false, preview = false): Promise<void> => {
      const opened = editorApi.getState().tabs.some((tab) => tab.key === path);
      const content = opened ? null : await client.request("fs.readFile", { path });
      content && !content.ok && !quiet && onError(failureMessage(`${path} 파일을 열 수 없습니다.`, content.error));
      (opened || content?.ok) && layoutApi.getState().dispatch({ type: "fileOpened" });
      opened && !preview && dispatch({ type: "pin", key: path });
      opened
        ? dispatch({ type: "activate", key: path })
        : content?.ok && dispatch({ type: "opened", path, content: content.value, preview });
    },
    [client, dispatch, onError, editorApi, layoutApi],
  );

  /**
   * diff 탭 열기 (GT-03): staged면 HEAD ↔ 인덱스, 아니면 인덱스 ↔ 작업 트리
   * @param focus - false면 내용만 갱신 (파일 변경 반영)
   * @param replace - 이 탭 자리에 엶 (diff 탭의 stage·stage 취소)
   */
  const openDiff = useCallback(
    async (path: ProjectPath, staged: boolean, focus = true, quiet = false, replace?: string): Promise<void> => {
      const [original, modified] = await Promise.all([
        client.request("git.show", { path, source: staged ? "HEAD" : "INDEX" }),
        staged ? client.request("git.show", { path, source: "INDEX" }) : client.request("fs.readFile", { path }),
      ]);
      const modifiedText = !modified.ok
        ? null
        : "kind" in modified.value
          ? modified.value.kind === "text"
            ? modified.value.text
            : null
          : modified.value.text;
      // stage에 없는 새 파일: 비교할 원본이 없어 diff는 빈 줄 하나가 삭제된 것처럼 보이고 반쪽이 빔 → 파일 자체를 엶 (VS Code의 Untracked와 같음)
      const untracked = !staged && original.ok && original.value.text === null && modifiedText !== null;
      // 볼 변경이 없음(양쪽 다 없는 파일·같은 내용): 자동 검토는 열지 않음 — 빈 diff가 검토 패널을 차지했음 (저장소가 아닐 때와 같은 규칙)
      // 사용자가 연 경우는 탭에서 그렇게 알림 (diffStateOf "missing"·"unchanged")
      const nothingToReviewAuto = quiet && original.ok && original.value.text === modifiedText;
      untracked && focus && void openFile(path, quiet);
      !original.ok && !quiet && onError(failureMessage(`${path}의 diff를 열 수 없습니다.`, original.error));
      original.ok &&
        focus &&
        !untracked &&
        !nothingToReviewAuto &&
        layoutApi.getState().dispatch({ type: "fileOpened" });
      original.ok &&
        !(untracked && focus) &&
        !nothingToReviewAuto &&
        dispatch({
          type: "diffOpened",
          path,
          diff: { staged, original: original.value.text, modified: modifiedText },
          focus,
          ...(replace === undefined ? {} : { replace }),
        });
    },
    [client, dispatch, onError, openFile, layoutApi],
  );

  /**
   * 새 파일 탭 처음 저장: 탐색기에서 보고 있는 폴더로 OS 저장 대화상자를 열고, 고른 곳에 씀
   * 덮어쓰기는 대화상자가 확인했으므로 이미 있는 파일이면 그 mtime으로 다시 씀
   * @returns 저장했으면 true (취소·실패는 false)
   */
  const saveAs = useCallback(
    async (key: string): Promise<boolean> => {
      const tab = editorApi.getState().tabs.find((item) => item.key === key && item.untitled);
      const text = tab ? await modelText(tab.path, scope.id) : null;
      const selected = explorerApi.getState().selected;
      const siblings = selected
        ? queryClient.getQueryData<readonly TreeEntry[]>(queryKeys.fsList(parentDirOf(selected)))
        : undefined;
      const defaultPath = tab ? defaultSavePathOf(root, saveDirOf(selected, siblings), tab.path) : "";
      const picked =
        tab && text !== null && hasAdeBridge() ? await window.ade.invoke("dialog.saveFile", { defaultPath }) : null;
      const absolute = picked?.ok ? (picked.value?.path ?? null) : null;
      // 프로젝트 밖이면 절대 경로 탭으로 저장
      const path = absolute ? openablePathOf(absolute, root) : null;
      const write = (expectedMtimeMs: number | null) =>
        path && text !== null
          ? client.request("fs.writeFile", { path, text, expectedMtimeMs }, { timeoutMs: null })
          : Promise.resolve(null);
      const first = await write(null);
      // 이미 있는 파일: 대화상자에서 덮어쓰기를 골랐음
      const existing =
        path && first && !first.ok && first.error.code === "FILE_CHANGED_EXTERNALLY"
          ? await client.request("fs.readFile", { path })
          : null;
      const result = existing?.ok && existing.value.kind === "text" ? await write(existing.value.mtimeMs) : first;
      tab &&
        path &&
        text !== null &&
        result?.ok &&
        dispatch({ type: "savedAs", key, path, mtimeMs: result.value.mtimeMs, text, at: Date.now() });
      tab &&
        path &&
        result &&
        !result.ok &&
        dispatch({
          type: "saveFailed",
          path: tab.path,
          message: failureMessage(`${path.split("/").at(-1) ?? path} 파일을 저장하지 못했습니다.`, result.error),
        });
      // 이 프로젝트에서 연 탐색기가 새 파일을 가리키게
      result?.ok && path && !isExternalPath(path) && explorerApi.getState().reveal(path);
      return result?.ok === true;
    },
    [root, scope.id, client, dispatch, editorApi, explorerApi, queryClient],
  );

  const saveFile = useCallback(
    async (path: ProjectPath): Promise<boolean> => {
      const tab = fileTab(editorApi.getState(), path);
      const text = tab?.kind === "text" ? await modelText(path, scope.id) : null;
      // 쓰는 동안 탭에 저장 중 표시 (느린 디스크·네트워크 드라이브에서 ⌘S가 먹었는지 보이게, 목업 04-15 ②)
      tab && text !== null && dispatch({ type: "saveStarted", path });
      const result =
        tab && text !== null
          ? await client.request("fs.writeFile", { path, text, expectedMtimeMs: tab.mtimeMs }, { timeoutMs: null })
          : null;
      result && dispatch({ type: "saveEnded", path });
      // 읽은 뒤 다른 곳에서 바뀌었으면 충돌로 전환 (덮어쓰지 않음)
      const changed = result && !result.ok && result.error.code === "FILE_CHANGED_EXTERNALLY";
      const latest = changed ? await client.request("fs.readFile", { path }) : null;
      const current = result?.ok ? await modelText(path, scope.id) : null;
      result?.ok &&
        text !== null &&
        dispatch({
          type: "saved",
          path,
          mtimeMs: result.value.mtimeMs,
          text,
          ...(current !== null ? { current } : {}),
          at: Date.now(),
        });
      latest?.ok && dispatch({ type: "externalChange", path, content: latest.value });
      latest && !latest.ok && dispatch({ type: "externalDelete", path });
      // 저장 실패는 그 파일 위 배너로 (토스트는 어느 파일인지·다시 시도 길이 멀었음, 목업 04)
      result &&
        !result.ok &&
        !changed &&
        dispatch({
          type: "saveFailed",
          path,
          message: failureMessage(`${path.split("/").at(-1) ?? path} 파일을 저장하지 못했습니다.`, result.error),
        });
      return result?.ok === true;
    },
    [scope.id, client, dispatch, editorApi],
  );

  // ⌘S·탭 닫기 저장: 새 파일 탭이면 위치를 고르는 저장
  const save = useCallback(
    async (path: ProjectPath): Promise<boolean> => {
      const untitled = editorApi.getState().tabs.find((item) => item.key === path && item.untitled);
      return untitled ? saveAs(untitled.key) : saveFile(path);
    },
    [editorApi, saveAs, saveFile],
  );

  // 이벤트 구독은 한 번: 최신 openDiff는 ref로
  const openDiffRef = useRef(openDiff);
  useEffect(() => {
    openDiffRef.current = openDiff;
  }, [openDiff]);

  // 파일 변경 이벤트 → 열린 탭 갱신 (자기 저장은 mtime이 같아 무시)
  // 이벤트 유실(fs.rescan)이면 열린 탭 전부를 다시 읽어 mtime으로 판단
  useEffect(
    () =>
      client.onEvent((event) => {
        const tabs = editorApi.getState().tabs;
        const changes: readonly FsChange[] =
          event.type === "fs.changed"
            ? event.changes
            : event.type === "fs.rescan"
              ? tabs.filter((tab) => !tab.diff && !tab.untitled).map((tab) => ({ type: "update", path: tab.path }))
              : [];
        // 새 파일 탭은 디스크에 없어 같은 이름 파일의 변경과 무관
        changes
          .filter((change) => tabs.some((tab) => tab.path === change.path && !tab.untitled))
          .forEach((change) => {
            change.type === "delete"
              ? dispatch({ type: "externalDelete", path: change.path })
              : void client.request("fs.readFile", { path: change.path }).then((content) => {
                  const tab = fileTab(editorApi.getState(), change.path);
                  const same = content.ok && content.value.kind === "text" && content.value.mtimeMs === tab?.mtimeMs;
                  content.ok &&
                    !same &&
                    dispatch({ type: "externalChange", path: change.path, content: content.value });
                });
          });
        // 열린 diff 탭은 작업 트리·인덱스 변경 시 내용 갱신
        const changed = new Set(changes.map((change) => change.path));
        const all = event.type === "git.changed" || event.type === "fs.rescan";
        tabs
          // 충돌 비교는 연 순간의 사본이라 갱신하지 않음
          // 충돌 비교·커밋 diff는 그 순간에 고정된 내용이라 다시 읽지 않음
          .filter((tab) => tab.diff && !tab.diff.conflict && !tab.diff.commit && (all || changed.has(tab.path)))
          .forEach((tab) => void openDiffRef.current(tab.path, tab.diff?.staged ?? false, false));
      }),
    [client, dispatch, editorApi],
  );

  // E2E 메모리 측정용: 살아 있는 Monaco 모델 수 (e2e 빌드에서만 노출, M5-06)
  useEffect(() => {
    import.meta.env.MODE === "e2e" &&
      void loadMonaco().then(({ monaco }) => {
        Object.assign(window, { __adeModelCount: () => monaco.editor.getModels().length });
      });
  }, []);

  // 닫은 탭의 모델 정리
  const disposeQueue = useEditorStore((state) => state.disposeQueue);
  useEffect(() => {
    disposeQueue.length > 0 &&
      void loadMonaco().then(({ monaco }) => {
        disposeQueue.forEach((path) =>
          monaco.editor.getModel(monaco.Uri.parse(modelPathOf(path, scope.id)))?.dispose(),
        );
        dispatch({ type: "disposed", paths: disposeQueue });
      });
  }, [scope.id, disposeQueue, dispatch]);

  // ⌘S (앱 메뉴 명령) → 활성 탭 저장 (숨겨진 작업 공간은 제 탭을 저장하지 않게 들어간 범위만)
  useEffect(
    () =>
      onScopeEvent(scope, (event) => {
        const { active, tabs } = editorApi.getState();
        const tab = tabs.find((item) => item.key === active && !item.diff);
        event.type === "menu.command" &&
          event.command === "file.save" &&
          enteredScope() === scope &&
          tab &&
          void save(tab.path);
      }),
    [save, editorApi, scope],
  );

  /**
   * 외부 변경 충돌 비교 (VS Code Compare): 왼쪽 디스크의 바뀐 내용, 오른쪽 저장하지 않은 내 변경
   */
  const compareConflict = useCallback(
    async (path: ProjectPath): Promise<void> => {
      const tab = editorApi.getState().tabs.find((item) => item.key === path);
      const disk = tab?.conflict && "text" in tab.conflict ? tab.conflict.text : null;
      const mine = disk === null ? null : await modelText(path, scope.id);
      disk !== null &&
        dispatch({ type: "diffOpened", path, diff: { staged: false, original: disk, modified: mine, conflict: true } });
    },
    [scope.id, dispatch, editorApi],
  );

  /**
   * 커밋 diff 열기 (최근 커밋의 변경 파일, 목업 08): 부모 ↔ 커밋, 읽기 전용. 첫 커밋·새 파일은 이전이 비어 있음
   */
  const openCommitDiff = useCallback(
    async (path: ProjectPath, hash: string, shortHash: string): Promise<void> => {
      const [original, modified] = await Promise.all([
        client.request("git.show", { path, source: `${hash}^` }),
        client.request("git.show", { path, source: hash }),
      ]);
      const failed = !original.ok ? original : !modified.ok ? modified : null;
      failed && !failed.ok && onError(failureMessage(`${path}의 커밋 diff를 열 수 없습니다.`, failed.error));
      original.ok && modified.ok && layoutApi.getState().dispatch({ type: "fileOpened" });
      original.ok &&
        modified.ok &&
        dispatch({
          type: "diffOpened",
          path,
          diff: {
            staged: true,
            original: original.value.text,
            modified: modified.value.text,
            commit: { hash, shortHash },
          },
        });
    },
    [client, dispatch, onError, layoutApi],
  );

  // 브랜치 비교 (설계 6.4.1): 공통 조상 ↔ HEAD, 커밋된 내용끼리
  const openRangeDiff = useCallback(
    async (path: ProjectPath, from: string, to: string, label: string): Promise<void> => {
      const [original, modified] = await Promise.all([
        client.request("git.show", { path, source: from }),
        client.request("git.show", { path, source: to }),
      ]);
      const failed = !original.ok ? original : !modified.ok ? modified : null;
      failed && !failed.ok && onError(failureMessage(`${path}의 브랜치 비교 diff를 열 수 없습니다.`, failed.error));
      original.ok && modified.ok && layoutApi.getState().dispatch({ type: "fileOpened" });
      original.ok &&
        modified.ok &&
        dispatch({
          type: "diffOpened",
          path,
          diff: {
            staged: true,
            original: original.value.text,
            modified: modified.value.text,
            commit: { hash: to, shortHash: label },
          },
        });
    },
    [client, dispatch, onError, layoutApi],
  );

  // 기준 대비 (작업 틀 고위험 파일): 공통 조상 ↔ 지금 디스크 내용, 연 순간에 고정
  const openBaseDiff = useCallback(
    async (path: ProjectPath, mergeBase: string): Promise<void> => {
      const [original, modified] = await Promise.all([
        client.request("git.show", { path, source: mergeBase }),
        client.request("fs.readFile", { path }),
      ]);
      const failed = !original.ok ? original : !modified.ok ? modified : null;
      failed && !failed.ok && onError(failureMessage(`${path}의 기준 대비 diff를 열 수 없습니다.`, failed.error));
      original.ok && modified.ok && layoutApi.getState().dispatch({ type: "fileOpened" });
      original.ok &&
        modified.ok &&
        dispatch({
          type: "diffOpened",
          path,
          diff: {
            staged: true,
            original: original.value.text,
            // 지운 파일·바이너리는 오른쪽 비움
            modified: modified.value.kind === "text" ? modified.value.text : null,
            commit: { hash: mergeBase, shortHash: "기준 대비", label: "기준 브랜치 ↔ 지금 작업 트리" },
          },
        });
    },
    [client, dispatch, onError, layoutApi],
  );

  return { openFile, openDiff, openCommitDiff, openRangeDiff, openBaseDiff, save, compareConflict };
};
