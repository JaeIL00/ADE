import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { WorkspaceEvent } from "#shared/domain/fs-events.mts";
import type { WorkspaceInfo } from "#shared/domain/workspace.mts";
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
import {
  DEFAULT_SCOPE,
  type WorkspaceScope,
  ScopeContext,
  ScopeVisibleContext,
  dropScope,
  scopeFor,
  setActiveScope,
  useScope,
} from "./stores/scope.mts";
import { registerQueryClient } from "./app/query-clients.mts";
import { disposeWorkspaceModels } from "./features/editor/monaco-loader.mts";
import { hasAdeBridge } from "./lib/runtime.mts";
import { useHostRecoveryStore } from "./features/statusbar/host-recovery.mts";
import { useWorkspaceReopen } from "./queries/workspace-resync.mts";
import { HostStoppedToasts, WorkspaceStopped } from "./app/HostRecovery.tsx";
import { useNow } from "./lib/use-now.mts";
import { initialRootOf, useRecentProjects, useWindowProject, useWorkspaceProject } from "./app/project-window.mts";
import { useWorkspacesStore, useWorkspacesSync } from "./features/workspaces/use-workspaces.mts";
import { useCtrlTab } from "./features/workspaces/WorkspaceCapsule.tsx";
import { PreparingScreen } from "./features/workspaces/PreparingScreen.tsx";
import { WorkspaceRail } from "./features/workspaces/WorkspaceRail.tsx";
import type { ProjectSwitcherProps } from "./features/titlebar/ProjectSwitcher.tsx";
import { Workspace } from "./app/Workspace.tsx";

// 프로젝트별 쿼리 캐시 (Host 조회는 스트림 이벤트로만 무효화, 창 포커스 재조회 끔)
const createQueryClient = (): QueryClient =>
  new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: false } } });

// 프로젝트 범위: 열 때마다 새 쿼리 캐시 (루트를 key로 다시 마운트)
// 효과(effect)에서 clear()하면 이미 시작한 조회가 사라져 "불러오는 중"에서 멈추므로 캐시를 통째로 새로 만듦
// 그 작업 공간의 지금 캐시로 걸어 둠 (그리드 칸이 같은 캐시를 읽음)
const ProjectScope: React.FC<{ readonly children: React.ReactNode }> = ({ children }) => {
  const [queryClient] = useState(createQueryClient);
  const scope = useScope();
  useEffect(() => registerQueryClient(scope.id, queryClient), [scope, queryClient]);
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
};

/**
 * 작업 공간 하나의 화면 틀 (설계 13.1 B안): 화면은 하나, 작업 공간마다 스토어·Host·쿼리를 따로 두고 들어간 것만 보임
 * 숨겨도 마운트한 채라 탭·스크롤·초안·터미널이 그대로 (들어가기 = 보이는 틀만 바꿈, 겹쳐 그리지 않음)
 */
const ScopeFrame: React.FC<{
  readonly scope: WorkspaceScope;
  readonly visible: boolean;
  readonly children: React.ReactNode;
}> = ({ scope, visible, children }) => (
  <ScopeContext.Provider value={scope}>
    <ScopeVisibleContext.Provider value={visible}>
      <div
        data-workspace-scope={scope.id}
        data-entered={visible ? "" : undefined}
        className={visible ? "flex min-h-0 flex-1 flex-col" : "hidden"}
        inert={!visible}
      >
        <HostStoppedToasts />
        {children}
      </div>
    </ScopeVisibleContext.Provider>
  </ScopeContext.Provider>
);

/**
 * 워크트리 작업 공간: 자기 Workspace Host로 그 폴더를 엶 (만드는 중이면 진행 화면부터, 설계 6.1)
 */
const WorktreeProject: React.FC<{
  readonly item: WorkspaceInfo;
  readonly bridged: boolean;
  readonly switcher: ProjectSwitcherProps;
}> = ({ item, bridged, switcher }) => {
  const workspace = useHostClient<WorkspaceCommands, WorkspaceEvent>("workspace");
  const client = workspace.status === "connected" ? workspace.client : null;
  const { state, open, accept, reject } = useOpenProject(client);
  // 분기한 대화 (준비가 끝나면 이어서 엶)
  const [prepared, setPrepared] = useState<{ readonly root: string; readonly resume: string | null } | null>(null);
  const target = prepared?.root ?? (item.path === "" ? null : item.path);
  const requested = useRef<string | null>(null);
  useEffect(() => {
    const due = client !== null && target !== null && requested.current !== target;
    due && (requested.current = target);
    due && target && void open(target);
  }, [client, target, open]);
  const onPrepared = useCallback((root: string, resume: string | null) => setPrepared({ root, resume }), []);
  const openedRoot = state.phase === "open" ? state.root : null;
  useWorkspaceProject(openedRoot, item.id, bridged);
  const [reopenError, setReopenError] = useState<string | null>(null);
  const onReopenFailed = useCallback(
    () => setReopenError("작업 공간 폴더를 다시 열지 못했습니다. 폴더가 옮겨지거나 지워졌는지 확인하세요."),
    [],
  );
  const reopened = useWorkspaceReopen(client, openedRoot, onReopenFailed);
  const workspaceStopped = useHostRecoveryStore((store) => store.stopped.has("workspace"));
  return (
    <>
      {target === null && <PreparingScreen id={item.id} onReady={onPrepared} />}
      {target !== null && state.phase !== "open" && state.phase !== "trust" && (
        <>
          <header className="h-bar-lg shrink-0 app-drag" />
          {state.phase === "start" && state.error && (
            <p role="alert" className="m-inset-panel rounded-lg bg-danger-subtle p-inset-card text-callout text-fg">
              {state.error}
            </p>
          )}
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
            switcher={switcher}
            resumeOnOpen={prepared?.resume ?? null}
          />
        </ProjectScope>
      )}
    </>
  );
};

/**
 * 화면에 둘 워크트리 작업 공간: 들어간 적 있는 것 + 지금 원하는 것 (그리드가 열려 있으면 레일 전부), 레일에 없는 것은 뺌
 * @returns 바뀌지 않았으면 같은 Set (다시 그리지 않게)
 */
const seenAfter = (
  seen: ReadonlySet<string>,
  rail: readonly WorkspaceInfo[],
  wanted: readonly string[],
): ReadonlySet<string> => {
  const ids = new Set(rail.map((item) => item.id));
  const next = new Set([...seen, ...wanted].filter((id) => ids.has(id)));
  return next.size === seen.size && [...next].every((id) => seen.has(id)) ? seen : next;
};

// 앱 루트: 시작 화면 → (신뢰 시트) → 작업 화면 · 작업 공간마다 화면 틀
export const App: React.FC = () => {
  const bridged = hasAdeBridge();
  // 창의 작업 공간 상태 (레일·캡슐·상태 바) · ⌃Tab 전환 (설계 PARALLEL-WORKTREE-UX)
  useWorkspacesSync(bridged);
  useCtrlTab();
  const snapshot = useWorkspacesStore((store) => store.snapshot);
  const activeId = snapshot.repo ? snapshot.activeId : DEFAULT_SCOPE.id;
  // 메뉴·단축키 같은 사용자 명령은 들어가 있는 작업 공간 범위로 (그리기 전에 맞춤)
  useLayoutEffect(() => setActiveScope(scopeFor(activeId)), [activeId]);
  const repoRoot = snapshot.repo;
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
  // 들어가 있는 작업 공간의 편집기·터미널 (숨긴 작업 공간은 포커스를 갖지 않음)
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

  // 프로젝트 스위처 (타이틀 바): 어느 작업 공간에서든 이 창의 저장소를 바꿈
  const switcher = useMemo(
    (): ProjectSwitcherProps => ({
      root: repoRoot ?? openedRoot ?? "",
      recent,
      now: at,
      onOpen: (root) => void open(root),
      onOpenFolder: () => void openWithDialog(),
      onOpenInNewWindow: (root) => void window.ade.invoke("window.new", { root }),
      onNewWindow: () => void window.ade.invoke("window.new", { root: null }),
      onRemove: (root) => void window.ade.invoke("projects.removeRecent", { root }).then(reload),
    }),
    [repoRoot, openedRoot, recent, at, open, openWithDialog, reload],
  );

  // 워크트리 작업 공간 화면: 처음 들어갈 때 마운트, 그 뒤로는 숨겨도 유지 (그리드가 열리면 전부)
  const rail = useMemo(
    () => snapshot.items.filter((item) => !item.isPrimary && !item.archived && !item.missing),
    [snapshot.items],
  );
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  const nextSeen = seenAfter(seen, rail, snapshot.overview ? rail.map((item) => item.id) : [activeId]);
  // 그리는 중에 맞춤 (효과로 미루면 들어간 직후 한 프레임이 빈 화면)
  nextSeen !== seen && setSeen(nextSeen);
  // 레일에서 사라진 작업 공간(보관·삭제·저장소 변경)은 범위 상태도 버림
  const railIds = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const current = new Set(rail.map((item) => item.id));
    const gone = [...railIds.current].filter((id) => !current.has(id));
    gone.forEach(dropScope);
    // 그 작업 공간의 Monaco 모델(파일·diff)도 해제: 탭을 연 채 보관하면 창을 닫을 때까지 남았음
    gone.forEach(disposeWorkspaceModels);
    railIds.current = current;
  }, [rail]);
  const worktrees = state.phase === "open" && repoRoot ? rail.filter((item) => nextSeen.has(item.id)) : [];

  const showStart =
    pendingRoot === null && (state.phase === "start" || state.phase === "opening" || state.phase === "trust");
  return (
    <TooltipProvider>
      <ToastProvider>
        <div className="isolate flex h-screen flex-col">
          {/* 층 1: 작업 공간 틀 밖에 하나 (들어가도 같은 요소, 들어간 틀의 레일 자리에 붙음) */}
          <WorkspaceRail />
          <ScopeFrame scope={DEFAULT_SCOPE} visible={activeId === DEFAULT_SCOPE.id}>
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
                <Workspace root={state.root} bridged={bridged} client={client} switcher={switcher} />
              </ProjectScope>
            )}
          </ScopeFrame>
          {worktrees.map((item) => (
            <ScopeFrame key={item.id} scope={scopeFor(item.id)} visible={activeId === item.id}>
              <WorktreeProject item={item} bridged={bridged} switcher={switcher} />
            </ScopeFrame>
          ))}
        </div>
      </ToastProvider>
    </TooltipProvider>
  );
};
