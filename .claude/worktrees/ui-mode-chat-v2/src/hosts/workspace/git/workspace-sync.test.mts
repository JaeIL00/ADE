import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { carryChanges, mergeIntoBase, mergePreview, syncWithBase } from "./workspace-sync.mts";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });

const setup = async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "ade-sync-")));
  const repo = join(base, "repo");
  const wt = join(base, "wt");
  await mkdir(repo);
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "t@t");
  git(repo, "config", "user.name", "t");
  await writeFile(join(repo, "a.ts"), "1\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "init");
  git(repo, "worktree", "add", "-q", "-b", "claude/x", wt);
  return { repo, wt };
};

describe("syncWithBase", () => {
  it("기준의 새 커밋을 merge", async () => {
    const { repo, wt } = await setup();
    await writeFile(join(repo, "b.ts"), "b\n");
    git(repo, "add", ".");
    git(repo, "commit", "-qm", "b");
    expect(await syncWithBase(wt, "main", "merge")).toEqual({ ok: true, value: { conflict: false, files: [] } });
  });

  it("같은 줄을 고치면 충돌 파일", async () => {
    const { repo, wt } = await setup();
    await writeFile(join(repo, "a.ts"), "main\n");
    git(repo, "commit", "-qam", "m");
    await writeFile(join(wt, "a.ts"), "wt\n");
    git(wt, "commit", "-qam", "w");
    expect(await syncWithBase(wt, "main", "merge")).toEqual({ ok: true, value: { conflict: true, files: ["a.ts"] } });
  });

  it("커밋 안 한 변경이 있으면 막음", async () => {
    const { wt } = await setup();
    await writeFile(join(wt, "a.ts"), "dirty\n");
    expect((await syncWithBase(wt, "main", "merge")).ok).toBe(false);
  });
});

describe("mergePreview · mergeIntoBase", () => {
  it("메인 체크아웃이 기준이고 깨끗하면 커밋·파일 수 → --no-ff 병합", async () => {
    const { repo, wt } = await setup();
    await writeFile(join(wt, "c.ts"), "c\n");
    git(wt, "add", ".");
    git(wt, "commit", "-qm", "c");
    expect(await mergePreview(repo, "claude/x", "main")).toEqual({
      ok: true,
      value: { base: "main", commits: 1, files: 1 },
    });
    expect((await mergeIntoBase(repo, "claude/x", "no-ff")).ok).toBe(true);
    expect(git(repo, "log", "--oneline", "-1")).toMatch(/Merge branch 'claude\/x'/);
  });

  it("메인 체크아웃이 다른 브랜치면 막음", async () => {
    const { repo } = await setup();
    git(repo, "switch", "-q", "-c", "other");
    const result = await mergePreview(repo, "claude/x", "main");
    expect(result.ok ? null : result.error).toMatch(/main로 전환한 뒤/);
  });
});

describe("carryChanges", () => {
  it("추적 파일 변경은 stash로, 추적 안 된 파일은 복사 (원본은 그대로)", async () => {
    const { repo, wt } = await setup();
    await writeFile(join(repo, "a.ts"), "changed\n");
    await writeFile(join(repo, "new.ts"), "new\n");
    const result = await carryChanges(repo, wt, async (from, to) => {
      const { copyFile } = await import("node:fs/promises");
      await copyFile(from, to);
    });
    expect(result).toEqual({ ok: true, value: 2 });
    const { readFile } = await import("node:fs/promises");
    expect(await readFile(join(wt, "a.ts"), "utf8")).toBe("changed\n");
    expect(await readFile(join(wt, "new.ts"), "utf8")).toBe("new\n");
    expect(await readFile(join(repo, "a.ts"), "utf8")).toBe("changed\n");
    expect(git(repo, "stash", "list")).toBe("");
  });

  it("변경이 없으면 0", async () => {
    const { repo, wt } = await setup();
    expect(await carryChanges(repo, wt, async () => undefined)).toEqual({ ok: true, value: 0 });
  });
});
