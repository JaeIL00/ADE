import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkLogin } from "./login-check.mts";

// 가짜 셸 스크립트 (로그인 초기화 흉내)
const fakeShell = async (body: string): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "ade-login-"));
  const file = join(dir, "shell.sh");
  await writeFile(file, `#!/bin/sh\n${body}\n`);
  await chmod(file, 0o755);
  return file;
};

describe("checkLogin", () => {
  it("초기화가 끝까지 돌고 0으로 끝나면 ok (rc가 찍는 출력과 섞여도)", async () => {
    const shell = await fakeShell('echo "welcome"; exec /bin/sh "$@"');
    expect(await checkLogin(shell, process.env).done).toEqual({ kind: "ok" });
  });

  it("초기화가 0이 아닌 코드로 끝나면 failed와 종료 코드", async () => {
    const shell = await fakeShell('echo "~/.zprofile:12: command not found: brew" >&2; exit 3');
    expect(await checkLogin(shell, process.env).done).toEqual({ kind: "failed", code: 3 });
  });

  it("표식을 찍기 전에 0으로 끝나도 failed (초기화가 명령까지 가지 못함)", async () => {
    const shell = await fakeShell("exit 0");
    expect(await checkLogin(shell, process.env).done).toEqual({ kind: "failed", code: 0 });
  });

  it("취소하면 멈춘 초기화를 프로세스 그룹째 끝낸다", async () => {
    const shell = await fakeShell("sleep 30");
    const check = checkLogin(shell, process.env);
    check.cancel();
    expect(await check.done).toEqual({ kind: "failed", code: null });
  });

  it("셸을 띄우지 못하면 failed", async () => {
    expect(await checkLogin("/no/such/shell", process.env).done).toEqual({ kind: "failed", code: null });
  });
});
