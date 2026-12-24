import { spawn } from "node:child_process";

// 대화형 셸의 인사말·프롬프트 출력과 구분하기 위한 표식 (3.3)
const MARKER = "__ADE_SHELL_ENV__";
const TIMEOUT_MS = 3000;
export const FALLBACK_PATH = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

// API 키 과금 전환을 막기 위해 Host에 넘기지 않는 변수 (4.6)
const STRIPPED_KEYS: ReadonlySet<string> = new Set(["ANTHROPIC_API_KEY"]);

export type ShellEnv = Readonly<Record<string, string>>;

/**
 * 표식 사이의 `env -0` 출력을 파싱
 * @returns 환경 변수 맵, 표식이 없으면 undefined
 */
export const parseShellEnv = (stdout: string): ShellEnv | undefined => {
  const body = stdout.split(MARKER)[1];
  return body === undefined
    ? undefined
    : Object.fromEntries(
        body
          .split("\0")
          .map((entry) => [entry.slice(0, entry.indexOf("=")), entry.slice(entry.indexOf("=") + 1)] as const)
          .filter(([key]) => key.length > 0),
      );
};

// 금지 변수 제거
export const sanitizeEnv = (env: ShellEnv): ShellEnv =>
  Object.fromEntries(Object.entries(env).filter(([key]) => !STRIPPED_KEYS.has(key)));

// 셸을 읽지 못했을 때의 기본 환경
export const fallbackEnv = (base: NodeJS.ProcessEnv): ShellEnv =>
  sanitizeEnv({
    ...Object.fromEntries(Object.entries(base).filter((entry): entry is [string, string] => entry[1] !== undefined)),
    PATH: FALLBACK_PATH,
  });

// PATH 맨 앞에 폴더 추가 (E2E의 가짜 CLI 폴더)
export const prependPath = (env: ShellEnv, dir: string): ShellEnv => ({
  ...env,
  PATH: env["PATH"] ? `${dir}:${env["PATH"]}` : dir,
});

// 셸 출력 상한
const MAX_OUTPUT = 10 * 1024 * 1024;

/**
 * 셸 스크립트 실행 결과 stdout (실패·제한 시간이면 null)
 * detached: 새 세션에서 실행해 대화형 셸(-i)이 앱의 제어 터미널을 잡지 못하게 함.
 * 잡으면 Electron 메인 프로세스가 멈춰 app.whenReady()가 약 30초 늦어짐 (16.3 I13)
 */
export const runDetachedShell = (shell: string, args: readonly string[], timeoutMs: number): Promise<string | null> =>
  new Promise((resolve) => {
    const child = spawn(shell, [...args], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
    const chunks: Buffer[] = [];
    const state = { size: 0, done: false };
    const finish = (value: string | null): void => {
      state.done || resolve(value);
      state.done = true;
      clearTimeout(timer);
    };
    // 제한 시간·출력 초과 시 셸이 띄운 하위 프로세스까지 프로세스 그룹째 종료
    const killGroup = (): void => {
      // 이미 끝난 프로세스 그룹이면 무시
      try {
        child.pid !== undefined && process.kill(-child.pid, "SIGKILL");
      } catch {
        finish(null);
      }
      finish(null);
    };
    const timer = setTimeout(killGroup, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      state.size += chunk.length;
      state.size > MAX_OUTPUT && killGroup();
    });
    child.on("error", () => finish(null));
    child.on("close", (code) => finish(code === 0 ? Buffer.concat(chunks).toString("utf8") : null));
  });

// 로그인 셸 환경을 한 번 읽음 (실패 시 기본 PATH)
export const loadShellEnv = async (): Promise<ShellEnv> => {
  const shell = process.env["SHELL"] ?? "/bin/zsh";
  const script = `printf '${MARKER}'; env -0; printf '${MARKER}'`;
  const stdout = await runDetachedShell(shell, ["-ilc", script], TIMEOUT_MS);
  const env = stdout === null ? undefined : parseShellEnv(stdout);
  return env?.["PATH"] ? sanitizeEnv(env) : fallbackEnv(process.env);
};
