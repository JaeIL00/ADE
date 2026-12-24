import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gitCompare } from "./compare.mts";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });

describe("gitCompare", () => {
  it("기준과의 공통 조상 이후 커밋된 변경만 (작업 중 파일은 빼고)", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-cmp-"));
    git(root, "init", "-q", "-b", "main");
    await writeFile(join(root, "a.ts"), "1\n");
    git(root, "add", ".");
    git(root, "commit", "-qm", "init");
    git(root, "switch", "-q", "-c", "claude/x");
    await writeFile(join(root, "a.ts"), "1\n2\n");
    await writeFile(join(root, "b.ts"), "b\n");
    git(root, "add", ".");
    git(root, "commit", "-qm", "x");
    await writeFile(join(root, "dirty.ts"), "작업 중\n");
    const result = await gitCompare(root, "main");
    expect(result.ok && { commits: result.value.commits, files: result.value.files }).toEqual({
      commits: 1,
      files: [
        { path: "a.ts", change: "modified", added: 1, deleted: 0, binary: false },
        { path: "b.ts", change: "added", added: 1, deleted: 0, binary: false },
      ],
    });
  });

  it("공통 조상이 없으면 오류", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-cmp-"));
    git(root, "init", "-q", "-b", "main");
    await writeFile(join(root, "a.ts"), "1\n");
    git(root, "add", ".");
    git(root, "commit", "-qm", "init");
    expect((await gitCompare(root, "nope")).ok).toBe(false);
  });
});
