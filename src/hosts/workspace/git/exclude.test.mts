import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLANS_DIR, PLANS_IGNORE_PATTERN } from "#shared/domain/plan-file.mts";
import { excludeFromGit } from "./exclude.mts";

const ctx = { root: "", config: "" };

beforeEach(async () => {
  ctx.root = await mkdtemp(join(tmpdir(), "ade-exclude-"));
  ctx.config = await mkdtemp(join(tmpdir(), "ade-exclude-config-"));
  // 사용자 전역 Git 설정과 떼어 놓음
  vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
  vi.stubEnv("XDG_CONFIG_HOME", ctx.config);
  return () => vi.unstubAllEnvs();
});

const git = (...args: string[]): string => execFileSync("git", args, { cwd: ctx.root, encoding: "utf8" });
const excludePlans = (): Promise<void> => excludeFromGit(ctx.root, `${PLANS_DIR}/plan.md`, PLANS_IGNORE_PATTERN);

describe("excludeFromGit", () => {
  it("계획 폴더를 info/exclude에 한 번만 더하고, 그 안 파일은 변경으로 보이지 않음", async () => {
    git("init", "-q");
    const exclude = join(ctx.root, ".git/info/exclude");
    await writeFile(exclude, "# 기존 내용");
    await excludePlans();
    await excludePlans();
    expect(await readFile(exclude, "utf8")).toBe("# 기존 내용\n**/.claude/plans/\n");

    await mkdir(join(ctx.root, PLANS_DIR), { recursive: true });
    await writeFile(join(ctx.root, PLANS_DIR, "quiet-fox.md"), "# 계획\n");
    expect(git("status", "--porcelain", "--untracked-files=all")).not.toContain("plans");
  });

  it("이미 무시되면(.gitignore) 건드리지 않고, 저장소가 아니면 아무것도 하지 않음", async () => {
    await expect(excludePlans()).resolves.toBeUndefined();
    git("init", "-q");
    await writeFile(join(ctx.root, ".gitignore"), ".claude/\n");
    const exclude = join(ctx.root, ".git/info/exclude");
    const before = await readFile(exclude, "utf8");
    await excludePlans();
    expect(await readFile(exclude, "utf8")).toBe(before);
  });
});
