import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { appendMemoryFile, projectMemoryTracked } from "./memory.mts";

describe("CLAUDE.md에 규칙 추가 (목업 14-11)", () => {
  it("프로젝트 파일은 끝에 붙이고 편집기로 열 경로를, 사용자 파일은 없으면 만듦", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-memory-"));
    const config = await mkdtemp(join(tmpdir(), "ade-memory-config-"));
    await writeFile(join(root, "CLAUDE.md"), "# 규칙\n- 기존");
    const project = await appendMemoryFile(root, config, "project", "API 응답은 Result로");
    expect(project.ok && project.value).toEqual({ path: "CLAUDE.md", projectPath: "CLAUDE.md" });
    expect(await readFile(join(root, "CLAUDE.md"), "utf8")).toBe("# 규칙\n- 기존\n- API 응답은 Result로\n");

    const user = await appendMemoryFile(root, config, "user", "한국어로 답하기");
    expect(user.ok && user.value.projectPath).toBeNull();
    expect(await readFile(join(config, "CLAUDE.md"), "utf8")).toBe("- 한국어로 답하기\n");
  });

  it("프로젝트 CLAUDE.md가 Git에 추적되는지 (없음 · 저장소 아님 → false)", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-memory-git-"));
    expect((await projectMemoryTracked(root)).ok && (await projectMemoryTracked(root))).toMatchObject({
      value: { tracked: false },
    });
    execFileSync("git", ["init", "-q"], { cwd: root });
    await writeFile(join(root, "CLAUDE.md"), "- 규칙\n");
    expect(await projectMemoryTracked(root)).toMatchObject({ value: { tracked: false } });
    execFileSync("git", ["add", "CLAUDE.md"], { cwd: root });
    expect(await projectMemoryTracked(root)).toMatchObject({ value: { tracked: true } });
  });
});
