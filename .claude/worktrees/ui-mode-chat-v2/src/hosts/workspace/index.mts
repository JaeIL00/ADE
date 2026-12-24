import type { WorkspaceEvent } from "#shared/domain/fs-events.mts";
import { workspaceCommands } from "#shared/ipc/workspace.contract.mts";
import { trackChild } from "../rpc/child-tracking.mts";
import { createEventHub, pingHandler, reportChild, startHost } from "../rpc/host.mts";
import { createWorkspaceHandlers, createWorkspaceState, startWatching, stopWatching } from "./handlers.mts";
import { createBackgroundMode } from "./background.mts";
import { startWatcher } from "./watcher.mts";
import { createDiagnosticsService } from "./diagnostics/service.mts";

const events = createEventHub<WorkspaceEvent>();
// 개발용 강제 폴링 (dev:debug)
const forcePolling = process.env["ADE_WATCH_POLLING"] === "1";

const diagnostics = createDiagnosticsService({
  onStatus: (status) => events.emit({ type: "ts.status", status }),
  onDiagnostics: (batch) => events.emit({ type: "ts.diagnostics", batch }),
  // TS 서버 PID 보고: Host가 죽어도 Main이 정리 (고아 방지)
  onSpawn: (child) => trackChild(child, reportChild),
});

const state = createWorkspaceState();
const deps = {
  emit: events.emit,
  startWatcher: (...args: Parameters<typeof startWatcher>) =>
    startWatcher(args[0], args[1], { forcePolling, ...args[2] }),
  diagnostics,
};

// 뒤에 있는 작업 공간 경량화 (설계 8.2): Main이 들어가기 때 visibility로 알림
const background = createBackgroundMode({
  pauseWatcher: () => stopWatching(state),
  resumeWatcher: async () => {
    state.root && (await startWatching(state, state.root, deps));
  },
  rescan: () => events.emit({ type: "fs.rescan" }),
  gitTick: () => events.emit({ type: "git.changed", head: true, index: true }),
  stopTs: diagnostics.suspend,
  startTs: diagnostics.resume,
});

// workspace Host 진입점 (utilityProcess)
startHost({
  name: "workspace",
  commands: workspaceCommands,
  handlers: {
    "host.ping": pingHandler("workspace"),
    ...createWorkspaceHandlers(state, deps),
  },
  events,
  // 신뢰한 프로젝트에서만 TS 서버 실행 (프로젝트 node_modules 코드 실행, R5)
  onControl: (message) =>
    message.type === "trusted-roots"
      ? void diagnostics.setTrusted(message.roots)
      : message.type === "visibility"
        ? void background.setVisible(message.visible)
        : undefined,
});
