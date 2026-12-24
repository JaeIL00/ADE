import type { IpcResult } from "#shared/ipc/rpc.mts";
import { ok } from "#shared/result.mts";
import { defaultBase } from "../pr-context.mts";
import { remoteName } from "../pr.mts";
import { runGit } from "./run.mts";

// 작업 진행 줄의 기준 대비 정보 (설계 4.9): 기준 브랜치, 기준보다 앞선 커밋 수, 기준이 앞서 간 커밋 수
export type ShipInfo = {
  readonly base: string | null;
  readonly commitsAhead: number;
  readonly behindBase: number;
  // 기준 대비 커밋된 변경 파일 (겹침 경고, 상한 MAX_CHANGED)
  readonly changed: readonly string[];
};

// 겹침 계산에 넘길 파일 수 상한
const MAX_CHANGED = 500;

const NO_BASE: ShipInfo = { base: null, commitsAhead: 0, behindBase: 0, changed: [] };

const linesOf = async (root: string, args: readonly string[]): Promise<readonly string[]> => {
  const result = await runGit(root, args);
  return result.ok
    ? result.value.stdout
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    : [];
};

/**
 * rev-list --left-right --count 출력 → 뒤짐·앞섬 (순수 함수)
 * @returns 읽을 수 없으면 null
 */
export const parseLeftRight = (stdout: string): { readonly behind: number; readonly ahead: number } | null => {
  const [behind, ahead] = stdout.trim().split(/\s+/).map(Number);
  return behind === undefined || ahead === undefined || Number.isNaN(behind) || Number.isNaN(ahead)
    ? null
    : { behind, ahead };
};

/**
 * 기준 브랜치 대비 커밋 수
 * @param requestedBase - 작업 공간의 기준 브랜치 (없으면 원격 기본 브랜치 → main·master·develop)
 */
export const gitShipInfo = async (root: string, requestedBase: string | null): Promise<IpcResult<ShipInfo>> => {
  const remote = await remoteName(root);
  const locals = await linesOf(root, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]);
  const remotes = remote
    ? (await linesOf(root, ["for-each-ref", "--format=%(refname:short)", `refs/remotes/${remote}`])).map((ref) =>
        ref.slice(remote.length + 1),
      )
    : [];
  const base = requestedBase ?? (await defaultBase(root, remote, [...new Set([...remotes, ...locals])]));
  // 원격 기준이 있으면 그쪽 (로컬 기준은 낡았을 수 있음, PR 시트와 같은 규칙)
  const baseRef = remotes.includes(base) ? `${remote}/${base}` : locals.includes(base) ? base : null;
  const counted = baseRef ? await runGit(root, ["rev-list", "--left-right", "--count", `${baseRef}...HEAD`]) : null;
  const counts = counted?.ok ? parseLeftRight(counted.value.stdout) : null;
  const changed = counts && counts.ahead > 0 ? await linesOf(root, ["diff", "--name-only", `${baseRef}...HEAD`]) : [];
  return ok(
    counts
      ? { base, commitsAhead: counts.ahead, behindBase: counts.behind, changed: changed.slice(0, MAX_CHANGED) }
      : { ...NO_BASE, base: baseRef ? base : null },
  );
};
