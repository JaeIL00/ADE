import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gitTaskState } from "./task-state.mts";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });

const setup = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "ade-task-"));
  git(root, "init", "-q", "-b", "main");
  await writeFile(join(root, "package.json"), JSON.stringify({ scripts: { test: "vitest" } }));
  await writeFile(join(root, "a.ts"), "a\n");
  git(root, "add", ".");
  git(root, "commit", "-qm", "init");
  git(root, "switch", "-q", "-c", "claude/x");
  return root;
};

const stateOf = async (root: string) => {
  const result = await gitTaskState(root, "main");
  if (!result.ok) throw new Error("실패");
  return result.value;
};

describe("gitTaskState", () => {
  it("커밋 전 변경·새 파일도 바뀐 파일로, 트리 지문은 내용이 바뀔 때만 바뀜", async () => {
    const root = await setup();
    const clean = await stateOf(root);
    expect(clean).toMatchObject({
      changed: [],
      uncommitted: false,
      scriptsChanged: false,
      scripts: ["test"],
      hasRemote: false,
    });
    await writeFile(join(root, "a.ts"), "a2\n");
    await writeFile(join(root, "b.ts"), "b\n");
    const dirty = await stateOf(root);
    expect([...dirty.changed].sort()).toEqual(["a.ts", "b.ts"]);
    expect(dirty.uncommitted).toBe(true);
    expect(dirty.tree).not.toBe(clean.tree);
    // 같은 내용이면 같은 지문 (커밋해도 그대로)
    expect((await stateOf(root)).tree).toBe(dirty.tree);
    git(root, "add", ".");
    git(root, "commit", "-qm", "c");
    expect((await stateOf(root)).tree).toBe(dirty.tree);
    // 진짜 인덱스는 건드리지 않음
    await writeFile(join(root, "c.ts"), "c\n");
    await stateOf(root);
    expect(git(root, "status", "--porcelain")).toBe("?? c.ts\n");
  });

  it("scripts가 바뀌면 표시", async () => {
    const root = await setup();
    await writeFile(join(root, "package.json"), JSON.stringify({ scripts: { test: "vitest --passWithNoTests" } }));
    expect((await stateOf(root)).scriptsChanged).toBe(true);
  });
});
