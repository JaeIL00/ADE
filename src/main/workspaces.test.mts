import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { WorkspaceRecord } from "#shared/domain/workspace.mts";
import type { WorktreeEntry } from "../hosts/workspace/git/worktree.mts";
import * as worktree from "../hosts/workspace/git/worktree.mts";
import { createWorkspaceStore } from "./store.mts";
import { type CreateInput, createWorkspaceRegistry, defaultRegistryGit, reconcile } from "./workspaces.mts";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });

const setup = async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "ade-reg-")));
  const repo = join(base, "my-app");
  await mkdir(repo);
  git(repo, "init", "-q", "-b", "main");
  await writeFile(join(repo, ".gitignore"), ".env*\n");
  await writeFile(join(repo, ".env.local"), "SECRET=1\n");
  await writeFile(join(repo, "a.ts"), "a\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "init");
  const store = await createWorkspaceStore({ file: join(base, "workspaces.json") });
  const ids = { n: 0 };
  const registry = createWorkspaceRegistry({
    store,
    home: join(base, "home"),
    now: () => 100,
    newId: () => `w${++ids.n}`,
  });
  return { base, repo, store, registry };
};

const input = (patch: Partial<CreateInput> = {}): CreateInput => ({
  prompt: "토큰 고치기",
  name: "fix-token",
  branch: "claude/fix-token",
  base: "main",
  fetch: false,
  copyFiles: [".env*"],
  setupScript: null,
  ...patch,
});

describe("저장소 설정 (목업 12-E)", () => {
  it("updateSettings는 최상위 키만 바꾸고, 모르는 키·잘못된 값은 거부", async () => {
    const { repo, registry } = await setup();
    const saved = await registry.updateSettings(repo, { protectedBranches: ["develop"] });
    expect(saved.ok && saved.value.protectedBranches).toEqual(["develop"]);
    expect(registry.settingsOf(repo).branchPrefix).toBe("claude/");
    expect((await registry.updateSettings(repo, { reviewSkills: [] })).ok).toBe(false);
    expect((await registry.updateSettings(repo, { nope: 1 } as never)).ok).toBe(false);
    expect(registry.settingsOf(repo).protectedBranches).toEqual(["develop"]);
  });

  it("seedSettings는 설정이 없는 저장소만 옛 전역 값으로 채움", async () => {
    const { repo, registry } = await setup();
    await registry.updateSettings(repo, { protectedBranches: ["mine"] });
    const seeded = await registry.seedSettings({ protectedBranches: ["develop"], commit: { coAuthor: true } }, [
      repo,
      "/other",
    ]);
    expect(seeded).toEqual(["/other"]);
    expect(registry.settingsOf(repo).protectedBranches).toEqual(["mine"]);
    expect(registry.settingsOf("/other")).toMatchObject({
      protectedBranches: ["develop"],
      commit: { coAuthor: true, rules: "[타입] 한국어 제목" },
    });
  });

  it("setBase는 브랜치 이름이 맞을 때만 기준을 바꿈", async () => {
    const { repo, registry } = await setup();
    const created = await registry.create(repo, input(), () => undefined);
    const id = created.ok ? created.value.id : "";
    expect(await registry.setBase(repo, id, "develop")).toBe(true);
    expect(await registry.setBase(repo, id, "bad name")).toBe(false);
    expect(registry.recordOf(repo, id)?.base).toBe("develop");
  });
});

describe("createWorkspaceRegistry", () => {
  it("만들기 → 목록(저장소 폴더 먼저) → 파일 복사 → 보관 → 다시 열기 → 삭제", async () => {
    const { repo, registry, base } = await setup();
    const steps: string[] = [];
    const created = await registry.create(repo, input(), (step, status) => steps.push(`${step}:${status}`));
    expect(created.ok).toBe(true);
    const record = created.ok ? created.value : (null as never);
    expect(record.path).toMatch(/\/home\/\.claude-ade\/worktrees\/my-app-[0-9a-f]{6}\/fix-token$/);
    expect(steps).toEqual([
      "branch:running",
      "branch:done",
      "folder:running",
      "folder:done",
      "copy:running",
      "copy:done",
    ]);
    expect(await readFile(join(record.path, ".env.local"), "utf8")).toBe("SECRET=1\n");

    const listed = await registry.list(repo);
    expect(listed.map((item) => [item.id, item.isPrimary, item.color])).toEqual([
      ["main", true, 1],
      ["w1", false, 2],
    ]);
    expect(registry.settingsOf(repo).copyFiles).toEqual([".env*"]);

    expect(await registry.loss(repo, "w1")).toEqual({ uncommitted: 0, unpushed: 0 });
    expect((await registry.archive(repo, "w1", false, "PR #42 · 토큰 갱신 수정")).ok).toBe(true);
    // 보관됨 목록에서 무슨 작업이었는지 보이게 PR 제목을 남김
    expect((await registry.list(repo)).find((item) => item.id === "w1")).toMatchObject({
      archived: true,
      summary: "PR #42 · 토큰 갱신 수정",
    });

    expect((await registry.restore(repo, "w1")).ok).toBe(true);
    expect((await registry.remove(repo, "w1")).ok).toBe(true);
    // 삭제해도 대화 기록은 보관됨 목록에 (다시 열 수는 없음)
    expect((await registry.list(repo)).map((item) => [item.id, item.archived, item.deleted])).toEqual([
      ["main", false, false],
      ["w1", true, true],
    ]);
    expect(git(repo, "branch", "--list", "claude/fix-token")).toBe("");
    void base;
  });

  it("git이 지우는 사이 폴더에 파일이 다시 생겨도 삭제를 마침", async () => {
    const { base, repo, store } = await setup();
    const registry = createWorkspaceRegistry({
      store,
      home: join(base, "home"),
      now: () => 100,
      newId: () => "w1",
      git: {
        ...defaultRegistryGit,
        // 실제 git이 등록을 지운 뒤 Finder가 .DS_Store를 다시 만든 상황
        remove: async (repoPath, path, force) => {
          await worktree.worktreeRemove(repoPath, path, force);
          await mkdir(path, { recursive: true });
          await writeFile(join(path, ".DS_Store"), "x");
          return {
            ok: false,
            error: { kind: "failed", message: `error: failed to delete '${path}': Directory not empty` },
          };
        },
      },
    });
    const created = await registry.create(repo, input(), () => undefined);
    const record = created.ok ? created.value : (null as never);
    expect((await registry.remove(repo, record.id)).ok).toBe(true);
    expect(git(repo, "branch", "--list", "claude/fix-token")).toBe("");
  });

  it("앞선 삭제가 중간에 실패해 git이 잊은 폴더만 남아도 다시 삭제하면 지움", async () => {
    const { repo, registry } = await setup();
    const created = await registry.create(repo, input(), () => undefined);
    const record = created.ok ? created.value : (null as never);
    git(repo, "worktree", "remove", "--force", record.path);
    await mkdir(join(record.path, ".omc"), { recursive: true });
    expect((await registry.remove(repo, record.id)).ok).toBe(true);
    expect(git(repo, "branch", "--list", "claude/fix-token")).toBe("");
  });

  it("이름이 겹치면 -2 (E5)", async () => {
    const { repo, registry } = await setup();
    await registry.create(repo, input(), () => undefined);
    const second = await registry.create(repo, input({ branch: "claude/other" }), () => undefined);
    expect(second.ok && second.value.name).toBe("fix-token-2");
  });

  it("저장소 폴더가 쓰는 브랜치면 branchInUse → main (E3)", async () => {
    const { repo, registry } = await setup();
    const result = await registry.create(repo, input({ branch: "main" }), () => undefined);
    expect(result.ok ? null : result.error).toMatchObject({ kind: "branchInUse", usedBy: "main" });
  });

  it("잘못된 브랜치 이름은 거부", async () => {
    const { repo, registry } = await setup();
    expect((await registry.create(repo, input({ branch: "-x" }), () => undefined)).ok).toBe(false);
  });

  it("작업 공간 안에서 브랜치를 바꾸면 이름도 바뀌고, 삭제해도 브랜치는 남김", async () => {
    const { repo, registry } = await setup();
    const created = await registry.create(repo, input(), () => undefined);
    const record = created.ok ? created.value : (null as never);
    git(record.path, "switch", "-q", "-c", "claude/new-name");
    expect((await registry.list(repo)).find((item) => item.id === record.id)).toMatchObject({
      name: "new-name",
      branch: "claude/new-name",
      branchSwitched: true,
    });
    expect((await registry.remove(repo, record.id)).ok).toBe(true);
    expect(git(repo, "branch", "--list", "claude/fix-token", "claude/new-name")).toContain("claude/new-name");
    expect(git(repo, "branch", "--list", "claude/fix-token")).toContain("claude/fix-token");
  });

  it("밖에서 만든 worktree는 외부 작업 공간으로 (E4)", async () => {
    const { repo, registry, base } = await setup();
    git(repo, "worktree", "add", "-q", "-b", "feat/outside", join(base, "outside"));
    const listed = await registry.list(repo);
    expect(listed.at(-1)).toMatchObject({ name: "outside", external: true, branch: "feat/outside" });
  });

  it("만드는 중에 목록을 읽어도 그 폴더를 외부 작업 공간으로 겹쳐 넣지 않음", async () => {
    const { repo, store, base } = await setup();
    // git worktree add 뒤(파일 복사 중)에 다른 화면이 목록을 새로 읽고 끝까지 저장함
    const registry: ReturnType<typeof createWorkspaceRegistry> = createWorkspaceRegistry({
      store,
      home: join(base, "home"),
      fs: { exists: async () => true, copyMatches: async () => (await registry.list(repo), 0) },
    });
    const created = await registry.create(repo, input(), () => undefined);
    await registry.list(repo);
    const path = created.ok ? created.value.path : "";
    const records = store.get().repos[repo] ?? [];
    expect(records.filter((record) => record.path === path)).toMatchObject([{ external: false }]);
  });
});

describe("reconcile", () => {
  const record = (patch: Partial<WorkspaceRecord>): WorkspaceRecord => ({
    id: "a",
    name: "a",
    path: "/w/a",
    branch: "a",
    originBranch: null,
    base: null,
    color: 1,
    createdAt: 0,
    archived: false,
    archivedAt: null,
    deleted: false,
    external: false,
    order: 1,
    lastEnteredAt: null,
    firstPrompt: null,
    note: null,
    summary: null,
    ...patch,
  });

  it("목록에 없는 폴더는 missing, 보관된 것은 제외", () => {
    const result = reconcile("/r", [record({}), record({ id: "b", path: "/w/b", archived: true })], [], 0, () => "x");
    expect([...result.missing]).toEqual(["a"]);
  });

  const entry = (branch: string | null): WorktreeEntry => ({
    path: "/w/a",
    head: "abc",
    branch,
    bare: false,
    prunable: false,
    locked: false,
  });

  it("작업 공간 안에서 브랜치를 바꾸면 브랜치·이름(끝 부분)을 따라감, 처음 브랜치는 남김", () => {
    const result = reconcile("/r", [record({})], [entry("claude/other")], 0, () => "x");
    expect(result.records[0]).toMatchObject({ name: "other", branch: "claude/other", originBranch: "a" });
    const again = reconcile("/r", result.records, [entry("claude/third")], 0, () => "x");
    expect(again.records[0]).toMatchObject({ name: "third", branch: "claude/third", originBranch: "a" });
  });

  it("detached거나 브랜치가 같으면 기록을 그대로 (같은 배열)", () => {
    const records = [record({})];
    expect(reconcile("/r", records, [entry(null)], 0, () => "x").records).toBe(records);
    expect(reconcile("/r", records, [entry("a")], 0, () => "x").records).toBe(records);
  });

  it("저장소 폴더 작업 공간: 이름은 지금 브랜치, 색은 첫 색, 맨 위 고정 — 순서는 워크트리끼리만", async () => {
    const { repo, registry } = await setup();
    await registry.create(repo, input(), () => undefined);
    await registry.create(repo, input({ name: "second", branch: "claude/second" }), () => undefined);
    const listed = await registry.list(repo);
    expect(listed.map((item) => [item.id, item.name, item.color])).toEqual([
      ["main", "main", 1],
      ["w1", "fix-token", 2],
      ["w2", "second", 3],
    ]);
    await registry.reorder(repo, ["w2", "main", "w1"]);
    expect((await registry.list(repo)).map((item) => item.id)).toEqual(["main", "w2", "w1"]);
  });

  it("첫 요청: 비었을 때만 기록, 저장소 폴더는 브랜치별 (v0.4)", async () => {
    const { repo, registry } = await setup();
    await registry.create(repo, input({ prompt: null }), () => undefined);
    expect(await registry.noteFirstPrompt(repo, "w1", "claude/fix-token", "토큰 만료 고치기")).toBe(true);
    expect(await registry.noteFirstPrompt(repo, "w1", "claude/fix-token", "다른 것")).toBe(false);
    expect(await registry.noteFirstPrompt(repo, "main", "main", "로그인 폼")).toBe(true);
    expect(await registry.noteFirstPrompt(repo, "main", "main", "다른 것")).toBe(false);
    expect(await registry.noteFirstPrompt(repo, "main", null, "detached")).toBe(false);
    const listed = await registry.list(repo);
    expect(listed.map((item) => [item.id, item.firstPrompt])).toEqual([
      ["main", "로그인 폼"],
      ["w1", "토큰 만료 고치기"],
    ]);
  });

  it("메모: 공백만이면 지움, 저장소 폴더는 브랜치별", async () => {
    const { repo, registry, store } = await setup();
    await registry.create(repo, input(), () => undefined);
    await registry.setNote(repo, "w1", "claude/fix-token", "  API 확정 전까지 보류  ");
    await registry.setNote(repo, "main", "main", "릴리스 브랜치 대기");
    await registry.setNote(repo, "main", null, "detached는 무시");
    expect((await registry.list(repo)).map((item) => [item.id, item.note])).toEqual([
      ["main", "릴리스 브랜치 대기"],
      ["w1", "API 확정 전까지 보류"],
    ]);
    await registry.setNote(repo, "w1", "claude/fix-token", "   ");
    await registry.setNote(repo, "main", "main", "");
    expect((await registry.list(repo)).map((item) => item.note)).toEqual([null, null]);
    expect(store.get().branchNotes[repo]).toEqual({});
  });
});
