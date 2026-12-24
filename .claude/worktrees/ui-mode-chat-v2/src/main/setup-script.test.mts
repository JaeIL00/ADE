import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runSetupScript, workspaceEnvOf } from "./setup-script.mts";

const run = (script: string, env: Record<string, string> = {}) =>
  mkdtemp(join(tmpdir(), "ade-setup-")).then(
    (cwd) =>
      new Promise<{ lines: string[]; code: number | null }>((resolve) => {
        const lines: string[] = [];
        runSetupScript({
          cwd,
          script,
          env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", ...env },
          shell: "/bin/sh",
          onLine: (line) => lines.push(line),
          onExit: (code) => resolve({ lines, code }),
        });
      }),
  );

describe("runSetupScript", () => {
  it("출력을 줄 단위로, 종료 코드", async () => {
    expect(await run('echo one; echo "two $ADE_WORKSPACE_NAME" 1>&2; exit 3', workspaceEnvOf("fix", 2))).toEqual({
      lines: ["one", "two fix"],
      code: 3,
    });
  });

  it("환경 변수", () => {
    expect(workspaceEnvOf("a", 1)).toEqual({ ADE_WORKSPACE_NAME: "a", ADE_WORKSPACE_INDEX: "1" });
  });
});
