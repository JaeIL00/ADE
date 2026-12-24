import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runGit } from "./run.mts";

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
});
