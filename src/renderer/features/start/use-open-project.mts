import { useCallback, useState } from "react";
import { type TrustReport, trustKeysOf } from "#shared/domain/trust.mts";
import type { WorkspaceCommands } from "#shared/ipc/workspace.contract.mts";
import type { HostClient } from "../../ipc/host-client.mts";
import { initialEditor, useEditorStore } from "../../stores/editor.mts";
import { useExplorerStore } from "../../stores/explorer.mts";
import { useTerminalStore } from "../../stores/terminal.mts";
import { useSearchStore } from "../../stores/search.mts";
import { trustDecision } from "./start-model.mts";

import { DEFAULT_SCOPE, useScope } from "../../stores/scope.mts";

export type OpenState =
  | { readonly phase: "start"; readonly error: string | null }
  | { readonly phase: "opening"; readonly root: string }
  | {
      readonly phase: "trust";
      readonly root: string;
      readonly trust: TrustReport;
      // 전에 신뢰했는데 설정이 바뀌어 다시 묻는 경우: 그때 기억한 항목 키 (첫 확인이면 null)
      readonly previous: readonly string[] | null;
    }
  | { readonly phase: "open"; readonly root: string };

type Workspace = HostClient<WorkspaceCommands, unknown>;

// 신뢰 기록 후 최근 목록 갱신 (Main이 Agent Host에 신뢰 루트를 다시 보냄) — 항목 키도 기억 (다음 재확인에서 비교)
const recordTrust = async (root: string, report: TrustReport): Promise<void> => {
  await window.ade.invoke("project.update", {
    root,
    patch: { trusted: true, trustHash: report.hash, trustKeys: [...trustKeysOf(report)] },
  });
};

/**
 * 프로젝트 열기 흐름 (WS-01~03): 열기 → 신뢰 판단 → 시트 또는 바로 열기
 * @param workspace - Workspace Host 클라이언트 (연결 전이면 null)
 */
export const useOpenProject = (workspace: Workspace | null) => {
  const [state, setState] = useState<OpenState>({ phase: "start", error: null });
  // 워크트리 작업 공간 폴더는 최근 프로젝트에 남기지 않음: 시작 화면에는 저장소만 (설계 3.1)
  const recordRecent = useScope() === DEFAULT_SCOPE;
  const explorerApi = useExplorerStore.useApi();
  const terminalApi = useTerminalStore.useApi();
  const searchApi = useSearchStore.useApi();
  const editorApi = useEditorStore.useApi();

  // 이 창에서 열기
  const openHere = useCallback(
    async (path: string): Promise<void> => {
      setState({ phase: "opening", root: path });
      // 새 프로젝트: 이전 탐색기 펼침·선택 초기화 (렌더 전에)
      explorerApi.getState().reset();
      terminalApi.getState().reset();
      searchApi.getState().reset();
      // 이전 프로젝트의 탭은 닫고 모델을 정리 대상으로
      editorApi.setState({
        ...initialEditor,
        disposeQueue: editorApi.getState().tabs.map((tab) => tab.path),
      });
      const opened = workspace ? await workspace.request("workspace.open", { root: path }) : null;
      const config = await window.ade.invoke("settings.get", {});
      const decision =
        opened?.ok && config.ok ? trustDecision(opened.value.trust, config.value.projects[opened.value.root]) : null;
      const root = opened?.ok ? opened.value.root : path;
      decision === "autoTrust" && opened?.ok && (await recordTrust(root, opened.value.trust));
      const saved = config.ok ? config.value.projects[root] : undefined;
      decision !== null &&
        decision !== "confirm" &&
        recordRecent &&
        (await window.ade.invoke("projects.touch", { root }));
      setState(
        !opened?.ok
          ? {
              phase: "start",
              error: opened?.error.message ?? "파일·Git 프로세스에 연결되지 않았습니다. 잠시 후 다시 시도하세요.",
            }
          : decision === "confirm"
            ? {
                phase: "trust",
                root,
                trust: opened.value.trust,
                previous: saved?.trusted === true && saved.trustKeys ? saved.trustKeys : null,
              }
            : { phase: "open", root },
      );
    },
    [workspace, explorerApi, terminalApi, searchApi, editorApi, recordRecent],
  );

  // 다른 창에 이미 열린 프로젝트면 그 창으로 이동하고 이 창은 그대로 (VS Code와 같음)
  const open = useCallback(
    async (path: string): Promise<void> => {
      const elsewhere = await window.ade.invoke("window.focusProject", { root: path });
      return elsewhere.ok && elsewhere.value.focused ? undefined : openHere(path);
    },
    [openHere],
  );

  const openWithDialog = useCallback(async (): Promise<void> => {
    const picked = await window.ade.invoke("dialog.openFolder", {});
    picked.ok && picked.value && (await open(picked.value.path));
  }, [open]);

  // 신뢰하고 열기
  const accept = useCallback(async (): Promise<void> => {
    const current = state;
    current.phase === "trust" && (await recordTrust(current.root, current.trust));
    current.phase === "trust" && recordRecent && (await window.ade.invoke("projects.touch", { root: current.root }));
    current.phase === "trust" && setState({ phase: "open", root: current.root });
  }, [state, recordRecent]);

  // 열지 않기: 시작 화면으로
  const reject = useCallback(() => setState({ phase: "start", error: null }), []);

  return { state, open, openWithDialog, accept, reject };
};
