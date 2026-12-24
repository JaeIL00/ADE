import { spawn } from "node:child_process";
import { createLineSplitter } from "./log-lines.mts";

// 작업 공간 설정 스크립트 (설계 6.1): 작업 공간 폴더에서 로그인 셸로 실행, 출력은 줄 단위로

export type SetupRun = {
  // 멈춤 (다시 실행·작업 공간 삭제)
  readonly kill: () => void;
};

type SetupOptions = {
  readonly cwd: string;
  readonly script: string;
  readonly env: Readonly<Record<string, string>>;
  readonly onLine: (line: string) => void;
  readonly onExit: (code: number | null) => void;
  // 테스트용 셸
  readonly shell?: string;
};

/**
 * 설정 스크립트 실행 (zsh -lc: 사용자 PATH·nvm 등이 잡힌 로그인 셸)
 */
export const runSetupScript = ({ cwd, script, env, onLine, onExit, shell = "/bin/zsh" }: SetupOptions): SetupRun => {
  const child = spawn(shell, ["-lc", script], { cwd, env: { ...env }, stdio: ["ignore", "pipe", "pipe"] });
  const out = createLineSplitter(onLine);
  const errOut = createLineSplitter(onLine);
  child.stdout.on("data", (chunk: Buffer) => out.push(chunk.toString("utf8")));
  child.stderr.on("data", (chunk: Buffer) => errOut.push(chunk.toString("utf8")));
  child.on("error", (error) => {
    onLine(error.message);
    onExit(null);
  });
  child.on("close", (code) => {
    out.flush();
    errOut.flush();
    onExit(code);
  });
  return { kill: () => void child.kill("SIGTERM") };
};

/**
 * 설정 스크립트에 넘길 환경 변수 (포트 분리용 인덱스, 설계 7장)
 * @param index - 레일 순서 (0부터)
 */
export const workspaceEnvOf = (name: string, index: number): Readonly<Record<string, string>> => ({
  ADE_WORKSPACE_NAME: name,
  ADE_WORKSPACE_INDEX: String(index),
});
