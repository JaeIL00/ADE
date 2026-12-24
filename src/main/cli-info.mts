import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  type CliInfo,
  type CliUpdate,
  MIN_CLI_VERSION,
  classifyCliUpdate,
  parseAuthStatus,
  parseCliVersion,
  versionAtLeast,
} from "#shared/domain/cli.mts";
import { type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { findOnPath } from "../hosts/workspace/diagnostics/select.mts";
import type { ShellEnv } from "./shell-env.mts";

// PATH에 없을 때 찾아볼 알려진 설치 위치 (ST-01)
const KNOWN_LOCATIONS = (): readonly string[] => [
  join(homedir(), ".local", "bin", "claude"),
  join(homedir(), ".claude", "local", "claude"),
  "/opt/homebrew/bin/claude",
  "/usr/local/bin/claude",
];

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

// `claude --version` (인증·사용량과 무관한 버전 조회만)
const readVersion = (path: string, env: ShellEnv): Promise<string | null> =>
  new Promise((resolve) => {
    execFile(path, ["--version"], { env: { ...env }, timeout: 5_000, encoding: "utf8" }, (error, stdout) =>
      resolve(error ? null : parseCliVersion(stdout)),
    );
  });

// `claude auth status --json` (한도 소모 없음, M0-S13)
const readAuth = (path: string, env: ShellEnv): Promise<ReturnType<typeof parseAuthStatus>> =>
  new Promise((resolve) => {
    execFile(
      path,
      ["auth", "status", "--json"],
      { env: { ...env }, timeout: 10_000, encoding: "utf8" },
      (error, stdout) =>
        resolve(error && !stdout ? { loggedIn: null, subscriptionType: null } : parseAuthStatus(stdout)),
    );
  });

type Inspected = Omit<CliInfo, "source">;

// 파일 하나 검증 (실행되고 버전이 나오는지, 로그인 상태)
export const inspectCli = async (path: string, env: ShellEnv): Promise<Inspected> => {
  const version = (await exists(path)) ? await readVersion(path, env) : null;
  const auth = version ? await readAuth(path, env) : { loggedIn: null, subscriptionType: null };
  return { path, version, compatible: version !== null && versionAtLeast(version, MIN_CLI_VERSION), ...auth };
};

// 로그인 셸 PATH → 알려진 위치
const autoDetect = async (env: ShellEnv): Promise<Inspected> => {
  const onPath = await findOnPath("claude", env["PATH"]);
  const known = onPath
    ? []
    : await Promise.all(KNOWN_LOCATIONS().map(async (path) => ((await exists(path)) ? path : null)));
  const path = onPath ?? known.find((candidate): candidate is string => candidate !== null) ?? null;
  return path
    ? inspectCli(path, env)
    : {
        path: null,
        version: null,
        compatible: false,
        loggedIn: null,
        subscriptionType: null,
        searched: ["$PATH", ...KNOWN_LOCATIONS()],
      };
};

/**
 * claude 실행 파일 탐지와 버전 (ST-01): 수동 지정 → 로그인 셸 PATH → 알려진 위치 순
 * @param manualPath - 설정의 수동 지정 경로 (없으면 자동 탐지)
 */
export const detectCli = async (env: ShellEnv, manualPath: string | null = null): Promise<CliInfo> =>
  manualPath
    ? { ...(await inspectCli(manualPath, env)), source: "manual" }
    : { ...(await autoDetect(env)), source: "auto" };

// 다운로드·설치가 오래 걸릴 수 있어 넉넉히
const UPDATE_TIMEOUT_MS = 5 * 60_000;

// `claude update` 실행 (셸 없이, 대화형 입력 없음)
const runUpdate = (path: string, env: ShellEnv): Promise<{ readonly ok: boolean; readonly output: string }> =>
  new Promise((resolve) => {
    execFile(
      path,
      ["update"],
      { env: { ...env }, timeout: UPDATE_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, encoding: "utf8" },
      (error, stdout, stderr) => resolve({ ok: !error, output: `${stdout}\n${stderr || (error?.message ?? "")}` }),
    );
  });

/**
 * 사용자 claude 업데이트 후 다시 검증 (새 모델을 앱 재빌드 없이 쓰기 위함)
 * @param path - 업데이트할 실행 파일 (앱 번들 CLI가 아닌 사용자 설치본)
 * @param source - 경로를 얻은 방식 (설정 수동 지정·자동 탐지)
 * @returns 전후 버전과 새 정보, 실패면 원인 + 다음 행동
 */
export const updateCli = async (
  path: string,
  env: ShellEnv,
  source: CliInfo["source"] = "auto",
): Promise<IpcResult<CliUpdate>> => {
  const before = await readVersion(path, env);
  const run = await runUpdate(path, env);
  const inspected = await inspectCli(path, env);
  const outcome = classifyCliUpdate({ before, after: inspected.version, ok: run.ok, output: run.output });
  return outcome.status === "failed"
    ? err(ipcError("HANDLER_FAILED", outcome.message))
    : ok({ status: outcome.status, before, info: { ...inspected, source } });
};
