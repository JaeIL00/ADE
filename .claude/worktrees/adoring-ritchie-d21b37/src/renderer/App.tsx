import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import type { WorkspaceEvent } from "#shared/domain/fs-events.mts";
import type { WorkspaceCommands } from "#shared/ipc/workspace.contract.mts";
import { ToastProvider, useToast } from "./components/ui/Toast.tsx";
import { projectNameOf } from "./features/start/start-model.mts";
import { TooltipProvider } from "./components/ui/Tooltip.tsx";
import { TrustSheet } from "./features/start/TrustSheet.tsx";
import { useOpenProject } from "./features/start/use-open-project.mts";
import { WelcomeScreen } from "./features/start/WelcomeScreen.tsx";
import { useHostClient } from "./ipc/use-host-client.mts";
import { closeTargetOf } from "./app/close-target.mts";
import { requestTabClose } from "./stores/close-request.mts";
import { useEditorStore } from "./stores/editor.mts";
import { useTerminalStore } from "./stores/terminal.mts";
import { hasAdeBridge } from "./lib/runtime.mts";
import { useHostRecoveryStore } from "./features/statusbar/host-recovery.mts";
import { useWorkspaceReopen } from "./queries/workspace-resync.mts";
import { HostStoppedToasts, WorkspaceStopped } from "./app/HostRecovery.tsx";
import { useNow } from "./lib/use-now.mts";
import { initialRootOf, useRecentProjects, useWindowProject } from "./app/project-window.mts";
import { Workspace } from "./app/Workspace.tsx";

// 프로젝트별 쿼리 캐시 (Host 조회는 스트림 이벤트로만 무효화, 창 포커스 재조회 끔)
const createQueryClient = (): QueryClient =>
  new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: false } } });

// 프로젝트 범위: 열 때마다 새 쿼리 캐시 (루트를 key로 다시 마운트)
// 효과(effect)에서 clear()하면 이미 시작한 조회가 사라져 "불러오는 중"에서 멈추므로 캐시를 통째로 새로 만듦
const ProjectScope: React.FC<{ readonly children: React.ReactNode }> = ({ children }) => {
  const [queryClient] = useState(createQueryClient);
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
};

// 앱 루트: 시작 화면 → (신뢰 시트) → 작업 화면
export const App: React.FC = () => {
  const bridged = hasAdeBridge();
  const workspace = useHostClient<WorkspaceCommands, WorkspaceEvent>("workspace");
  const client = workspace.status === "connected" ? workspace.client : null;
  const { state, open, openWithDialog, accept, reject } = useOpenProject(client);
  const { recent, at, reload } = useRecentProjects(bridged);
  // 최근 프로젝트 "N분 전"의 기준: 흐르는 지금 (MM)
  const now = useNow();
  // 최근 목록에서 제거 (목업 01-02): 폴더는 그대로라 확인 없이, 4초 동안 되돌리기 (원래 시각 순서 자리로)
  const toast = useToast();
  const removeRecent = useCallback(
    (root: string) => {
      const entry = recent.find((project) => project.root === root);
      void window.ade.invoke("projects.removeRecent", { root }).then(reload);
      entry &&
        toast.add({
          title: "목록에서 제거했습니다",
          type: "success",
          description: projectNameOf(root),
          actionProps: {
            children: "되돌리기",
            onClick: () =>
              void window.ade.invoke("projects.restoreRecent", { root, openedAt: entry.openedAt }).then(reload),
          },
        });
    },
    [recent, reload, toast],
  );

  // ⌘O (메뉴 명령)
  useEffect(
    () =>
      bridged
        ? window.ade.onMainEvent((event) => {
            event.type === "menu.command" && event.command === "workspace.openFolder" && void openWithDialog();
          })
        : undefined,
    [bridged, openWithDialog],
  );

  // ⌘W 탭 닫기 · ⇧⌘W 창 닫기 (탭이 있는 macOS 앱 관례). 창을 닫을 때 확인은 Main이 맡음 (BB)
  useEffect(
    () =>
      bridged
        ? window.ade.onMainEvent((event) => {
            const command = event.type === "menu.command" ? event.command : null;
            const here = document.activeElement;
            const target = closeTargetOf(
              here?.closest("[data-component=EditorArea]") != null && useEditorStore.getState().active !== null,
              here?.closest("[data-component=TerminalPanel]") != null && useTerminalStore.getState().active !== null,
            );
            command === "file.closeTab" && target !== "window" && requestTabClose(target);
            ((command === "file.closeTab" && target === "window") || command === "window.close") && window.close();
          })
        : undefined,
    [bridged],
  );

  // 새 창에서 열기: Workspace Host가 연결되면 한 번만 엶 (여는 동안 시작 화면을 그리지 않음)
  const [pendingRoot, setPendingRoot] = useState(() => (bridged ? initialRootOf() : null));
  useEffect(() => {
    pendingRoot && client && void open(pendingRoot).then(() => setPendingRoot(null));
  }, [pendingRoot, client, open]);

  // 프로젝트를 열거나 바꾸면 최근 목록 순서가 바뀜 (스위처 표시용)
  const openedRoot = state.phase === "open" ? state.root : null;
  useEffect(() => void (openedRoot && reload()), [openedRoot, reload]);
  useWindowProject(openedRoot, bridged);
  // Workspace Host가 재시작되면 새 프로세스에 프로젝트를 다시 열고 작업 화면을 새 캐시로 다시 그림
  const [reopenError, setReopenError] = useState<string | null>(null);
  const onReopenFailed = useCallback(
    () => setReopenError("프로젝트를 다시 열지 못했습니다. 폴더가 옮겨지거나 지워졌는지 확인한 뒤 다시 여세요."),
    [],
  );
  const reopened = useWorkspaceReopen(client, openedRoot, onReopenFailed);
  const workspaceStopped = useHostRecoveryStore((store) => store.stopped.has("workspace"));

  const showStart =
    pendingRoot === null && (state.phase === "start" || state.phase === "opening" || state.phase === "trust");
  return (
    <TooltipProvider>
      <ToastProvider>
        <HostStoppedToasts />
        <div className="isolate flex h-screen flex-col">
          {pendingRoot !== null && <header className="h-bar-lg shrink-0 app-drag" />}
          {showStart && (
            <>
              <header className="h-bar-lg shrink-0 app-drag" />
              <WelcomeScreen
                recent={recent}
                now={Math.max(at, now)}
                busy={state.phase === "opening"}
                opening={state.phase === "opening" ? state.root : null}
                ready={client !== null}
                error={state.phase === "start" ? state.error : null}
                onOpenFolder={() => void openWithDialog()}
                onOpenRecent={(root) => void open(root)}
                onRemoveRecent={removeRecent}
                onOpenPath={(root) => void open(root)}
                shortcuts={state.phase === "start"}
              />
            </>
          )}
          {state.phase === "trust" && (
            <TrustSheet
              root={state.root}
              report={state.trust}
              previous={state.previous}
              onAccept={() => void accept()}
              onReject={reject}
            />
          )}
          {reopenError && (
            <p role="alert" className="m-inset-panel rounded-lg bg-danger-subtle p-inset-card text-callout text-fg">
              {reopenError}
            </p>
          )}
          {state.phase === "open" && workspaceStopped && (
            <>
              <header className="h-bar-lg shrink-0 app-drag" />
              <WorkspaceStopped />
            </>
          )}
          {state.phase === "open" && client && reopened && (
            <ProjectScope key={state.root}>
              <Workspace
                root={state.root}
                bridged={bridged}
                client={client}
                switcher={{
                  root: state.root,
                  recent,
                  now: at,
                  onOpen: (root) => void open(root),
                  onOpenFolder: () => void openWithDialog(),
                  onOpenInNewWindow: (root) => void window.ade.invoke("window.new", { root }),
                  onNewWindow: () => void window.ade.invoke("window.new", { root: null }),
                  onRemove: (root) => void window.ade.invoke("projects.removeRecent", { root }).then(reload),
                }}
              />
            </ProjectScope>
          )}
        </div>
      </ToastProvider>
    </TooltipProvider>
  );
};
