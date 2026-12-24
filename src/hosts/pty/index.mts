import type { PtyEvent } from "#shared/ipc/pty.contract.mts";
import { ptyCommands } from "#shared/ipc/pty.contract.mts";
import { createEventHub, createOrphanReaper, pingHandler, reportChild, startHost } from "../rpc/host.mts";
import { createPtySessions } from "./sessions.mts";

// 화면이 모두 떠난 뒤 셸을 정리하기까지 (새로고침이면 그 안에 다시 연결됨). E2E 빌드는 짧게 바꿀 수 있음
const ORPHAN_GRACE_MS =
  import.meta.env.MODE === "e2e" && process.env["ADE_ORPHAN_GRACE_MS"]
    ? Number(process.env["ADE_ORPHAN_GRACE_MS"])
    : 30_000;

// 셸 정리는 세션이 만들어진 뒤 연결 (이벤트 허브를 먼저 만들어 세션에 주입)
const live: { ids: () => readonly string[]; kill: (terminalId: string) => void } = {
  ids: () => [],
  kill: () => undefined,
};
const reaper = createOrphanReaper(
  ORPHAN_GRACE_MS,
  () => live.ids(),
  (terminalId) => live.kill(terminalId),
);
const events = createEventHub<PtyEvent>({ onCountChange: reaper.count });
const sessions = createPtySessions({ emit: events.emit, report: reportChild });
live.ids = sessions.ids;
live.kill = (terminalId) => {
  console.info("[pty-host] 화면이 떠나 아무도 모르는 셸을 정리함");
  sessions.kill({ terminalId });
};

// Host 종료 시 셸 정리 (고아 프로세스 방지)
process.on("exit", sessions.killAll);

// pty Host 진입점 (utilityProcess)
startHost({
  name: "pty",
  commands: ptyCommands,
  handlers: {
    "host.ping": pingHandler("pty"),
    "pty.create": sessions.create,
    "pty.createSsh": sessions.createSsh,
    "pty.write": sessions.write,
    "pty.resize": sessions.resize,
    "pty.kill": sessions.kill,
    "pty.ack": sessions.ack,
  },
  events,
});
