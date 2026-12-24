import { spawn } from "node:child_process";

// 초기화가 끝까지 돌았다는 표식 (rc 파일이 찍는 출력과 구분)
const MARKER = "__ADE_LOGIN_OK__";

// ok: 초기화를 끝까지 돌고 0으로 끝남 · failed: 표식 없이 끝났거나 종료 코드가 0이 아님 (signal이면 code null)
export type LoginCheckResult = { readonly kind: "ok" } | { readonly kind: "failed"; readonly code: number | null };

export type LoginCheck = {
  readonly done: Promise<LoginCheckResult>;
  // 제한 시간이 지나거나 터미널이 먼저 끝나면 확인 프로세스를 정리
  readonly cancel: () => void;
};

/**
 * 터미널 셸과 같은 초기화(-il)를 따로 한 번 돌려 끝나는지 확인 (pty 셸은 초기화가 언제 끝났는지 알려 주지 않음)
 * detached: 새 세션에서 돌려 Host의 제어 터미널을 잡지 않게, 취소는 rc가 띄운 하위 프로세스까지 그룹째
 * @param shell - 셸 실행 파일 경로
 * @param env - 터미널 셸과 같은 환경
 */
export const checkLogin = (shell: string, env: NodeJS.ProcessEnv): LoginCheck => {
  const child = spawn(shell, ["-ilc", `printf '${MARKER}'`], {
    detached: true,
    stdio: ["ignore", "pipe", "ignore"],
    env,
  });
  // rc 출력이 길 수 있어 전부 모으지 않고 표식이 걸칠 만큼만 남김
  const seen = { tail: "", marker: false };
  child.stdout.on("data", (chunk: Buffer) => {
    const text = seen.tail + chunk.toString("utf8");
    seen.marker = seen.marker || text.includes(MARKER);
    seen.tail = text.slice(-MARKER.length);
  });
  const done = new Promise<LoginCheckResult>((resolve) => {
    child.on("error", () => resolve({ kind: "failed", code: null }));
    child.on("close", (code) => resolve(code === 0 && seen.marker ? { kind: "ok" } : { kind: "failed", code }));
  });
  const cancel = (): void => {
    // 이미 끝난 프로세스 그룹이면 무시
    try {
      child.pid !== undefined && process.kill(-child.pid, "SIGKILL");
    } catch {
      return;
    }
  };
  return { done, cancel };
};
