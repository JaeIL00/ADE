import { execFileSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { lookupPr } from "./pr.mts";

const git = (cwd: string, ...args: string[]): string => execFileSync("git", args, { cwd, encoding: "utf8" });

const repoWithRemote = async (url: string | null): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "ade-pr-"));
  git(root, "init", "-q", "-b", "feat/x");
  url && git(root, "remote", "add", "origin", url);
  return root;
};

const originalPath = process.env["PATH"];
afterEach(() => {
  process.env["PATH"] = originalPath;
});

describe("lookupPr", () => {
  it("원격이 없으면 noRemote", async () => {
    expect(await lookupPr(await repoWithRemote(null), [])).toEqual({ ok: true, value: { status: "noRemote" } });
  });

  it("지원하지 않는 호스트", async () => {
    const result = await lookupPr(await repoWithRemote("https://gitlab.com/g/r.git"), []);
    expect(result.ok && result.value.status).toBe("unsupported");
  });

  it.each([
    ["https://github.com/o/r.git", [], "gh"],
    ["https://git.acme.io/o/r.git", ["git.acme.io"], "tea"],
  ])("CLI가 PATH에 없으면 cliMissing (%s)", async (url, domains, cli) => {
    const root = await repoWithRemote(url);
    // git만 남긴 PATH
    process.env["PATH"] = dirname(execFileSync("which", ["git"], { encoding: "utf8" }).trim());
    const result = await lookupPr(root, domains);
    expect(result.ok && result.value).toMatchObject({ status: "cliMissing", cli });
  });
});
