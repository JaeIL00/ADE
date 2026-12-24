import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { editRuleFile, listRuleFiles } from "./permission-rules.mts";

const ctx = { root: "", config: "" };

beforeEach(async () => {
  ctx.root = await mkdtemp(join(tmpdir(), "ade-rules-"));
  ctx.config = await mkdtemp(join(tmpdir(), "ade-rules-config-"));
  await mkdir(join(ctx.root, ".claude"));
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
});
