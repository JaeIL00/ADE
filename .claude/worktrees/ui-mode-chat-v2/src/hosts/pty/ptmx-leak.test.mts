import { execFileSync } from "node:child_process";
import * as nodePty from "node-pty";
import { describe, expect, it } from "vitest";

// 이 프로세스가 연 /dev/ptmx(PTY master) fd 수
const openPtmx = (): number =>
  execFileSync("lsof", ["-p", String(process.pid)], { encoding: "utf8" })
    .split("\n")
    .filter((line) => line.includes("ptmx")).length;

// 셸 하나를 띄우고 끝날 때까지 기다림
const spawnAndExit = (): Promise<void> =>
  new Promise((resolve) => {
    const pty = nodePty.spawn("/bin/sh", ["-c", "exit 0"], { cols: 80, rows: 24 });
    pty.onExit(() => resolve());
  });

// node-pty 1.1.0은 macOS에서 spawn마다 PTY master fd를 하나씩 닫지 않음 (#882, 1.2.0-beta에서 수정)
// 시스템 전체 한도(kern.tty.ptmx_max)를 채우면 다른 터미널 앱까지 forkpty에 실패하므로 버전 회귀를 막음
describe.skipIf(process.platform !== "darwin")("node-pty fd 누수", () => {
  it("터미널을 20번 열고 닫아도 /dev/ptmx fd가 남지 않음", async () => {
    const before = openPtmx();
    await [...Array(20).keys()].reduce((done) => done.then(spawnAndExit), Promise.resolve());
    expect(openPtmx()).toBe(before);
  });
});
