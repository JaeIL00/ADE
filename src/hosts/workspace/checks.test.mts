import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { TAIL_CHARS, runChecks } from "./checks.mts";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });

describe("runChecks", () => {
  let repo = "";
  beforeAll(async () => {
    repo = await mkdtemp(join(tmpdir(), "ade-checks-"));
    git(repo, "init", "-q", "-b", "main");
    await writeFile(join(repo, "a.txt"), "a\n");
    git(repo, "add", ".");
    git(repo, "commit", "-qm", "init");
  });

  it("명령마다 종료 코드로 통과 판정, 순서대로", async () => {
    const r = await runChecks(repo, ["sh -c 'exit 3'", "true"]);
    expect(r.results.map((x) => [x.command, x.passed, x.exitCode])).toEqual([
      ["sh -c 'exit 3'", false, 3],
      ["true", true, 0],
    ]);
    expect(r.tree).not.toBeNull();
  });

  it("커밋하지 않은 변경이 있으면 head는 null (검사한 코드가 HEAD가 아님)", async () => {
    expect((await runChecks(repo, ["true"])).head).not.toBeNull();
    await writeFile(join(repo, "a.txt"), "dirty\n");
    const dirty = await runChecks(repo, ["true"]);
    git(repo, "checkout", "--", "a.txt");
    expect([dirty.head, dirty.tree === null]).toEqual([null, false]);
  });

  it("출력은 끝 4000자만", async () => {
    const r = await runChecks(repo, ["node -e \"process.stdout.write('x'.repeat(10000)+'END')\""]);
    expect(r.results[0]?.tail.length).toBeLessThanOrEqual(TAIL_CHARS);
    expect(r.results[0]?.tail.endsWith("END")).toBe(true);
  });

  it("제한 시간이 지나면 실패, exitCode null", async () => {
    const r = await runChecks(repo, ["sleep 5"], { timeoutMs: 200 });
    expect([r.results[0]?.passed, r.results[0]?.exitCode]).toEqual([false, null]);
  });

  it("손자 프로세스가 남아도 제한 시간에 끝남", async () => {
    const start = Date.now();
    const r = await runChecks(repo, ["sleep 30 & sleep 30; wait"], { timeoutMs: 300 });
    expect(Date.now() - start).toBeLessThan(3000);
    expect([r.results[0]?.passed, r.results[0]?.exitCode]).toEqual([false, null]);
  });

  it("큰 출력을 쓰고 바로 종료해도 끝부분이 남음", async () => {
    const r = await runChecks(repo, [
      "node -e \"process.stdout.write('x'.repeat(200000)+'END', () => process.exit(1))\"",
    ]);
    expect(r.results[0]?.tail.endsWith("END")).toBe(true);
    expect([r.results[0]?.passed, r.results[0]?.exitCode]).toEqual([false, 1]);
  });
});
