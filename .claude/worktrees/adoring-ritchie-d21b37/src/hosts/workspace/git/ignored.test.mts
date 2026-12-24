import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { listIgnoredDirs, parseIgnoredDirs } from "./ignored.mts";

const git = (cwd: string, ...args: string[]): void =>
  void execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=t@t", "-c", "user.name=t", ...args], {
    cwd,
  });

describe("parseIgnoredDirs", () => {
  it("무시된 폴더(!! …/)만 꺼내고 파일·untracked는 뺌", () => {
    expect(parseIgnoredDirs("?? src.txt\0!! dist/\0!! build/junk.txt\0!! a/node_modules/\0")).toEqual([
      "dist",
      "a/node_modules",
    ]);
  });
});

describe("listIgnoredDirs (임시 저장소 통합)", () => {
  it("폴더 자신이 무시 규칙에 맞는 것만: 무시된 것만 든 상위 폴더·추적 파일이 든 폴더는 제외", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-ignored-"));
    git(root, "init", "-q", "-b", "main");
    await writeFile(join(root, ".gitignore"), "node_modules\ndist/\nbuild/\n");
    await mkdir(join(root, "a", "node_modules", "p"), { recursive: true });
    await writeFile(join(root, "a", "node_modules", "p", "x.js"), "x");
    await mkdir(join(root, "dist"));
    await writeFile(join(root, "dist", "out.js"), "x");
    await mkdir(join(root, "build", "keep"), { recursive: true });
    await writeFile(join(root, "build", "keep", "tracked.txt"), "x");
    await writeFile(join(root, "build", "junk.txt"), "x");
    git(root, "add", ".gitignore");
    git(root, "add", "-f", "build/keep/tracked.txt");
    git(root, "commit", "-qm", "init");
    expect([...(await listIgnoredDirs(root))].sort()).toEqual(["a/node_modules", "dist"]);
  });

  it("저장소가 아니면 빈 목록", async () => {
    expect(await listIgnoredDirs(await mkdtemp(join(tmpdir(), "ade-ignored-none-")))).toEqual([]);
  });
});
