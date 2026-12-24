import type { PtyEvent } from "#shared/ipc/pty.contract.mts";
import { ptyCommands } from "#shared/ipc/pty.contract.mts";
import { createEventHub, pingHandler, reportChild, startHost } from "../rpc/host.mts";
import { checkLogin } from "./login-check.mts";
import { createPtySessions } from "./sessions.mts";

const events = createEventHub<PtyEvent>();
const sessions = createPtySessions({ emit: events.emit, report: reportChild, checkLogin });

// Host 종료 시 셸 정리 (고아 프로세스 방지)
process.on("exit", sessions.killAll);

// pty Host 진입점 (utilityProcess)
startHost({
  name: "pty",
  commands: ptyCommands,
  handlers: {
    "host.ping": pingHandler("pty"),
    "pty.create": sessions.create,
    "pty.write": sessions.write,
    "pty.resize": sessions.resize,
    "pty.kill": sessions.kill,
    "pty.ack": sessions.ack,
  },
  events,
});
