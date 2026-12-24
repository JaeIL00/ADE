import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gitShipInfo, parseLeftRight } from "./ship.mts";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });

// 원격 main 하나 + 작업 브랜치
const setup = async (): Promise<{ readonly base: string; readonly root: string }> => {
  const base = await mkdtemp(join(tmpdir(), "ade-ship-"));
  const root = join(base, "work");
  git(base, "init", "-q", "--bare", "-b", "main", join(base, "remote.git"));
  await mkdir(root);
  git(root, "init", "-q", "-b", "main");
  await writeFile(join(root, "a.ts"), "a\n");
  git(root, "add", ".");
  git(root, "commit", "-qm", "init");
  git(root, "remote", "add", "origin", join(base, "remote.git"));
  git(root, "push", "-q", "-u", "origin", "main");
  return { base, root };
};

describe("parseLeftRight", () => {
  it("뒤짐·앞섬", () => {
    expect(parseLeftRight("3\t2\n")).toEqual({ behind: 3, ahead: 2 });
    expect(parseLeftRight("")).toBeNull();
  });
});

describe("gitShipInfo", () => {
  it("원격 기본 브랜치 대비 앞선 커밋 수", async () => {
    const { root } = await setup();
    git(root, "switch", "-q", "-c", "claude/x");
    await writeFile(join(root, "b.ts"), "b\n");
    git(root, "add", ".");
    git(root, "commit", "-qm", "b");
    await writeFile(join(root, "c.ts"), "c\n");
    git(root, "add", ".");
    git(root, "commit", "-qm", "c");
    expect(await gitShipInfo(root, null)).toEqual({
      ok: true,
      value: { base: "main", commitsAhead: 2, behindBase: 0, changed: ["b.ts", "c.ts"] },
    });
  });

  it("기준이 앞서 가면 behindBase", async () => {
    const { root } = await setup();
    git(root, "switch", "-q", "-c", "claude/y");
    git(root, "switch", "-q", "main");
    await writeFile(join(root, "m.ts"), "m\n");
    git(root, "add", ".");
    git(root, "commit", "-qm", "m");
    git(root, "push", "-q");
    git(root, "switch", "-q", "claude/y");
    expect(await gitShipInfo(root, "main")).toEqual({
      ok: true,
      value: { base: "main", commitsAhead: 0, behindBase: 1, changed: [] },
    });
  });

  it("없는 기준이면 base null", async () => {
    const { root } = await setup();
    expect(await gitShipInfo(root, "nope")).toEqual({
      ok: true,
      value: { base: null, commitsAhead: 0, behindBase: 0, changed: [] },
    });
  });
});
