import { mkdtemp, realpath } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { PtyEvent } from "#shared/ipc/pty.contract.mts";
import { RSSH_MASTER_ARGS } from "#shared/domain/rssh.mts";
import { type PtyProcessLike, createPtySessions } from "./sessions.mts";

// 호출을 기록하는 가짜 pty
const fakeSpawn = () => {
  const handlers: { data?: (data: string) => void; exit?: (event: { exitCode: number }) => void } = {};
  const calls: { file: string; args: readonly string[]; cwd?: string }[] = [];
  const process: PtyProcessLike & {
    written: string[];
    killed: boolean;
    resized: [number, number][];
    process: string;
  } = {
    pid: 4242,
    process: "zsh",
    written: [],
    killed: false,
    resized: [],
    onData: (listener) => void (handlers.data = listener),
    onExit: (listener) => void (handlers.exit = listener),
    write: (data) => void process.written.push(data),
    resize: (cols, rows) => void process.resized.push([cols, rows]),
    kill: () => void (process.killed = true),
  };
  const spawn = (file: string, args: readonly string[], options: { cwd?: string }) => {
    calls.push({ file, args, ...(options.cwd ? { cwd: options.cwd } : {}) });
    return process;
  };
  return { spawn, process, calls, handlers };
};

describe("createPtySessions", () => {
  it("로그인 셸(-l)을 프로젝트 루트에서 띄우고 자식 PID를 보고한다 (TM-01·02)", async () => {
    const fake = fakeSpawn();
    const reports: unknown[] = [];
    const sessions = createPtySessions({
      emit: () => undefined,
      report: (message) => void reports.push(message),
      spawn: fake.spawn,
      shell: "/bin/zsh",
      batchMs: 0,
    });
    const cwd = await realpath(await mkdtemp(join(tmpdir(), "ade-pty-")));
    const result = await sessions.create({ cwd, cols: 80, rows: 24 });
    expect(result).toMatchObject({ ok: true, value: { shell: "zsh" } });
    expect(fake.calls).toEqual([{ file: "/bin/zsh", args: ["-l"], cwd }]);
    expect(reports).toEqual([{ type: "child-spawned", pid: 4242 }]);
  });

  it("리버스 SSH: 홈 폴더에서 ssh -- <alias> (목업 19-06)", async () => {
    const fake = fakeSpawn();
    const sessions = createPtySessions({
      emit: () => undefined,
      report: () => undefined,
      spawn: fake.spawn,
      batchMs: 0,
    });
    const result = await sessions.createSsh({ alias: "KT-011-5181-som", cols: 80, rows: 24 });
    expect(result).toMatchObject({ ok: true, value: { shell: "ssh" } });
    expect(fake.calls).toEqual([{ file: "ssh", args: [...RSSH_MASTER_ARGS, "--", "KT-011-5181-som"], cwd: homedir() }]);
  });

  it("없는 폴더는 FILE_NOT_FOUND", async () => {
    const fake = fakeSpawn();
    const sessions = createPtySessions({
      emit: () => undefined,
      report: () => undefined,
      spawn: fake.spawn,
      shell: "/bin/zsh",
    });
    expect(await sessions.create({ cwd: "/no/such/dir", cols: 80, rows: 24 })).toMatchObject({
      ok: false,
      error: { code: "FILE_NOT_FOUND" },
    });
    expect(fake.calls).toEqual([]);
  });

  it("입력·크기 조절·종료를 해당 터미널에 전달하고, 종료 시 남은 출력 → exit 순서로 알린다", async () => {
    vi.useFakeTimers();
    const fake = fakeSpawn();
    const events: PtyEvent[] = [];
    const reports: unknown[] = [];
    const sessions = createPtySessions({
      emit: (event) => void events.push(event),
      report: (message) => void reports.push(message),
      spawn: fake.spawn,
      shell: "/bin/zsh",
    });
    const created = await sessions.create({ cwd: tmpdir(), cols: 80, rows: 24 });
    const terminalId = created.ok ? created.value.terminalId : "";
    sessions.write({ terminalId, data: "ls\r" });
    sessions.resize({ terminalId, cols: 100, rows: 30 });
    fake.handlers.data?.("out");
    fake.handlers.exit?.({ exitCode: 0 });
    expect(fake.process.written).toEqual(["ls\r"]);
    expect(fake.process.resized).toEqual([[100, 30]]);
    expect(events).toEqual([
      { type: "pty.data", terminalId, data: "out" },
      { type: "pty.exit", terminalId, code: 0 },
    ]);
    expect(reports.at(-1)).toEqual({ type: "child-exited", pid: 4242 });
    expect(sessions.write({ terminalId, data: "x" })).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
    vi.useRealTimers();
  });

  // 화면이 처리하지 못한 출력이 쌓이면 셸 읽기를 멈추고, 화면이 따라잡으면 다시 흐르게 함 (감사 14번)
  it("확인받지 못한 출력이 상한을 넘으면 pty를 멈추고, pty.ack가 오면 다시 흐른다", async () => {
    vi.useFakeTimers();
    const fake = fakeSpawn();
    const flow: string[] = [];
    const paused: PtyProcessLike = {
      ...fake.process,
      pause: () => void flow.push("pause"),
      resume: () => void flow.push("resume"),
    };
    const sessions = createPtySessions({
      emit: () => undefined,
      report: () => undefined,
      spawn: (file, args, options) => (fake.spawn(file, args, options), paused),
      shell: "/bin/zsh",
    });
    const created = await sessions.create({ cwd: tmpdir(), cols: 80, rows: 24 });
    const terminalId = created.ok ? created.value.terminalId : "";
    fake.handlers.data?.("x".repeat(150_000));
    vi.advanceTimersByTime(16);
    expect(flow).toEqual(["pause"]);
    expect(sessions.ack({ terminalId, chars: 145_000 })).toEqual({ ok: true, value: {} });
    expect(flow).toEqual(["pause", "resume"]);
    // 이미 끝난 터미널의 확인은 조용히 무시 (늦게 도착할 수 있음)
    expect(sessions.ack({ terminalId: "없음", chars: 10 })).toEqual({ ok: true, value: {} });
    vi.useRealTimers();
  });

  it("killAll은 모든 터미널을 종료한다 (Host 종료 시 고아 셸 방지)", async () => {
    const fake = fakeSpawn();
    const sessions = createPtySessions({
      emit: () => undefined,
      report: () => undefined,
      spawn: fake.spawn,
      shell: "/bin/zsh",
    });
    await sessions.create({ cwd: tmpdir(), cols: 80, rows: 24 });
    sessions.killAll();
    expect(fake.process.killed).toBe(true);
  });
});

describe("createPtySessions (실제 node-pty)", () => {
  it("셸에서 echo 결과를 받는다", async () => {
    const events: PtyEvent[] = [];
    const sessions = createPtySessions({
      emit: (event) => void events.push(event),
      report: () => undefined,
      shell: "/bin/sh",
    });
    const created = await sessions.create({ cwd: tmpdir(), cols: 80, rows: 24 });
    const terminalId = created.ok ? created.value.terminalId : "";
    sessions.write({ terminalId, data: "echo ade-ok\r" });
    await vi.waitFor(
      () =>
        expect(
          events
            .filter((event) => event.type === "pty.data")
            .map((event) => event.data)
            .join(""),
        ).toContain("ade-ok"),
      { timeout: 5000 },
    );
    sessions.killAll();
  });

  it("전경 프로세스가 바뀔 때만 pty.process로 알린다 (출력 없이 도는 명령도 주기적으로 확인)", async () => {
    vi.useFakeTimers();
    const fake = fakeSpawn();
    const events: PtyEvent[] = [];
    const sessions = createPtySessions({
      emit: (event) => void events.push(event),
      report: () => undefined,
      spawn: fake.spawn,
      shell: "/bin/zsh",
      processPollMs: 100,
    });
    const created = await sessions.create({ cwd: tmpdir(), cols: 80, rows: 24 });
    const terminalId = created.ok ? created.value.terminalId : "";
    const processes = (): PtyEvent[] => events.filter((event) => event.type === "pty.process");
    vi.advanceTimersByTime(100);
    fake.process.process = "sleep";
    vi.advanceTimersByTime(300);
    fake.process.process = "zsh";
    vi.advanceTimersByTime(100);
    expect(processes()).toEqual([
      { type: "pty.process", terminalId, process: "zsh" },
      { type: "pty.process", terminalId, process: "sleep" },
      { type: "pty.process", terminalId, process: "zsh" },
    ]);
    sessions.killAll();
    vi.useRealTimers();
  });
});
