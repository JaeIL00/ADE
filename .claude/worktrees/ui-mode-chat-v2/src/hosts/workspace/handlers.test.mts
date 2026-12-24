import { execFileSync } from "node:child_process";
import { mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { createWorkspaceHandlers, createWorkspaceState, startWatching, stopWatching } from "./handlers.mts";
import { startWatcher } from "./watcher.mts";

const p = (path: string): ProjectPath => path as ProjectPath;

describe("createWorkspaceHandlers", () => {
  it("프로젝트를 열기 전 파일 명령은 NO_WORKSPACE", async () => {
    const handlers = createWorkspaceHandlers(createWorkspaceState());
    expect(await handlers["fs.list"]({ dir: p("") })).toMatchObject({ ok: false, error: { code: "NO_WORKSPACE" } });
  });

  it("workspace.open은 실제 경로를 돌려주고 이후 명령의 루트가 된다", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-open-"));
    await writeFile(join(root, "a.ts"), "a");
    const state = createWorkspaceState();
    const handlers = createWorkspaceHandlers(state);
    expect(await handlers["workspace.open"]({ root })).toMatchObject({
      ok: true,
      value: { root: await realpath(root), trust: { needsConfirmation: false } },
    });
    expect(await handlers["fs.readFile"]({ path: p("a.ts") })).toMatchObject({ ok: true, value: { text: "a" } });
  });

  it("fs.search: 파일명 순위, 캐시는 파일 생성 이벤트 뒤 다시 만듦 (UX 4)", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-search-"));
    await writeFile(join(root, "login.ts"), "");
    await writeFile(join(root, "greet.ts"), "");
    const state = createWorkspaceState(root);
    const handlers = createWorkspaceHandlers(state);
    expect(await handlers["fs.search"]({ query: "log", limit: 10 })).toEqual({ ok: true, value: ["login.ts"] });
    await writeFile(join(root, "logout.ts"), "");
    // 이벤트 없이는 캐시 유지, 비우면 새 파일 포함
    expect(await handlers["fs.search"]({ query: "logo", limit: 10 })).toEqual({ ok: true, value: [] });
    state.fileIndex = null;
    expect(await handlers["fs.search"]({ query: "logo", limit: 10 })).toEqual({ ok: true, value: ["logout.ts"] });
  });

  it("없는 폴더는 FILE_NOT_FOUND이고 기존 루트를 유지한다", async () => {
    const state = createWorkspaceState("/keep");
    const handlers = createWorkspaceHandlers(state);
    expect(await handlers["workspace.open"]({ root: "/no/such/dir" })).toMatchObject({
      ok: false,
      error: { code: "FILE_NOT_FOUND" },
    });
    expect(state.root).toBe("/keep");
  });

  it("workspace.open은 진단 서비스 루트를 바꾸고, ts.* 명령은 진단 서비스로 전달", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-open-ts-"));
    const diagnostics = {
      status: vi.fn(() => ({ state: "off" as const })),
      setRoot: vi.fn(async () => undefined),
      openFile: vi.fn(),
      changeFile: vi.fn(),
      closeFile: vi.fn(),
      filesChanged: vi.fn(),
      restart: vi.fn(async () => ({ state: "starting" as const })),
      setAutoRestart: vi.fn(),
      log: vi.fn(() => ({ lines: ["12:00:00.000 [host] 시작"], dropped: 0 })),
      definition: vi.fn(async () => [{ path: p("b.ts"), line: 3, column: 14 }]),
    };
    const handlers = createWorkspaceHandlers(createWorkspaceState(), {
      emit: () => undefined,
      startWatcher: async () => ({ stop: async () => undefined, track: async () => undefined }),
      diagnostics,
    });
    expect(await handlers["ts.openFile"]({ path: p("a.ts"), text: "x" })).toMatchObject({
      ok: false,
      error: { code: "NO_WORKSPACE" },
    });
    await handlers["workspace.open"]({ root });
    expect(diagnostics.setRoot).toHaveBeenCalledWith(await realpath(root));
    await handlers["ts.openFile"]({ path: p("a.ts"), text: "x" });
    await handlers["ts.changeFile"]({ path: p("a.ts"), text: "y" });
    await handlers["ts.closeFile"]({ path: p("a.ts") });
    expect(diagnostics.openFile).toHaveBeenCalledWith("a.ts", "x");
    expect(diagnostics.changeFile).toHaveBeenCalledWith("a.ts", "y");
    expect(diagnostics.closeFile).toHaveBeenCalledWith("a.ts");
    expect(await handlers["ts.restart"]({})).toEqual({ ok: true, value: { state: "starting" } });
    expect(await handlers["ts.definition"]({ path: p("a.ts"), line: 1, column: 10 })).toEqual({
      ok: true,
      value: [{ path: "b.ts", line: 3, column: 14 }],
    });
    expect(diagnostics.definition).toHaveBeenCalledWith("a.ts", 1, 10);
    expect(await handlers["ts.status"]({})).toEqual({ ok: true, value: { state: "off" } });
    expect(await handlers["ts.log"]({})).toEqual({
      ok: true,
      value: { lines: ["12:00:00.000 [host] 시작"], dropped: 0 },
    });
  });

  it("git.status는 열린 프로젝트 기준으로 실행한다", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-open-git-"));
    const handlers = createWorkspaceHandlers(createWorkspaceState());
    await handlers["workspace.open"]({ root });
    expect(await handlers["git.status"]({})).toEqual({ ok: true, value: { notRepo: true } });
  });

  it("감시 이벤트 유실은 fs.rescan으로 알리고 파일 검색 캐시를 비움", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-rescan-"));
    const events: unknown[] = [];
    const captured: { onRescan?: () => void } = {};
    const state = createWorkspaceState();
    const handlers = createWorkspaceHandlers(state, {
      emit: (event) => void events.push(event),
      startWatcher: async (_root, options) => {
        captured.onRescan = options.onRescan;
        return { stop: async () => undefined, track: async () => undefined };
      },
    });
    await handlers["workspace.open"]({ root });
    state.fileIndex = Promise.resolve(["old.ts"]);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    captured.onRescan?.();
    expect(events).toContainEqual({ type: "fs.rescan" });
    expect(state.fileIndex).toBeNull();
  });

  it("watcher.status는 현재 감시 모드(열기 중 전환 포함)를, watcher.restart는 감시를 다시 시작한 뒤 모드를 돌려줌", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-watch-status-"));
    const modes: ("native" | "polling")[] = ["polling", "native"];
    const startWatcherFake = vi.fn(async (_root: string, options: Parameters<typeof startWatcher>[1]) => {
      const mode = modes[startWatcherFake.mock.calls.length - 1] ?? "native";
      options.onMode(mode, mode === "polling" ? "EMFILE: too many open files" : undefined);
      return { stop: async () => undefined, track: async () => undefined };
    });
    const events: unknown[] = [];
    const handlers = createWorkspaceHandlers(createWorkspaceState(), {
      emit: (event) => void events.push(event),
      startWatcher: startWatcherFake,
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await handlers["watcher.status"]({})).toMatchObject({ ok: false, error: { code: "NO_WORKSPACE" } });
    await handlers["workspace.open"]({ root });
    expect(await handlers["watcher.status"]({})).toEqual({
      ok: true,
      value: { mode: "polling", reason: "EMFILE: too many open files" },
    });
    await handlers["fs.list"]({ dir: p("src") });
    expect(await handlers["watcher.restart"]({})).toEqual({ ok: true, value: { mode: "native" } });
    expect(startWatcherFake).toHaveBeenCalledTimes(2);
    // 펼친 폴더는 폴링 대상으로 남고, 멈춘 사이 변경은 전체 다시 확인
    expect(startWatcherFake.mock.calls[1]?.[1].pollTargets().dirs).toEqual(["", "src"]);
    expect(events).toContainEqual({ type: "fs.rescan" });
  });

  it("git.hunks 동시 요청은 파일별로 한 번의 조회를 나눠 갖고, 다른 파일은 따로 조회한다", async () => {
    const repo = await mkdtemp(join(tmpdir(), "ade-hunks-repo-"));
    execFileSync("git", ["init", "-q"], { cwd: repo });
    await writeFile(join(repo, "a.ts"), "1\n");
    await writeFile(join(repo, "b.ts"), "1\n");
    execFileSync("git", ["add", "."], { cwd: repo });
    await writeFile(join(repo, "a.ts"), "2\n");
    const handlers = createWorkspaceHandlers(createWorkspaceState());
    await handlers["workspace.open"]({ root: repo });
    const [a1, a2, b] = await Promise.all([
      handlers["git.hunks"]({ path: p("a.ts") }),
      handlers["git.hunks"]({ path: p("a.ts") }),
      handlers["git.hunks"]({ path: p("b.ts") }),
    ]);
    expect(a1).toMatchObject({ ok: true, value: [expect.anything()] });
    expect(a2).toBe(a1);
    expect(b).toEqual({ ok: true, value: [] });
  });

  // 저장·외부 쓰기가 몰려도 파일 전체 blame 프로세스가 겹치지 않게 (감사 10번)
  it("git.blame 동시 요청은 파일별로 한 번의 조회를 나눠 갖는다", async () => {
    const repo = await mkdtemp(join(tmpdir(), "ade-blame-repo-"));
    const git = (...args: string[]): void =>
      void execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=tester", ...args], { cwd: repo });
    git("init", "-q");
    await writeFile(join(repo, "a.ts"), "1\n2\n");
    await writeFile(join(repo, "b.ts"), "1\n");
    git("add", ".");
    git("commit", "-qm", "init");
    const handlers = createWorkspaceHandlers(createWorkspaceState());
    await handlers["workspace.open"]({ root: repo });
    const [a1, a2, b] = await Promise.all([
      handlers["git.blame"]({ path: p("a.ts") }),
      handlers["git.blame"]({ path: p("a.ts") }),
      handlers["git.blame"]({ path: p("b.ts") }),
    ]);
    expect(a1).toEqual({ ok: true, value: ["tester", "tester"] });
    expect(a2).toBe(a1);
    expect(b).toEqual({ ok: true, value: ["tester"] });
  });

  // Git 패널이 열린 채 커밋·브랜치 전환이 이어져도 PR 조회(gh 실행)는 한 번에 하나
  it("pr.lookup 동시 요청은 한 번의 조회를 나눠 갖는다", async () => {
    const repo = await mkdtemp(join(tmpdir(), "ade-pr-repo-"));
    execFileSync("git", ["init", "-q"], { cwd: repo });
    const handlers = createWorkspaceHandlers(createWorkspaceState());
    await handlers["workspace.open"]({ root: repo });
    const [first, second] = await Promise.all([
      handlers["pr.lookup"]({ giteaDomains: [] }),
      handlers["pr.lookup"]({ giteaDomains: [] }),
    ]);
    expect(first).toEqual({ ok: true, value: { status: "noRemote" } });
    expect(second).toBe(first);
  });

  it("git.status 동시 요청은 한 번의 조회 결과를 나눠 갖고, 프로젝트를 바꾸면 새 루트로 조회한다", async () => {
    const repo = await mkdtemp(join(tmpdir(), "ade-status-repo-"));
    execFileSync("git", ["init", "-q"], { cwd: repo });
    await writeFile(join(repo, "new.ts"), "");
    const other = await mkdtemp(join(tmpdir(), "ade-status-other-"));
    const handlers = createWorkspaceHandlers(createWorkspaceState());
    await handlers["workspace.open"]({ root: repo });
    const results = await Promise.all([handlers["git.status"]({}), handlers["git.status"]({})]);
    expect(results[0]).toMatchObject({ ok: true, value: { files: [expect.objectContaining({ path: "new.ts" })] } });
    expect(results[1]).toBe(results[0]);
    await handlers["workspace.open"]({ root: other });
    expect(await handlers["git.status"]({})).toEqual({ ok: true, value: { notRepo: true } });
  });

  it("열기 후 Claude가 만든 파일을 fs.changed로 알리고, 목록을 요청한 폴더가 폴링 대상이 된다", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-open-watch-"));
    const events: unknown[] = [];
    const state = createWorkspaceState();
    const handlers = createWorkspaceHandlers(state, { emit: (event) => void events.push(event), startWatcher });
    await handlers["workspace.open"]({ root });
    await handlers["fs.list"]({ dir: p("src") });
    expect([...state.dirs]).toEqual(["", "src"]);
    await writeFile(join(root, "made-by-claude.ts"), "");
    // 네이티브 묶음에는 다른 변경이 함께 올 수 있어 포함 여부만 확인
    const created = (): readonly unknown[] =>
      events.flatMap((event) =>
        (event as { type: string }).type === "fs.changed" ? (event as { changes: unknown[] }).changes : [],
      );
    await vi.waitFor(() => expect(created()).toContainEqual({ type: "create", path: "made-by-claude.ts" }), {
      timeout: 2500,
    });
    expect(created()).not.toContainEqual(expect.objectContaining({ path: "" }));
    await state.watcher?.stop();
  });
});

describe("감시 시작·멈춤 직렬화", () => {
  // 시작이 늦게 끝나는 감시기: 몇 개가 아직 살아 있는지 셈
  const slowWatchers = () => {
    const alive = new Set<number>();
    const ids = { next: 0 };
    const startWatcherFake = async () => {
      const id = ids.next++;
      await new Promise((resolve) => setTimeout(resolve, 10));
      alive.add(id);
      return { stop: async () => void alive.delete(id), track: async () => undefined };
    };
    return { alive, deps: { emit: () => undefined, startWatcher: startWatcherFake as never } };
  };

  it("감시 시작이 겹쳐도 살아 있는 감시기는 하나 (먼저 만든 것이 버려지지 않음)", async () => {
    const { alive, deps } = slowWatchers();
    const state = createWorkspaceState("/r");
    await Promise.all([startWatching(state, "/r", deps), startWatching(state, "/r", deps)]);
    expect(alive.size).toBe(1);
  });

  it("시작 도중 멈춤이 오면 시작이 끝난 뒤 멈춰 감시기가 남지 않음", async () => {
    const { alive, deps } = slowWatchers();
    const state = createWorkspaceState("/r");
    await Promise.all([startWatching(state, "/r", deps), stopWatching(state)]);
    expect(alive.size).toBe(0);
    expect(state.watcher).toBeNull();
  });
});
