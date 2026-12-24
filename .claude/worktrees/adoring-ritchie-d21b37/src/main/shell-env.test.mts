import { describe, expect, it } from "vitest";
import { FALLBACK_PATH, fallbackEnv, parseShellEnv, prependPath, runDetachedShell, sanitizeEnv } from "./shell-env.mts";

const M = "__ADE_SHELL_ENV__";

describe("parseShellEnv", () => {
  it("인사말·프롬프트 출력이 섞여도 표식 사이만 읽는다", () => {
    const stdout = `Welcome!\n${M}PATH=/opt/homebrew/bin:/usr/bin\0HOME=/Users/jay\0${M}% `;
    expect(parseShellEnv(stdout)).toEqual({ PATH: "/opt/homebrew/bin:/usr/bin", HOME: "/Users/jay" });
  });

  it("값에 = 와 줄바꿈이 있어도 보존한다", () => {
    expect(parseShellEnv(`${M}A=x=y\nz\0${M}`)).toEqual({ A: "x=y\nz" });
  });

  it("표식이 없으면 undefined", () => {
    expect(parseShellEnv("no markers")).toBeUndefined();
  });
});

describe("sanitizeEnv / fallbackEnv", () => {
  it("ANTHROPIC_API_KEY를 제거한다", () => {
    expect(sanitizeEnv({ ANTHROPIC_API_KEY: "sk", PATH: "/bin" })).toEqual({ PATH: "/bin" });
  });

  it("기본 환경은 PATH를 대체하고 API 키를 뺀다", () => {
    expect(fallbackEnv({ HOME: "/h", PATH: "/x", ANTHROPIC_API_KEY: "sk", EMPTY: undefined })).toEqual({
      HOME: "/h",
      PATH: FALLBACK_PATH,
    });
  });
});

describe("runDetachedShell", () => {
  it("표준 출력을 돌려준다", async () => {
    expect(await runDetachedShell("/bin/sh", ["-c", "printf ok"], 3000)).toBe("ok");
  });

  it("0이 아닌 종료 코드는 null", async () => {
    expect(await runDetachedShell("/bin/sh", ["-c", "exit 3"], 3000)).toBeNull();
  });

  it("제한 시간이 지나면 null이고 하위 프로세스까지 종료한다", async () => {
    const started = Date.now();
    expect(await runDetachedShell("/bin/sh", ["-c", "sleep 5 & wait"], 200)).toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("새 프로세스 그룹의 리더로 실행한다 (detached: 앱의 터미널 제어에서 분리)", async () => {
    const out = await runDetachedShell("/bin/sh", ["-c", "echo $$ $(ps -o pgid= -p $$)"], 3000);
    const [pid, pgid] = (out ?? "").trim().split(/\s+/);
    expect(pgid).toBe(pid);
  });
});

describe("prependPath", () => {
  it("폴더를 PATH 맨 앞에 붙이고 원본은 그대로", () => {
    const env = { PATH: "/usr/bin:/bin", HOME: "/h" };
    expect(prependPath(env, "/fake/bin")).toEqual({ PATH: "/fake/bin:/usr/bin:/bin", HOME: "/h" });
    expect(env.PATH).toBe("/usr/bin:/bin");
  });

  it("PATH가 없으면 폴더만", () => {
    expect(prependPath({}, "/fake/bin")).toEqual({ PATH: "/fake/bin" });
  });
});
