import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { FsChange } from "#shared/domain/fs-events.mts";
import {
  type GitChange,
  type GitLayout,
  type WatcherDeps,
  gitChangeOf,
  gitPathOf,
  readGitLayout,
  startWatcher,
} from "./watcher.mts";

const stops: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

describe("gitChangeOf", () => {
  const paths = (...list: string[]): readonly FsChange[] =>
    list.map((path) => ({ type: "update", path: path as ProjectPath }));

  // stage·unstage는 인덱스만 바꿈: 작성자·PR은 그대로이므로 구분해서 알림 (감사 9번)
  it("인덱스만 바뀐 경우와 HEAD·refs가 바뀐 경우를 구분", () => {
    expect(gitChangeOf(paths(".git/index"))).toEqual({ head: false, index: true });
    expect(gitChangeOf(paths(".git/HEAD"))).toEqual({ head: true, index: false });
    expect(gitChangeOf(paths(".git/refs/heads/main"))).toEqual({ head: true, index: false });
    expect(gitChangeOf(paths(".git/refs/remotes/origin/main", ".git/index"))).toEqual({ head: true, index: true });
  });

  it("Git 상태와 무관한 경로는 null", () => {
    expect(gitChangeOf(paths("src/a.ts", ".git/config", ".git/objects/ab/cd", ".git/index.lock"))).toBeNull();
    expect(gitChangeOf([])).toBeNull();
  });
});

// 콜백 호출을 기록하는 옵션
const recorder = () => {
  const changes: FsChange[] = [];
  const modes: string[] = [];
  const git = { count: 0, changes: [] as GitChange[] };
  const rescans = { count: 0 };
  return {
    changes,
    modes,
    git,
    rescans,
    options: {
      onChanges: (batch: readonly FsChange[]) => void changes.push(...batch),
      onMode: (mode: string) => void modes.push(mode),
      onGitChange: (change: GitChange) => void (git.count++, git.changes.push(change)),
      onRescan: () => void rescans.count++,
      pollTargets: () => ({ dirs: ["" as ProjectPath], files: [] }),
    },
  };
};

const tempRoot = async (): Promise<string> => realpath(await mkdtemp(join(tmpdir(), "ade-watch-")));

// 실패하는 subscribe 주입 (K2 증상 재현)
const failingAsync: WatcherDeps["subscribe"] = async (_dir, callback) => {
  setTimeout(() => callback(new Error("EMFILE: too many open files"), []), 10);
  return { unsubscribe: async () => undefined };
};
const failingSync: WatcherDeps["subscribe"] = async () => {
  throw new Error("FSEvents 시작 실패");
};

// 테스트가 이벤트를 직접 밀어 넣는 가짜 subscribe
const fakeSubscribe = () => {
  const holder: { callback?: Parameters<WatcherDeps["subscribe"]>[1] } = {};
  const subscribe: WatcherDeps["subscribe"] = async (_dir, callback) => {
    holder.callback = callback;
    return { unsubscribe: async () => undefined };
  };
  return {
    subscribe,
    push: (events: { type: "create" | "update" | "delete"; path: string }[]) => holder.callback?.(null, events),
  };
};

// 구독마다 ignore 옵션을 기록하고, 마지막 구독 콜백으로 이벤트를 밀어 넣는 가짜 subscribe
const recordingSubscribe = () => {
  const subscriptions: { ignore: readonly (string | RegExp)[]; active: boolean }[] = [];
  const holder: { callback?: Parameters<WatcherDeps["subscribe"]>[1] } = {};
  const subscribe: WatcherDeps["subscribe"] = async (_dir, callback, options) => {
    const entry = { ignore: options?.ignore ?? [], active: true };
    subscriptions.push(entry);
    holder.callback = callback;
    return { unsubscribe: async () => void (entry.active = false) };
  };
  return {
    subscribe,
    subscriptions,
    push: (events: { type: "create" | "update" | "delete"; path: string }[]) => holder.callback?.(null, events),
    fail: (message: string) => holder.callback?.(new Error(message), []),
  };
};

// @parcel/watcher(FSEvents)가 이벤트를 버렸을 때 보내는 오류 문구
const DROP_MESSAGES = [
  "Events were dropped by the FSEvents client. File system must be re-scanned.",
  "Events were dropped by the kernel. File system must be re-scanned.",
  "Too many events. File system must be re-scanned.",
];

const p = (path: string): ProjectPath => path as ProjectPath;

describe("startWatcher", () => {
  it("실제 감시: 새 파일을 알린다 (네이티브 1초, 이 기기처럼 FSEvents가 막혀 폴링이면 2.5초)", async () => {
    const root = await tempRoot();
    const rec = recorder();
    stops.push((await startWatcher(root, rec.options)).stop);
    const timeout = rec.modes.at(-1) === "native" ? 1000 : 2500;
    await writeFile(join(root, "a.txt"), "x");
    await vi.waitFor(() => expect(rec.changes).toContainEqual({ type: "create", path: "a.txt" }), { timeout });
  });

  it("비동기 오류 콜백(EMFILE)을 받으면 폴링으로 바꾸고 2.5초 안에 변경을 감지한다", async () => {
    const root = await tempRoot();
    const rec = recorder();
    stops.push((await startWatcher(root, rec.options, { subscribe: failingAsync })).stop);
    await vi.waitFor(() => expect(rec.modes).toEqual(["native", "polling"]), { timeout: 500 });
    await writeFile(join(root, "b.txt"), "x");
    await vi.waitFor(() => expect(rec.changes).toContainEqual({ type: "create", path: "b.txt" }), { timeout: 2500 });
  });

  it("subscribe가 바로 실패하면 처음부터 폴링", async () => {
    const root = await tempRoot();
    const rec = recorder();
    stops.push((await startWatcher(root, rec.options, { subscribe: failingSync })).stop);
    expect(rec.modes).toEqual(["polling"]);
  });

  it("폴링은 대상 폴더 밖의 변경을 보지 않는다 (펼친 폴더만 stat)", async () => {
    const root = await tempRoot();
    await mkdir(join(root, "closed"));
    const rec = recorder();
    stops.push((await startWatcher(root, rec.options, { subscribe: failingSync, pollIntervalMs: 100 })).stop);
    await writeFile(join(root, "closed", "c.txt"), "x");
    await writeFile(join(root, "seen.txt"), "x");
    await vi.waitFor(() => expect(rec.changes).toContainEqual({ type: "create", path: "seen.txt" }), { timeout: 1000 });
    expect(rec.changes.map((change) => change.path)).not.toContain("closed/c.txt");
  });

  it("네이티브 이벤트를 100ms 단위로 묶고, .git 내부는 git 변경으로만 알린다", async () => {
    const root = await tempRoot();
    const rec = recorder();
    const fake = fakeSubscribe();
    stops.push((await startWatcher(root, rec.options, { subscribe: fake.subscribe })).stop);
    fake.push([
      { type: "create", path: join(root, "a.ts") },
      { type: "update", path: join(root, "a.ts") },
      { type: "update", path: join(root, ".git", "HEAD") },
      { type: "update", path: join(root, ".git", "config") },
    ]);
    await vi.waitFor(() => expect(rec.git.count).toBe(1), { timeout: 500 });
    expect(rec.changes).toEqual([{ type: "create", path: "a.ts" }]);
    expect(rec.modes).toEqual(["native"]);
  });

  it("루트 자신에 대한 이벤트는 알리지 않는다", async () => {
    const root = await tempRoot();
    const rec = recorder();
    const fake = fakeSubscribe();
    stops.push((await startWatcher(root, rec.options, { subscribe: fake.subscribe })).stop);
    fake.push([
      { type: "create", path: root },
      { type: "create", path: join(root, "a.ts") },
    ]);
    await vi.waitFor(() => expect(rec.changes).toEqual([{ type: "create", path: "a.ts" }]), { timeout: 500 });
  });

  it(".git/config처럼 상태와 무관한 내부 파일만 바뀌면 아무것도 알리지 않는다", async () => {
    const root = await tempRoot();
    const rec = recorder();
    const fake = fakeSubscribe();
    stops.push((await startWatcher(root, rec.options, { subscribe: fake.subscribe })).stop);
    fake.push([{ type: "update", path: join(root, ".git", "config") }]);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(rec.git.count).toBe(0);
    expect(rec.changes).toEqual([]);
  });

  it("폴링: 새로 펼친 폴더는 track으로 목록 시점을 기준으로 잡아, 펼친 직후 생긴 파일도 알린다", async () => {
    const root = await tempRoot();
    await mkdir(join(root, "sub"));
    const rec = recorder();
    const dirs: ProjectPath[] = ["" as ProjectPath];
    const handle = await startWatcher(
      root,
      { ...rec.options, pollTargets: () => ({ dirs, files: [] }) },
      { subscribe: failingSync, pollIntervalMs: 300 },
    );
    stops.push(handle.stop);
    // fs.list("sub")와 같은 순서: 기준 스냅숏 → 대상 추가 → (목록 반환 직후) 파일 생성
    await handle.track("sub" as ProjectPath);
    dirs.push("sub" as ProjectPath);
    await writeFile(join(root, "sub", "late.ts"), "x");
    await vi.waitFor(() => expect(rec.changes).toContainEqual({ type: "create", path: "sub/late.ts" }), {
      timeout: 1500,
    });
  });

  it("폴링에서도 .git/HEAD 변경을 git 변경으로 알린다", async () => {
    const root = await tempRoot();
    await mkdir(join(root, ".git", "refs", "heads"), { recursive: true });
    await writeFile(join(root, ".git", "HEAD"), "ref: refs/heads/main\n");
    const rec = recorder();
    stops.push((await startWatcher(root, rec.options, { subscribe: failingSync, pollIntervalMs: 100 })).stop);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await writeFile(join(root, ".git", "HEAD"), "ref: refs/heads/other\n");
    await vi.waitFor(() => expect(rec.git.count).toBeGreaterThan(0), { timeout: 1000 });
  });

  it("무시 폴더 목록을 받아 그 폴더를 제외하고 다시 구독 (이전 구독은 해제)", async () => {
    const root = await tempRoot();
    const rec = recorder();
    const fake = recordingSubscribe();
    const ignoredDirs = vi.fn(async () => [p("dist"), p("a/node_modules")]);
    stops.push((await startWatcher(root, { ...rec.options, ignoredDirs }, { subscribe: fake.subscribe })).stop);
    await vi.waitFor(() => expect(fake.subscriptions).toHaveLength(2), { timeout: 500 });
    expect(fake.subscriptions[1]?.ignore).toEqual(
      expect.arrayContaining([join(root, "dist"), join(root, "a/node_modules"), "**/node_modules/**"]),
    );
    expect(fake.subscriptions.map((sub) => sub.active)).toEqual([false, true]);
  });

  it("무시 폴더가 없으면 다시 구독하지 않음", async () => {
    const root = await tempRoot();
    const rec = recorder();
    const fake = recordingSubscribe();
    const ignoredDirs = vi.fn(async () => []);
    stops.push((await startWatcher(root, { ...rec.options, ignoredDirs }, { subscribe: fake.subscribe })).stop);
    await vi.waitFor(() => expect(ignoredDirs).toHaveBeenCalledTimes(1), { timeout: 500 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.subscriptions).toHaveLength(1);
  });

  it(".gitignore·.git/info/exclude가 바뀌면 무시 폴더를 다시 조회", async () => {
    const root = await tempRoot();
    const rec = recorder();
    const fake = recordingSubscribe();
    const results = [[p("dist")], [p("dist"), p("out")]];
    const ignoredDirs = vi.fn(async () => results[ignoredDirs.mock.calls.length - 1] ?? []);
    const handle = await startWatcher(
      root,
      { ...rec.options, ignoredDirs },
      { subscribe: fake.subscribe, ignoreRefreshGapMs: 0 },
    );
    stops.push(handle.stop);
    await vi.waitFor(() => expect(fake.subscriptions).toHaveLength(2), { timeout: 500 });
    fake.push([{ type: "update", path: join(root, "web", ".gitignore") }]);
    await vi.waitFor(() => expect(fake.subscriptions).toHaveLength(3), { timeout: 1000 });
    expect(fake.subscriptions[2]?.ignore).toEqual(expect.arrayContaining([join(root, "out")]));
    fake.push([{ type: "update", path: join(root, ".git", "info", "exclude") }]);
    await vi.waitFor(() => expect(ignoredDirs).toHaveBeenCalledTimes(3), { timeout: 1000 });
  });

  it("한 묶음에 100개 이상 바뀌면(빌드·설치) 새로 생긴 무시 폴더를 찾으려 다시 조회, 적게 바뀌면 조회 안 함", async () => {
    const root = await tempRoot();
    const rec = recorder();
    const fake = recordingSubscribe();
    const ignoredDirs = vi.fn(async () => [] as ProjectPath[]);
    stops.push(
      (await startWatcher(root, { ...rec.options, ignoredDirs }, { subscribe: fake.subscribe, ignoreRefreshGapMs: 0 }))
        .stop,
    );
    await vi.waitFor(() => expect(ignoredDirs).toHaveBeenCalledTimes(1), { timeout: 500 });
    fake.push([{ type: "create", path: join(root, "a.ts") }]);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(ignoredDirs).toHaveBeenCalledTimes(1);
    fake.push(
      Array.from({ length: 100 }, (_, i) => ({ type: "create" as const, path: join(root, "dist", `f${i}.js`) })),
    );
    await vi.waitFor(() => expect(ignoredDirs).toHaveBeenCalledTimes(2), { timeout: 1000 });
  });

  it("네이티브 모드에서도 펼친 무시 폴더는 폴링으로 변경을 알림 (탐색기 갱신), 펼치지 않은 무시 폴더는 보지 않음", async () => {
    const root = await tempRoot();
    await mkdir(join(root, "dist"));
    await mkdir(join(root, "out"));
    const rec = recorder();
    const fake = recordingSubscribe();
    const dirs = [p(""), p("dist")];
    const handle = await startWatcher(
      root,
      { ...rec.options, pollTargets: () => ({ dirs, files: [] }), ignoredDirs: async () => [p("dist"), p("out")] },
      { subscribe: fake.subscribe, pollIntervalMs: 100 },
    );
    stops.push(handle.stop);
    await vi.waitFor(() => expect(fake.subscriptions).toHaveLength(2), { timeout: 500 });
    await handle.track(p("dist"));
    await writeFile(join(root, "dist", "bundle.js"), "x");
    await writeFile(join(root, "out", "hidden.js"), "x");
    await vi.waitFor(() => expect(rec.changes).toContainEqual({ type: "create", path: "dist/bundle.js" }), {
      timeout: 1000,
    });
    expect(rec.changes.map((change) => change.path)).not.toContain("out/hidden.js");
    expect(rec.modes).toEqual(["native"]);
  });

  it("실제 감시: 중첩 node_modules 안 변경은 알리지 않음", async (ctx) => {
    const root = await tempRoot();
    await mkdir(join(root, "web", "node_modules", "pkg"), { recursive: true });
    const rec = recorder();
    stops.push((await startWatcher(root, rec.options)).stop);
    // FSEvents가 막힌 기기(폴링)에서는 해당 없음
    rec.modes.at(-1) !== "native" && ctx.skip();
    await writeFile(join(root, "web", "node_modules", "pkg", "i.js"), "x");
    await writeFile(join(root, "web", "seen.ts"), "x");
    await vi.waitFor(() => expect(rec.changes).toContainEqual({ type: "create", path: "web/seen.ts" }), {
      timeout: 1000,
    });
    expect(rec.changes.map((change) => change.path)).not.toContain("web/node_modules/pkg/i.js");
  });

  it.each(DROP_MESSAGES)(
    "이벤트 유실(%s)은 폴링으로 바꾸지 않고 전체 다시 확인을 알림, 이후 이벤트도 계속 받음",
    async (message) => {
      const root = await tempRoot();
      const rec = recorder();
      const fake = recordingSubscribe();
      stops.push((await startWatcher(root, rec.options, { subscribe: fake.subscribe })).stop);
      fake.fail(message);
      await vi.waitFor(() => expect(rec.rescans.count).toBe(1), { timeout: 500 });
      fake.push([{ type: "create", path: join(root, "after.ts") }]);
      await vi.waitFor(() => expect(rec.changes).toContainEqual({ type: "create", path: "after.ts" }), {
        timeout: 500,
      });
      expect(rec.modes).toEqual(["native"]);
      expect(fake.subscriptions.map((sub) => sub.active)).toEqual([true]);
    },
  );

  it("유실이 연달아 오면 전체 다시 확인은 1초 간격으로 묶음 (다시 확인이 또 폭주하지 않게)", async () => {
    const root = await tempRoot();
    const rec = recorder();
    const fake = recordingSubscribe();
    stops.push((await startWatcher(root, rec.options, { subscribe: fake.subscribe, rescanGapMs: 1000 })).stop);
    Array.from({ length: 20 }).forEach(() => fake.fail(DROP_MESSAGES[2] ?? ""));
    await vi.waitFor(() => expect(rec.rescans.count).toBe(1), { timeout: 500 });
    fake.fail(DROP_MESSAGES[0] ?? "");
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(rec.rescans.count).toBe(1);
    // 간격이 지나면 묶인 요청을 한 번 더 처리 (마지막 유실 뒤 상태도 반영)
    await vi.waitFor(() => expect(rec.rescans.count).toBe(2), { timeout: 1500 });
  });
});

// 저장소 + 워크트리 (워크트리의 .git은 gitdir: 파일)
const run = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=t@t", "-c", "user.name=tester", ...args], {
    cwd,
    encoding: "utf8",
  });

const makeWorktree = async (): Promise<{ readonly repo: string; readonly worktree: string }> => {
  const base = await tempRoot();
  const repo = join(base, "repo");
  const worktree = join(base, "wt");
  await mkdir(repo);
  await writeFile(join(repo, "a.txt"), "a\n");
  run(repo, "init", "-q", "-b", "main");
  run(repo, "add", ".");
  run(repo, "commit", "-qm", "init");
  run(repo, "worktree", "add", "-q", "-b", "ws", worktree);
  return { repo, worktree };
};

// 워크트리에서 git 명령 하나 실행 → 기대한 git 변경이 오는지 (앞 명령의 늦은 이벤트와 섞이지 않게 잠시 조용해질 때까지 기다림)
const expectGitChange = async (
  rec: ReturnType<typeof recorder>,
  action: () => unknown,
  expected: Partial<GitChange>,
  timeout: number,
): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 300));
  const before = rec.git.changes.length;
  action();
  await vi.waitFor(() => expect(rec.git.changes.slice(before)).toContainEqual(expect.objectContaining(expected)), {
    timeout,
  });
};

describe("워크트리 git 폴더", () => {
  it("readGitLayout: 워크트리는 gitdir:·commondir을 따라가고, 일반 저장소·저장소 아님은 <루트>/.git", async () => {
    const { repo, worktree } = await makeWorktree();
    expect(await readGitLayout(worktree)).toEqual({
      gitDir: join(repo, ".git", "worktrees", "wt"),
      commonDir: join(repo, ".git"),
      linked: true,
    });
    expect(await readGitLayout(repo)).toEqual({
      gitDir: join(repo, ".git"),
      commonDir: join(repo, ".git"),
      linked: false,
    });
    const plain = await tempRoot();
    expect((await readGitLayout(plain)).linked).toBe(false);
  });

  it("gitPathOf: 자기 HEAD·index와 공용 refs만 가상 경로로, 다른 워크트리·objects는 null", () => {
    const layout: GitLayout = { gitDir: "/r/.git/worktrees/wt", commonDir: "/r/.git", linked: true };
    expect(gitPathOf(layout, "/r/.git/worktrees/wt/HEAD")).toBe(".git/HEAD");
    expect(gitPathOf(layout, "/r/.git/worktrees/wt/index")).toBe(".git/index");
    expect(gitPathOf(layout, "/r/.git/refs/heads/feat/x")).toBe(".git/refs/heads/feat/x");
    expect(gitPathOf(layout, "/r/.git/worktrees/other/HEAD")).toBeNull();
    expect(gitPathOf(layout, "/r/.git/worktrees/wt/index.lock")).toBeNull();
    expect(gitPathOf(layout, "/r/.git/objects/ab/cd")).toBeNull();
    expect(gitPathOf(layout, "/r/.git/HEAD")).toBeNull();
  });

  it("네이티브: 공용 git 폴더도 구독하고, 그 이벤트 중 자기 HEAD·index·refs만 git 변경으로 알린다", async () => {
    const { repo, worktree } = await makeWorktree();
    const rec = recorder();
    const dirs: string[] = [];
    const callbacks: Parameters<WatcherDeps["subscribe"]>[1][] = [];
    const subscribe: WatcherDeps["subscribe"] = async (dir, callback) => {
      dirs.push(dir);
      callbacks.push(callback);
      return { unsubscribe: async () => undefined };
    };
    stops.push((await startWatcher(worktree, rec.options, { subscribe })).stop);
    expect(dirs).toEqual([worktree, join(repo, ".git")]);
    const push = (path: string): void => void callbacks[1]?.(null, [{ type: "update", path }]);
    push(join(repo, ".git", "worktrees", "other", "index"));
    push(join(repo, ".git", "objects", "ab", "cd"));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(rec.git.changes).toEqual([]);
    push(join(repo, ".git", "worktrees", "wt", "index"));
    await vi.waitFor(() => expect(rec.git.changes).toEqual([{ head: false, index: true }]), { timeout: 500 });
    push(join(repo, ".git", "refs", "heads", "ws"));
    await vi.waitFor(() => expect(rec.git.changes.at(-1)).toEqual({ head: true, index: false }), { timeout: 500 });
    // git 폴더 이벤트는 파일 변경으로 새지 않음
    expect(rec.changes).toEqual([]);
  });

  it("실제 감시: 워크트리에서 stage·commit·switch하면 git 변경을 알린다 (네이티브든 폴링이든)", async () => {
    const { worktree } = await makeWorktree();
    const rec = recorder();
    stops.push((await startWatcher(worktree, rec.options, { pollIntervalMs: 100 })).stop);
    const timeout = rec.modes.at(-1) === "native" ? 1500 : 2500;
    await writeFile(join(worktree, "b.txt"), "b\n");
    await expectGitChange(rec, () => run(worktree, "add", "b.txt"), { index: true }, timeout);
    await expectGitChange(rec, () => run(worktree, "commit", "-qm", "b"), { head: true }, timeout);
    await expectGitChange(rec, () => run(worktree, "switch", "-q", "-c", "feat-next"), { head: true }, timeout);
  });

  it("폴링: 워크트리의 gitdir HEAD·index와 공용 refs/heads 변화를 git 변경으로 알린다", async () => {
    const { worktree } = await makeWorktree();
    const rec = recorder();
    stops.push((await startWatcher(worktree, rec.options, { subscribe: failingSync, pollIntervalMs: 100 })).stop);
    expect(rec.modes).toEqual(["polling"]);
    await writeFile(join(worktree, "b.txt"), "b\n");
    await expectGitChange(rec, () => run(worktree, "add", "b.txt"), { index: true }, 1500);
    await expectGitChange(rec, () => run(worktree, "commit", "-qm", "b"), { head: true }, 1500);
    await expectGitChange(rec, () => run(worktree, "switch", "-q", "-c", "feat-next"), { head: true }, 1500);
  });

  it("git 폴더 구독이 실패하면 폴링으로 전환", async () => {
    const { worktree } = await makeWorktree();
    const rec = recorder();
    const subscribe: WatcherDeps["subscribe"] = async (dir) =>
      dir === worktree ? { unsubscribe: async () => undefined } : Promise.reject(new Error("git 폴더 감시 실패"));
    stops.push((await startWatcher(worktree, rec.options, { subscribe })).stop);
    expect(rec.modes).toEqual(["polling"]);
  });
});
