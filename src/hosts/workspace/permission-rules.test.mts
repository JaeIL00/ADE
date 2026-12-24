import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { editRuleFile, listRuleFiles } from "./permission-rules.mts";

const ctx = { root: "", config: "" };

beforeEach(async () => {
  ctx.root = await mkdtemp(join(tmpdir(), "ade-rules-"));
  ctx.config = await mkdtemp(join(tmpdir(), "ade-rules-config-"));
  await mkdir(join(ctx.root, ".claude"));
  // 사용자 전역 Git 설정(CLI가 전역 ignore에 더한 줄 등)과 떼어 놓음
  vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
  vi.stubEnv("XDG_CONFIG_HOME", ctx.config);
  return () => vi.unstubAllEnvs();
});

const git = (...args: string[]): string =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd: ctx.root, encoding: "utf8" });

describe("권한 규칙 파일 (목업 14-12)", () => {
  it("있는 파일만 출처 순서대로, 프로젝트 파일의 Git 추적 여부, 깨진 JSON은 읽지 못함으로", async () => {
    await writeFile(
      join(ctx.root, ".claude/settings.json"),
      JSON.stringify({ permissions: { allow: ["Edit(src/**)"] } }),
    );
    await writeFile(join(ctx.root, ".claude/settings.local.json"), "{ 깨짐");
    await writeFile(join(ctx.config, "settings.json"), JSON.stringify({ permissions: { deny: ["Read(.env)"] } }));
    git("init", "-q");
    git("add", ".claude/settings.json");
    const result = await listRuleFiles(ctx.root, ctx.config);
    expect(
      result.ok && result.value.map(({ source, tracked, unreadable }) => ({ source, tracked, unreadable })),
    ).toEqual([
      { source: "project", tracked: true, unreadable: false },
      { source: "local", tracked: false, unreadable: true },
      { source: "user", tracked: false, unreadable: false },
    ]);
    expect(result.ok && result.value[0]?.path).toBe(".claude/settings.json");
    expect(result.ok && result.value[2]?.rules.deny).toEqual(["Read(.env)"]);
  });

  it("해제·되돌리기는 다른 설정을 지키고, 없는 파일은 만들며, 깨진 JSON은 덮어쓰지 않음", async () => {
    const file = join(ctx.root, ".claude/settings.json");
    await writeFile(file, JSON.stringify({ model: "opus", permissions: { allow: ["Bash(npm test:*)", "Edit"] } }));
    await editRuleFile(ctx.root, ctx.config, { source: "project", kind: "allow", rule: "Edit", op: "remove" });
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
      model: "opus",
      permissions: { allow: ["Bash(npm test:*)"] },
    });

    await editRuleFile(ctx.root, ctx.config, { source: "user", kind: "deny", rule: "Read(.env)", op: "add" });
    expect(JSON.parse(await readFile(join(ctx.config, "settings.json"), "utf8"))).toEqual({
      permissions: { deny: ["Read(.env)"] },
    });

    const local = join(ctx.root, ".claude/settings.local.json");
    await writeFile(local, "{ 깨짐");
    const broken = await editRuleFile(ctx.root, ctx.config, { source: "local", kind: "allow", rule: "x", op: "add" });
    expect(broken.ok).toBe(false);
    expect(await readFile(local, "utf8")).toBe("{ 깨짐");
  });

  it("로컬 파일을 처음 만들 때만 info/exclude에 무시 줄을 한 번 더함, 저장소가 아니면 아무것도 안 함", async () => {
    const local = join(ctx.root, ".claude/settings.local.json");
    const exclude = join(ctx.root, ".git/info/exclude");
    const add = (rule: string) =>
      editRuleFile(ctx.root, ctx.config, { source: "local", kind: "allow", rule, op: "add" });

    await add("Read");
    expect(await readFile(exclude, "utf8").catch(() => null)).toBeNull();

    git("init", "-q");
    await writeFile(exclude, "# 기존 내용");
    await add("Edit");
    expect(await readFile(exclude, "utf8")).toBe("# 기존 내용");

    await rm(local);
    expect((await add("Glob")).ok).toBe(true);
    expect(await readFile(exclude, "utf8")).toBe("# 기존 내용\n**/.claude/settings.local.json\n");
    expect(git("status", "--porcelain", "--untracked-files=all")).not.toContain("settings.local.json");

    await rm(local);
    await add("Grep");
    expect(await readFile(exclude, "utf8")).toBe("# 기존 내용\n**/.claude/settings.local.json\n");
  });

  it("이미 무시되는 로컬 파일(.gitignore)이면 info/exclude를 건드리지 않음", async () => {
    git("init", "-q");
    await writeFile(join(ctx.root, ".gitignore"), ".claude/settings.local.json\n");
    const exclude = join(ctx.root, ".git/info/exclude");
    const before = await readFile(exclude, "utf8");
    await editRuleFile(ctx.root, ctx.config, { source: "local", kind: "deny", rule: "Read(.env)", op: "add" });
    expect(await readFile(exclude, "utf8")).toBe(before);
  });
});
