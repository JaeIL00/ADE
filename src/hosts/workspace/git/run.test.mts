import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gitTimeoutOf, runGit } from "./run.mts";

// 받은 환경 변수를 출력하는 가짜 git
const fakeGitDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "ade-fake-git-"));
  await writeFile(
    join(dir, "git"),
    '#!/bin/sh\necho "locks=$GIT_OPTIONAL_LOCKS prompt=$GIT_TERMINAL_PROMPT extra=$ADE_EXTRA"\n',
  );
  await chmod(join(dir, "git"), 0o755);
  return dir;
};

describe("runGit", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("선택적 잠금을 끄고 실행 (백그라운드 status가 index.lock을 잡아 커밋이 실패하지 않게)", async () => {
    vi.stubEnv("PATH", `${await fakeGitDir()}:/usr/bin:/bin`);
    const result = await runGit(tmpdir(), ["status"]);
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && result.value.stdout.trim()).toBe("locks=0 prompt=0 extra=");
  });

  it("호출별 추가 환경 변수도 전달", async () => {
    vi.stubEnv("PATH", `${await fakeGitDir()}:/usr/bin:/bin`);
    const result = await runGit(tmpdir(), ["status"], { env: { ADE_EXTRA: "1" } });
    expect(result.ok && result.value.stdout.trim()).toBe("locks=0 prompt=0 extra=1");
  });

  it("멈춘 git은 제한 시간 뒤 끝내고 오류로 돌려줌 (조회기가 영원히 실행 중으로 남지 않게)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ade-hang-git-"));
    await writeFile(join(dir, "git"), "#!/bin/sh\nexec sleep 30\n");
    await chmod(join(dir, "git"), 0o755);
    vi.stubEnv("PATH", `${dir}:/usr/bin:/bin`);
    const started = Date.now();
    const result = await runGit(tmpdir(), ["status"], { timeoutMs: 200 });
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(result).toMatchObject({ ok: false, error: { kind: "failed", message: expect.stringContaining("시간") } });
  });

  it("제한 시간: 네트워크 명령은 길게, 나머지는 2분", () => {
    expect(gitTimeoutOf(["push", "origin", "main"])).toBe(600_000);
    expect(gitTimeoutOf(["fetch", "--quiet"])).toBe(600_000);
    expect(gitTimeoutOf(["status", "--porcelain"])).toBe(120_000);
  });
});
