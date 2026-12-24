import { execFile } from "node:child_process";
import { type Result, err, ok } from "#shared/result.mts";

export type GitOutput = { readonly stdout: string; readonly stderr: string };

export type GitError = {
  readonly kind: "notRepo" | "notFound" | "failed";
  readonly exitCode: number | null;
  readonly stderr: string;
  // commit의 "nothing to commit"처럼 실패 사유를 stdout에 쓰는 명령이 있음
  readonly stdout: string;
  readonly message: string;
};

// 모든 git 호출에 붙이는 설정
// quotepath=false: 한글 파일명 이스케이프 방지 (RF4)
// fsmonitor=false: 사용자 전역 설정이 켜져 있어도 저장소마다 데몬을 띄우지 않음 (16.3 I3·I8)
const BASE_ARGS = ["-c", "core.quotepath=false", "-c", "core.fsmonitor=false"] as const;

// 큰 저장소의 status·diff 출력 상한
const MAX_BUFFER = 64 * 1024 * 1024;

const classify = (code: number | string | null | undefined, stderr: string): GitError["kind"] =>
  code === "ENOENT" ? "notFound" : /not a git repository/i.test(stderr) ? "notRepo" : "failed";

/**
 * git 실행 (셸 없이 execFile, 프롬프트 금지)
 * @param cwd - 작업 폴더
 * @param args - git 인자
 * @param env - 추가 환경 변수
 * @returns 출력 또는 분류된 오류
 */
type RunOptions = {
  readonly env?: Readonly<Record<string, string>>;
  // 성공으로 볼 추가 종료 코드 (예: diff --no-index는 차이가 있으면 1)
  readonly okExitCodes?: readonly number[];
};

export const runGit = (
  cwd: string,
  args: readonly string[],
  { env = {}, okExitCodes = [] }: RunOptions = {},
): Promise<Result<GitOutput, GitError>> =>
  new Promise((resolve) => {
    execFile(
      "git",
      [...BASE_ARGS, ...args],
      {
        cwd,
        // 비대화: 자격 증명 프롬프트·SSH 암호 입력으로 멈추지 않게 (인증 실패는 오류로 돌려줌)
        // GIT_OPTIONAL_LOCKS=0: 백그라운드 status·diff가 index.lock을 선택적으로 잡지 않게
        // (잡으면 동시에 실행한 커밋이 "index.lock" 오류로 실패, 변경 명령의 필수 잠금은 그대로)
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
          GIT_SSH_COMMAND: "ssh -o BatchMode=yes",
          GIT_OPTIONAL_LOCKS: "0",
          ...env,
        },
        maxBuffer: MAX_BUFFER,
        encoding: "utf8",
      },
      (error, stdout, stderr) => {
        const code = (error as (NodeJS.ErrnoException & { code?: number | string }) | null)?.code;
        const accepted = typeof code === "number" && okExitCodes.includes(code);
        resolve(
          error && !accepted
            ? err({
                kind: classify(code, stderr),
                exitCode: typeof code === "number" ? code : null,
                stderr,
                stdout,
                message: stderr.trim() || stdout.trim() || error.message,
              })
            : ok({ stdout, stderr }),
        );
      },
    );
  });
