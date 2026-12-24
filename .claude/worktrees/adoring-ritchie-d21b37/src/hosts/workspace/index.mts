import type { WorkspaceEvent } from "#shared/domain/fs-events.mts";
import { workspaceCommands } from "#shared/ipc/workspace.contract.mts";
import { trackChild } from "../rpc/child-tracking.mts";
import { createEventHub, pingHandler, reportChild, startHost } from "../rpc/host.mts";
import { createWorkspaceHandlers, createWorkspaceState } from "./handlers.mts";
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

// workspace Host 진입점 (utilityProcess)
startHost({
  name: "workspace",
  commands: workspaceCommands,
  handlers: {
    "host.ping": pingHandler("workspace"),
    ...createWorkspaceHandlers(createWorkspaceState(), {
      emit: events.emit,
      startWatcher: (root, options, overrides) => startWatcher(root, options, { forcePolling, ...overrides }),
      diagnostics,
    }),
  },
  events,
  // 신뢰한 프로젝트에서만 TS 서버 실행 (프로젝트 node_modules 코드 실행, R5)
  onControl: (message) => message.type === "trusted-roots" && void diagnostics.setTrusted(message.roots),
});
