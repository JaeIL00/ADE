import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { preparePr } from "./pr-context.mts";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });

describe("preparePr", () => {
  it("원격 기본 브랜치를 base로, base 이후 커밋·diff 요약·템플릿·PR 규칙", async () => {
    const base = await mkdtemp(join(tmpdir(), "ade-pr-"));
    const root = join(base, "work");
    const home = join(base, "home");
    git(base, "init", "-q", "--bare", "-b", "main", join(base, "remote.git"));
    await mkdir(root);
    git(root, "init", "-q", "-b", "main");
    await writeFile(join(root, "a.ts"), "a\n");
    await mkdir(join(root, ".github"));
    await writeFile(join(root, ".github", "PULL_REQUEST_TEMPLATE.md"), "## 요약\n");
    git(root, "add", ".");
    git(root, "commit", "-qm", "init");
    git(root, "remote", "add", "origin", join(base, "remote.git"));
    git(root, "push", "-q", "-u", "origin", "main");
    git(root, "switch", "-q", "-c", "feat/login");
    await writeFile(join(root, "login.ts"), "1\n2\n");
    git(root, "add", ".");
    git(root, "commit", "-qm", "[feat] 로그인");
    await mkdir(join(home, ".claude"), { recursive: true });
    await writeFile(join(home, ".claude", "CLAUDE.md"), "## PR 작성 규칙\n템플릿 따르기\n## 기타\nx\n");

    const result = await preparePr(root, null, home);
    expect(result).toMatchObject({
      ok: true,
      value: {
        remote: "origin",
        head: "feat/login",
        branches: ["main"],
        base: "main",
        commits: [{ subject: "[feat] 로그인" }],
        diffStat: [{ path: "login.ts", added: 2, deleted: 0 }],
        template: { path: ".github/PULL_REQUEST_TEMPLATE.md", body: "## 요약\n" },
        rules: "## PR 작성 규칙\n템플릿 따르기",
      },
    });
  });
});
