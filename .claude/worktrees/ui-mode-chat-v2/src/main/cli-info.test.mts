import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectCli, inspectCli, updateCli } from "./cli-info.mts";

// --version을 흉내 내는 가짜 claude
const fakeCli = async (version: string): Promise<{ readonly dir: string; readonly path: string }> => {
  const dir = await mkdtemp(join(tmpdir(), "ade-cli-"));
  const path = join(dir, "claude");
  await writeFile(path, `#!/bin/sh\necho "${version} (Claude Code)"\n`);
  await chmod(path, 0o755);
  return { dir, path };
};

// auth status --json에 답하는 가짜 claude
const fakeLoggedIn = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "ade-cli-auth-"));
  const path = join(dir, "claude");
  await writeFile(
    path,
    `#!/bin/sh\nif [ "$1" = "auth" ]; then echo '{"loggedIn":true,"authMethod":"claude.ai","subscriptionType":"max","email":"x@y.z"}'; else echo "2.1.300 (Claude Code)"; fi\n`,
  );
  await chmod(path, 0o755);
  return path;
};

describe("detectCli · inspectCli (ST-01)", () => {
  it("로그인 상태·구독 종류 (ST-02, 이메일은 쓰지 않음)", async () => {
    const path = await fakeLoggedIn();
    const info = await inspectCli(path, { PATH: "/usr/bin:/bin" });
    expect(info).toEqual({ path, version: "2.1.300", compatible: true, loggedIn: true, subscriptionType: "max" });
  });

  it("로그인 셸 PATH에서 자동 탐지, 호환 범위 판정", async () => {
    const { dir, path } = await fakeCli("2.1.300");
    expect(await detectCli({ PATH: `${dir}:/usr/bin:/bin` })).toEqual({
      path,
      version: "2.1.300",
      compatible: true,
      source: "auto",
      loggedIn: null,
      subscriptionType: null,
    });
  });

  it("수동 지정이 자동 탐지보다 우선, 오래된 버전은 호환 아님", async () => {
    const auto = await fakeCli("2.1.300");
    const manual = await fakeCli("2.0.1");
    expect(await detectCli({ PATH: `${auto.dir}:/usr/bin:/bin` }, manual.path)).toEqual({
      path: manual.path,
      version: "2.0.1",
      compatible: false,
      source: "manual",
      loggedIn: null,
      subscriptionType: null,
    });
  });

  it("실행 파일이 아니면 버전 없음", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ade-cli-bad-"));
    await writeFile(join(dir, "notes.txt"), "x");
    expect(await inspectCli(join(dir, "notes.txt"), { PATH: "/usr/bin:/bin" })).toMatchObject({
      version: null,
      compatible: false,
    });
    expect(await inspectCli(join(dir, "missing"), { PATH: "/usr/bin:/bin" })).toMatchObject({ version: null });
  });
});

// update를 받으면 버전 파일을 바꾸는 가짜 claude (exitCode로 실패 흉내)
const fakeUpdatable = async (from: string, to: string, exitCode = 0): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "ade-cli-up-"));
  const path = join(dir, "claude");
  const versionFile = join(dir, "version");
  await writeFile(versionFile, from);
  await writeFile(
    path,
    [
      "#!/bin/sh",
      `if [ "$1" = "update" ]; then echo "Updating..."; [ ${exitCode} -eq 0 ] && echo "${to}" > "${versionFile}" || echo "network error" >&2; exit ${exitCode}; fi`,
      `if [ "$1" = "auth" ]; then echo '{"loggedIn":true}'; exit 0; fi`,
      `echo "$(cat "${versionFile}") (Claude Code)"`,
      "",
    ].join("\n"),
  );
  await chmod(path, 0o755);
  return path;
};

describe("updateCli", () => {
  const env = { PATH: "/usr/bin:/bin" };

  it("claude update 후 버전이 오르면 updated와 새 정보", async () => {
    const path = await fakeUpdatable("2.1.285", "2.1.290");
    expect(await updateCli(path, env)).toMatchObject({
      ok: true,
      value: { status: "updated", before: "2.1.285", info: { path, version: "2.1.290" } },
    });
  });

  it("버전이 그대로면 upToDate", async () => {
    const path = await fakeUpdatable("2.1.285", "2.1.285");
    expect(await updateCli(path, env)).toMatchObject({ ok: true, value: { status: "upToDate" } });
  });

  it("실패하면 HANDLER_FAILED와 원인 문구", async () => {
    const path = await fakeUpdatable("2.1.285", "2.1.290", 1);
    const result = await updateCli(path, env);
    expect(result).toMatchObject({ ok: false, error: { code: "HANDLER_FAILED" } });
    expect(!result.ok && result.error.message).toContain("network error");
  });
});
