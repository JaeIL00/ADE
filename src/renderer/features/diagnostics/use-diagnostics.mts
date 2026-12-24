import { useCallback, useEffect, useRef } from "react";
import { failureMessage } from "../../lib/error-text.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { useTsPrefs } from "../../stores/ts-prefs.mts";
import { type DiagnosticsState, countDiagnostics, useDiagnosticsStore } from "../../stores/diagnostics.mts";
import { type EditorState, useEditorStore } from "../../stores/editor.mts";
import { useChatStore } from "../../stores/chat.mts";
import { type WorkspaceScope, useScope } from "../../stores/scope.mts";
import { autoRestartCauseOf, updateAutoRestart, useTsAutoRestartStore } from "./ts-auto-restart.mts";
import { type RestartNotice, isTsLike, restartNotice } from "./ts-model.mts";

// 편집 → ts.changeFile 대기 (연속 입력 묶기)
const CHANGE_DELAY_MS = 300;

// 재시작 뒤 새 진단을 기다리는 최대 시간 (넘으면 수 없이 알림)
const SETTLE_TIMEOUT_MS = 8_000;

// 서버가 준비되고 흐린(옛) 진단이 모두 새 배치로 바뀐 상태
const settled = (state: DiagnosticsState): boolean => state.status.state === "ready" && state.stale.size === 0;

// 재시작 뒤 오류 수: 새 진단이 다 오면 그 수, 제때 오지 않으면 null
const settledErrors = (scope: WorkspaceScope): Promise<number | null> =>
  new Promise((resolve) => {
    const finish = (value: number | null): void => {
      clearTimeout(timer);
      unsubscribe();
      resolve(value);
    };
    const store = useDiagnosticsStore.of(scope);
    const unsubscribe = store.subscribe((state) => settled(state) && finish(countDiagnostics(state.files).errors));
    const timer = setTimeout(() => finish(null), SETTLE_TIMEOUT_MS);
    const now = store.getState();
    settled(now) && finish(countDiagnostics(now.files).errors);
  });

// TS 서버에 알릴 열린 파일 탭 (diff·바이너리 제외)
const tsTabsOf = (state: EditorState): ReadonlyMap<ProjectPath, string> =>
  new Map(
    state.tabs
      .filter((tab) => !tab.diff && tab.kind === "text" && isTsLike(tab.path))
      .map((tab) => [tab.path, tab.savedText] as const),
  );

/**
 * 진단 연결 (TS-01~04): Host 이벤트 → 진단 스토어, 에디터 탭 열기·닫기·편집 → ts.* 명령
 * @param onError - 원인 + 다음 행동 문구 (토스트)
 * @param onRestarted - 재시작 결과 (전후 오류 수, 목업 15-05·06)
 */
export const useDiagnosticsController = (
  client: WorkspaceClient,
  onError: (message: string) => void,
  onRestarted?: (notice: RestartNotice) => void,
) => {
  const dispatch = useDiagnosticsStore((state) => state.dispatch);
  const scope = useScope();
  const chatApi = useChatStore.useApi();
  const diagnosticsApi = useDiagnosticsStore.useApi();
  const autoRestartApi = useTsAutoRestartStore.useApi();
  const editorApi = useEditorStore.useApi();
  const opened = useRef(new Set<ProjectPath>());
  const timers = useRef(new Map<ProjectPath, ReturnType<typeof setTimeout>>());

  // 상태·배치 이벤트, 연결 시 현재 상태 조회 (프로젝트를 나가면 비움)
  useEffect(() => {
    const off = client.onEvent((event) => {
      event.type === "ts.status" && dispatch({ type: "status", status: event.status });
      event.type === "ts.diagnostics" && dispatch({ type: "batch", batch: event.batch, at: Date.now() });
    });
    void client
      .request("ts.status", {})
      .then((result) => result.ok && dispatch({ type: "status", status: result.value }));
    return () => {
      off();
      dispatch({ type: "reset" });
    };
  }, [client, dispatch]);

  // 자동 재시작을 일으킨 Claude 도구 카드에 한 줄 (목업 15-08): 설정 파일이 바뀌어 저절로 다시 시작하면 원인과 결과를 대화에
  useEffect(() => {
    // 도구 결과 도착 시각 (카드 상태에는 시각이 없음)
    const resultAt: Record<string, number> = {};
    const offChat = chatApi.subscribe((state) =>
      Object.values(state.turns.at(-1)?.tools ?? {}).forEach(
        (tool) => tool.result && resultAt[tool.toolUseId] === undefined && (resultAt[tool.toolUseId] = Date.now()),
      ),
    );
    const offStatus = diagnosticsApi.subscribe((state, previous) => {
      const status = state.status;
      const began =
        status.state === "restarting" && status.reason === "config" && previous.status.state !== "restarting";
      const startedAt = Date.now();
      const cause = began ? autoRestartCauseOf(chatApi.getState().turns, resultAt, startedAt) : null;
      const file = status.state === "restarting" ? status.file : undefined;
      cause &&
        autoRestartApi.setState((current) => ({
          entries: {
            ...current.entries,
            [cause]: { file, before: countDiagnostics(state.files).errors, startedAt, done: null },
          },
        }));
      cause &&
        void settledErrors(scope).then((after) =>
          updateAutoRestart(
            cause,
            startedAt,
            (entry) => ({
              ...entry,
              done: { ms: after === null ? null : Date.now() - startedAt, after },
            }),
            scope,
          ),
        );
    });
    return () => {
      offChat();
      offStatus();
      autoRestartApi.setState({ entries: {} });
    };
  }, [client, scope, chatApi, diagnosticsApi, autoRestartApi]);

  // 설정 › TypeScript 자동 재시작 (TS-05): 연결될 때·바뀔 때 Host에 알림
  const autoRestart = useTsPrefs((state) => state.autoRestart);
  useEffect(() => {
    void client.request("ts.setOptions", { autoRestart });
  }, [client, autoRestart]);

  // 탭 목록 변화 → openFile·closeFile
  useEffect(() => {
    const known = opened.current;
    const sync = (state: EditorState): void => {
      const current = tsTabsOf(state);
      [...current]
        .filter(([path]) => !known.has(path))
        .forEach(([path, text]) => {
          known.add(path);
          void client.request("ts.openFile", { path, text });
        });
      [...known]
        .filter((path) => !current.has(path))
        .forEach((path) => {
          known.delete(path);
          clearTimeout(timers.current.get(path));
          void client.request("ts.closeFile", { path });
        });
    };
    sync(editorApi.getState());
    // 탭 목록이 바뀔 때만 (커서 이동 등 다른 변화에는 열린 파일을 다시 계산하지 않음)
    const unsubscribe = editorApi.subscribe((state, previous) => {
      state.tabs !== previous.tabs && sync(state);
    });
    return () => {
      unsubscribe();
      known.clear();
    };
  }, [client, editorApi]);

  // 에디터 본문 변경 (저장 전 내용도 진단)
  const changeText = useCallback(
    (path: ProjectPath, text: string): void => {
      const pending = timers.current;
      clearTimeout(pending.get(path));
      opened.current.has(path) &&
        pending.set(
          path,
          setTimeout(() => {
            pending.delete(path);
            void client.request("ts.changeFile", { path, text });
          }, CHANGE_DELAY_MS),
        );
    },
    [client],
  );

  // TS-04 재시작 (완료까지 기다림)
  const restart = useCallback(async (): Promise<void> => {
    const before = countDiagnostics(diagnosticsApi.getState().files).errors;
    const result = await client.request("ts.restart", {}, { timeoutMs: null });
    !result.ok && onError(failureMessage("TS 서버를 재시작하지 못했습니다.", result.error));
    const after = result.ok ? await settledErrors(scope) : null;
    result.ok && onRestarted?.(restartNotice(before, after));
  }, [client, onError, onRestarted, diagnosticsApi, scope]);

  return { changeText, restart };
};
