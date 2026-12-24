import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  branchDelete,
  branchExists,
  classifyWorktreeError,
  hasCommits,
  mainCheckoutOf,
  parseWorktreeList,
  worktreeAdd,
  worktreeList,
  worktreeLoss,
  worktreePrune,
  worktreeRemove,
} from "./worktree.mts";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });

const setup = async (): Promise<{ readonly base: string; readonly repo: string }> => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "ade-wt-")));
  const repo = join(base, "repo");
  await mkdir(repo);
  git(repo, "init", "-q", "-b", "main");
  await writeFile(join(repo, "a.ts"), "a\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "init");
  return { base, repo };
};

describe("parseWorktreeList", () => {
  it("항목·브랜치·detached·prunable", () => {
    const out = [
      "worktree /r",
      "HEAD abc",
      "branch refs/heads/main",
      "",
      "worktree /w/x",
      "HEAD def",
      "detached",
      "prunable gitdir file points to non-existent location",
      "",
    ].join("\n");
    expect(parseWorktreeList(out)).toEqual([
      { path: "/r", head: "abc", branch: "main", bare: false, prunable: false, locked: false },
      { path: "/w/x", head: "def", branch: null, bare: false, prunable: true, locked: false },
    ]);
  });
});

describe("classifyWorktreeError", () => {
  it("이미 체크아웃된 브랜치 (E3)", () => {
    expect(classifyWorktreeError("fatal: 'x' is already checked out at '/w/readme'")).toMatchObject({
      kind: "branchInUse",
      usedBy: "/w/readme",
    });
    expect(classifyWorktreeError("fatal: 'x' is already used by worktree at '/w/y'").usedBy).toBe("/w/y");
  });

  it("폴더가 이미 있음 (E5)", () => {
    expect(classifyWorktreeError("fatal: '/w/x' already exists").kind).toBe("pathExists");
  });
});

describe("worktree 명령 (임시 저장소)", () => {
  it("만들기 → 목록 → 잃는 것 → 제거 → 브랜치 삭제", async () => {
    const { base, repo } = await setup();
    const path = join(base, "wt", "fix");
    expect(await hasCommits(repo)).toBe(true);
    expect((await worktreeAdd(repo, path, "claude/fix", true, "main")).ok).toBe(true);
    expect(await branchExists(repo, "claude/fix")).toBe(true);
    expect((await worktreeList(repo)).map((entry) => entry.branch)).toEqual(["main", "claude/fix"]);
    expect(await mainCheckoutOf(path)).toBe(repo);

    await writeFile(join(path, "b.ts"), "b\n");
    git(path, "add", ".");
    git(path, "commit", "-qm", "b");
    await writeFile(join(path, "c.ts"), "c\n");
    expect(await worktreeLoss(path, "main")).toEqual({ uncommitted: 1, unpushed: 1 });

    expect((await worktreeRemove(repo, path, false)).ok).toBe(false);
    expect((await worktreeRemove(repo, path, true)).ok).toBe(true);
    expect((await branchDelete(repo, "claude/fix")).ok).toBe(true);
    expect(await branchExists(repo, "claude/fix")).toBe(false);
  });

  it("다른 worktree가 쓰는 브랜치면 branchInUse (E3)", async () => {
    const { base, repo } = await setup();
    await worktreeAdd(repo, join(base, "one"), "claude/x", true, "main");
    const second = await worktreeAdd(repo, join(base, "two"), "claude/x", false, "main");
    expect(second.ok ? null : second.error.kind).toBe("branchInUse");
  });

  it("있는 브랜치로 만들기, 밖에서 지운 폴더는 prune", async () => {
    const { base, repo } = await setup();
    git(repo, "branch", "feat/y");
    const path = join(base, "y");
    expect((await worktreeAdd(repo, path, "feat/y", false, "main")).ok).toBe(true);
    execFileSync("rm", ["-rf", path]);
    expect((await worktreeList(repo)).find((entry) => entry.path === path)?.prunable).toBe(true);
    await worktreePrune(repo);
    expect((await worktreeList(repo)).map((entry) => entry.path)).toEqual([repo]);
  });

  it("빈 저장소는 커밋 없음 (E2)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ade-empty-"));
    git(dir, "init", "-q");
    expect(await hasCommits(dir)).toBe(false);
  });
});
