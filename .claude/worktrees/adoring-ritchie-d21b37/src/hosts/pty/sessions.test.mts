import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { FALLBACK_PATH } from "#shared/domain/shell.mts";
import type { PtyEvent } from "#shared/ipc/pty.contract.mts";
import type { LoginCheck, LoginCheckResult } from "./login-check.mts";
import { type PtyProcessLike, createPtySessions, noRcArgsOf } from "./sessions.mts";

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

// 띄울 때마다 새 프로세스를 만드는 가짜 pty (로그인 셸 → 폴백 셸 교체 확인)
const multiSpawn = () => {
  const spawned: {
    file: string;
    args: readonly string[];
    path: string | undefined;
    size: [number, number];
    killed: boolean;
    data: (data: string) => void;
    exit: (exitCode: number) => void;
  }[] = [];
  const spawn = (
    file: string,
    args: readonly string[],
    options: { cols: number; rows: number; env: NodeJS.ProcessEnv },
  ): PtyProcessLike => {
    const listeners: { data?: (data: string) => void; exit?: (event: { exitCode: number }) => void } = {};
    const entry = {
      file,
      args,
      path: options.env["PATH"],
      size: [options.cols, options.rows] as [number, number],
      killed: false,
      data: (data: string) => listeners.data?.(data),
      exit: (exitCode: number) => listeners.exit?.({ exitCode }),
    };
    spawned.push(entry);
    return {
      pid: 5000 + spawned.length,
      onData: (listener) => void (listeners.data = listener),
      onExit: (listener) => void (listeners.exit = listener),
      write: () => undefined,
      resize: () => undefined,
      kill: () => void (entry.killed = true),
    };
  };
  return { spawn, spawned };
};

// 결과를 손으로 정하는 로그인 확인
const manualCheck = () => {
  const calls: { shell: string; cancelled: boolean; resolve: (result: LoginCheckResult) => void }[] = [];
  const checkLogin = (shell: string): LoginCheck => {
    const settle = { resolve: (result: LoginCheckResult): void => void result };
    const done = new Promise<LoginCheckResult>((resolve) => void (settle.resolve = resolve));
    const call = { shell, cancelled: false, resolve: (result: LoginCheckResult) => settle.resolve(result) };
    calls.push(call);
    return { done, cancel: () => void (call.cancelled = true) };
  };
  return { checkLogin, calls };
};

describe("로그인 초기화 폴백 (목업 09-09 ②)", () => {
  const setup = () => {
    const fake = multiSpawn();
    const check = manualCheck();
    const events: PtyEvent[] = [];
    const reports: unknown[] = [];
    const sessions = createPtySessions({
      emit: (event) => void events.push(event),
      report: (message) => void reports.push(message),
      spawn: fake.spawn,
      shell: "/bin/zsh",
      batchMs: 0,
      checkLogin: check.checkLogin,
      loginTimeoutMs: 5_000,
    });
    const open = async (): Promise<string> => {
      const created = await sessions.create({ cwd: tmpdir(), cols: 80, rows: 24 });
      return created.ok ? created.value.terminalId : "";
    };
    return { fake, check, events, reports, sessions, open };
  };

  it("초기화 중 로그인 셸이 0이 아닌 코드로 끝나면 rc 없는 최소 PATH 셸로 다시 띄우고, 종료 대신 폴백을 알린다", async () => {
    vi.useFakeTimers();
    const { fake, check, events, reports, open } = setup();
    const terminalId = await open();
    expect(check.calls.map((call) => call.shell)).toEqual(["/bin/zsh"]);
    fake.spawned[0]?.data("/Users/jay/.zprofile:12: command not found: brew\r\n");
    fake.spawned[0]?.exit(1);
    expect(fake.spawned.map(({ file, args, path }) => ({ file, args, path }))).toEqual([
      { file: "/bin/zsh", args: ["-l"], path: process.env["PATH"] },
      { file: "/bin/zsh", args: ["-f"], path: FALLBACK_PATH },
    ]);
    // 초기화 오류 줄이 먼저, 그다음 폴백 알림 — 셸 종료는 알리지 않음
    expect(events).toEqual([
      { type: "pty.data", terminalId, data: "/Users/jay/.zprofile:12: command not found: brew\r\n" },
      { type: "pty.loginFallback", terminalId, reason: "exit", code: 1, path: FALLBACK_PATH, timeoutMs: 5_000 },
    ]);
    expect(reports).toEqual([
      { type: "child-spawned", pid: 5001 },
      { type: "child-exited", pid: 5001 },
      { type: "child-spawned", pid: 5002 },
    ]);
    // 끝난 확인은 건드리지 않음, 제한 시간이 지나도 다시 폴백하지 않음
    check.calls[0]?.resolve({ kind: "failed", code: 1 });
    vi.advanceTimersByTime(5_000);
    expect(fake.spawned).toHaveLength(2);
    // 폴백 셸이 끝나면 보통 종료
    fake.spawned[1]?.exit(0);
    expect(events.at(-1)).toEqual({ type: "pty.exit", terminalId, code: 0 });
    vi.useRealTimers();
  });

  it("확인이 제한 시간 안에 끝나지 않으면 멈춘 로그인 셸을 끄고 폴백, 지난 셸의 종료는 터미널 종료가 아니다", async () => {
    vi.useFakeTimers();
    const { fake, check, events, sessions, open } = setup();
    const terminalId = await open();
    // 끄기 전에 바뀐 크기로 폴백 셸을 띄움
    sessions.resize({ terminalId, cols: 120, rows: 40 });
    vi.advanceTimersByTime(4_999);
    expect(fake.spawned).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(check.calls[0]?.cancelled).toBe(true);
    expect(fake.spawned[0]?.killed).toBe(true);
    expect(fake.spawned[1]).toMatchObject({ args: ["-f"], path: FALLBACK_PATH, size: [120, 40] });
    expect(events).toEqual([
      { type: "pty.loginFallback", terminalId, reason: "timeout", code: null, path: FALLBACK_PATH, timeoutMs: 5_000 },
    ]);
    fake.spawned[0]?.exit(129);
    expect(events.filter((event) => event.type === "pty.exit")).toEqual([]);
    // 입력은 새 셸로
    expect(sessions.write({ terminalId, data: "node -v\r" })).toEqual({ ok: true, value: {} });
    vi.useRealTimers();
  });

  it("확인이 끝까지 돌면 지켜보기를 멈추고, 같은 Host의 다음 터미널은 확인하지 않는다", async () => {
    vi.useFakeTimers();
    const { fake, check, events, open } = setup();
    const terminalId = await open();
    check.calls[0]?.resolve({ kind: "ok" });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(check.calls[0]?.cancelled).toBe(false);
    // 지켜보기가 끝난 뒤의 비정상 종료는 보통 종료 안내
    fake.spawned[0]?.exit(1);
    expect(events).toEqual([{ type: "pty.exit", terminalId, code: 1 }]);
    await open();
    expect(check.calls).toHaveLength(1);
    vi.useRealTimers();
  });

  // 확인 프로세스만 실패하고 실제 셸은 살아 있으면 오류는 셸 화면에 보임 — 쓰던 셸을 추측으로 끄지 않음
  it("확인은 실패했지만 로그인 셸이 살아 있으면 제한 시간이 지나도 그대로 둔다", async () => {
    vi.useFakeTimers();
    const { fake, check, events, open } = setup();
    await open();
    check.calls[0]?.resolve({ kind: "failed", code: 2 });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fake.spawned).toHaveLength(1);
    expect(fake.spawned[0]?.killed).toBe(false);
    expect(check.calls[0]?.cancelled).toBe(false);
    expect(events).toEqual([]);
    // 실패한 확인은 기억하지 않음 (rc를 고친 뒤 새 터미널은 다시 확인)
    await open();
    expect(check.calls).toHaveLength(2);
    vi.useRealTimers();
  });

  it("초기화 중 사용자가 닫은 셸은 폴백하지 않고 종료로 알린다", async () => {
    vi.useFakeTimers();
    const { fake, check, events, sessions, open } = setup();
    const terminalId = await open();
    sessions.kill({ terminalId });
    expect(check.calls[0]?.cancelled).toBe(true);
    fake.spawned[0]?.exit(129);
    expect(fake.spawned).toHaveLength(1);
    expect(events).toEqual([{ type: "pty.exit", terminalId, code: 129 }]);
    vi.useRealTimers();
  });

  it("확인을 넘기지 않으면 지켜보지 않는다 (기존 동작)", async () => {
    const fake = multiSpawn();
    const events: PtyEvent[] = [];
    const sessions = createPtySessions({
      emit: (event) => void events.push(event),
      report: () => undefined,
      spawn: fake.spawn,
      shell: "/bin/zsh",
      batchMs: 0,
    });
    const created = await sessions.create({ cwd: tmpdir(), cols: 80, rows: 24 });
    fake.spawned[0]?.exit(1);
    expect(events).toEqual([{ type: "pty.exit", terminalId: created.ok ? created.value.terminalId : "", code: 1 }]);
  });
});

describe("noRcArgsOf", () => {
  it("셸별로 초기화 파일을 읽지 않는 인자, 모르는 셸은 인자 없이", () => {
    expect(noRcArgsOf("/bin/zsh")).toEqual(["-f"]);
    expect(noRcArgsOf("/opt/homebrew/bin/bash")).toEqual(["--noprofile", "--norc"]);
    expect(noRcArgsOf("/usr/local/bin/fish")).toEqual(["--no-config"]);
    expect(noRcArgsOf("/bin/sh")).toEqual([]);
  });
});
