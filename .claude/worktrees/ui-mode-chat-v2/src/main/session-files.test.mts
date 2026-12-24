import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  claudeProjectsDir,
  findSessionFile,
  moveSessionTo,
  projectDirNameOf,
  rewriteSessionCwd,
} from "./session-files.mts";

const ID = "1b2c3d4e-0000-4000-8000-000000000001";

describe("findSessionFile (목업 10-04)", () => {
  it("프로젝트 폴더 이름 규칙으로 찾고, 없으면 다른 프로젝트 폴더를 한 단계 훑음, 끝내 없으면 null", async () => {
    const projects = await mkdtemp(join(tmpdir(), "ade-projects-"));
    const cwd = "/Users/me/my.app";
    expect(projectDirNameOf(cwd)).toBe("-Users-me-my-app");
    expect(await findSessionFile(projects, cwd, ID)).toBeNull();
    await mkdir(join(projects, "moved-project"), { recursive: true });
    await writeFile(join(projects, "moved-project", `${ID}.jsonl`), "{}\n");
    expect(await findSessionFile(projects, cwd, ID)).toBe(join(projects, "moved-project", `${ID}.jsonl`));
    await mkdir(join(projects, "-Users-me-my-app"), { recursive: true });
    await writeFile(join(projects, "-Users-me-my-app", `${ID}.jsonl`), "{}\n");
    expect(await findSessionFile(projects, cwd, ID)).toBe(join(projects, "-Users-me-my-app", `${ID}.jsonl`));
  });

  it("설정 폴더는 CLAUDE_CONFIG_DIR 우선", () => {
    expect(claudeProjectsDir({ CLAUDE_CONFIG_DIR: "/tmp/cfg" })).toBe("/tmp/cfg/projects");
  });
});

describe("rewriteSessionCwd", () => {
  it("cwd 값만 바꿈", () => {
    const text = ['{"cwd":"/a/b","x":"/a/b"}', '{"type":"x","cwd":"/a/b"}'].join("\n");
    expect(rewriteSessionCwd(text, "/a/b", "/w/c")).toBe(
      ['{"cwd":"/w/c","x":"/a/b"}', '{"type":"x","cwd":"/w/c"}'].join("\n"),
    );
  });
});

describe("moveSessionTo", () => {
  it("새 작업 폴더의 프로젝트로 옮김", async () => {
    const { readFile, access } = await import("node:fs/promises");
    const projects = await mkdtemp(join(tmpdir(), "ade-proj-"));
    await mkdir(join(projects, "-r"), { recursive: true });
    await writeFile(join(projects, "-r", "s1.jsonl"), '{"cwd":"/r"}\n');
    expect(await moveSessionTo(projects, "/r", "s1", "/w/x")).toBe(true);
    expect(await readFile(join(projects, "-w-x", "s1.jsonl"), "utf8")).toBe('{"cwd":"/w/x"}\n');
    expect(
      await access(join(projects, "-r", "s1.jsonl")).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  });
});
