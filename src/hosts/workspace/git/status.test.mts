import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gitStatus } from "./status.mts";

// fsmonitor를 끈 git (테스트 준비용)
const git = (cwd: string, ...args: string[]): void =>
  void execFileSync("git", ["-c", "core.fsmonitor=false", ...args], { cwd });

describe("gitStatus (임시 저장소 통합)", () => {
  it("한글·따옴표·개행 파일명을 원래 이름으로 돌려준다 (RF4)", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-git-"));
    git(root, "init", "-q", "-b", "main");
    const names = ["한글 파일.ts", 'a"b.ts', "new\nline.ts"];
    await Promise.all(names.map((name) => writeFile(join(root, name), "x")));
    const result = await gitStatus(root);
    const paths = result.ok && "files" in result.value ? result.value.files.map((file) => file.path) : [];
    expect(paths.toSorted()).toEqual(names.toSorted());
  });

  it("untracked 폴더 안의 파일도 개별 경로로 나온다", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-git-"));
    git(root, "init", "-q", "-b", "main");
    execFileSync("mkdir", ["-p", join(root, "src", "deep")]);
    await writeFile(join(root, "src", "deep", "a.ts"), "x");
    const result = await gitStatus(root);
    expect(result.ok && "files" in result.value && result.value.files.map((file) => file.path)).toEqual([
      "src/deep/a.ts",
    ]);
  });

  it("원격이 하나도 없으면 noRemote, 원격을 더하면 생략", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-git-"));
    git(root, "init", "-q", "-b", "main");
    const before = await gitStatus(root);
    expect(before.ok && "branch" in before.value && before.value.noRemote).toBe(true);
    git(root, "remote", "add", "origin", "https://example.com/x.git");
    const after = await gitStatus(root);
    expect(after.ok && "branch" in after.value && "noRemote" in after.value).toBe(false);
  });

  it("git 저장소가 아니면 notRepo", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-nogit-"));
    expect(await gitStatus(root)).toEqual({ ok: true, value: { notRepo: true } });
  });
});
