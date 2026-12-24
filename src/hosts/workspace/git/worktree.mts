import { dirname } from "node:path";
import { type Result, err, ok } from "#shared/result.mts";
import { runGit } from "./run.mts";

// git worktree 명령 (설계 13.2): 작업 공간 만들기·목록·보관·삭제. Main 레지스트리가 씀

export type WorktreeEntry = {
  readonly path: string;
  readonly head: string | null;
  // refs/heads/ 를 뗀 브랜치 (detached면 null)
  readonly branch: string | null;
  readonly bare: boolean;
  // 폴더가 사라져 prune 대상
  readonly prunable: boolean;
  readonly locked: boolean;
};

// 실패 종류: 다른 worktree가 이미 그 브랜치를 씀(E3) · 폴더가 이미 있음(E5) · 그 밖
export type WorktreeError = {
  readonly kind: "branchInUse" | "pathExists" | "failed";
  readonly message: string;
  // branchInUse일 때 그 브랜치를 쓰는 폴더
  readonly usedBy?: string;
};

type WorktreeResult<T> = Promise<Result<T, WorktreeError>>;

/**
 * worktree list --porcelain 출력 → 목록 (순수 함수). 빈 줄로 항목을 나눔
 */
export const parseWorktreeList = (stdout: string): readonly WorktreeEntry[] =>
  stdout
    .split(/\n\n+/)
    .map((block) => block.split("\n").filter(Boolean))
    .filter((lines) => lines.some((line) => line.startsWith("worktree ")))
    .map((lines) => {
      const value = (key: string): string | null =>
        lines.find((line) => line === key || line.startsWith(`${key} `))?.slice(key.length + 1) ?? null;
      const has = (key: string): boolean => lines.some((line) => line === key || line.startsWith(`${key} `));
      const branch = value("branch");
      return {
        path: value("worktree") ?? "",
        head: value("HEAD"),
        branch: branch?.startsWith("refs/heads/") ? branch.slice("refs/heads/".length) : branch,
        bare: has("bare"),
        prunable: has("prunable"),
        locked: has("locked"),
      };
    });

/**
 * git 오류 문구 → 종류 (순수 함수)
 */
export const classifyWorktreeError = (stderr: string): WorktreeError => {
  const inUse = /is already (?:checked out|used by worktree) at '([^']+)'/.exec(stderr);
  return inUse
    ? { kind: "branchInUse", message: stderr.trim(), usedBy: inUse[1] ?? "" }
    : /already exists/.test(stderr)
      ? { kind: "pathExists", message: stderr.trim() }
      : { kind: "failed", message: stderr.trim() || "git worktree 명령이 실패했습니다." };
};

const wrap = async (cwd: string, args: readonly string[]): WorktreeResult<string> => {
  const result = await runGit(cwd, args);
  return result.ok
    ? ok(result.value.stdout)
    : err(classifyWorktreeError(`${result.error.stderr}\n${result.error.stdout}`));
};

// 목록 (실패하면 빈 목록)
export const worktreeList = async (repo: string): Promise<readonly WorktreeEntry[]> => {
  const result = await runGit(repo, ["worktree", "list", "--porcelain"]);
  return result.ok ? parseWorktreeList(result.value.stdout) : [];
};

/**
 * 저장소 폴더 루트: worktree 폴더에서 열어도 저장소의 첫 폴더
 * @returns Git 저장소가 아니면 null
 */
export const mainCheckoutOf = async (path: string): Promise<string | null> => {
  const common = await runGit(path, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const dir = common.ok ? common.value.stdout.trim() : "";
  return dir === "" ? null : dir.endsWith("/.git") ? dirname(dir) : dir;
};

// HEAD 커밋이 있는지 (빈 저장소면 작업 공간을 만들 수 없음, E2)
export const hasCommits = async (repo: string): Promise<boolean> =>
  (await runGit(repo, ["rev-parse", "--verify", "-q", "HEAD"])).ok;

export const branchExists = async (repo: string, branch: string): Promise<boolean> =>
  (await runGit(repo, ["rev-parse", "--verify", "-q", `refs/heads/${branch}`])).ok;

/**
 * 기준을 원격에서 최신으로 (E6: 실패하면 false, 로컬 기준으로 진행)
 */
export const fetchBase = async (repo: string, remote: string, base: string): Promise<boolean> =>
  remote ? (await runGit(repo, ["fetch", "--quiet", remote, base])).ok : false;

// 기준 커밋 참조: 원격 추적 브랜치가 있으면 그쪽
export const baseRefOf = async (repo: string, remote: string, base: string): Promise<string> =>
  remote && (await runGit(repo, ["rev-parse", "--verify", "-q", `refs/remotes/${remote}/${base}`])).ok
    ? `${remote}/${base}`
    : base;

/**
 * 작업 공간 만들기: 새 브랜치면 기준에서 -b, 있는 브랜치면 그 브랜치로
 * @param baseRef - 새 브랜치의 출발점 (있는 브랜치면 무시)
 */
export const worktreeAdd = (
  repo: string,
  path: string,
  branch: string,
  create: boolean,
  baseRef: string,
): WorktreeResult<string> =>
  wrap(
    repo,
    create
      ? ["worktree", "add", "--no-track", "-b", branch, "--", path, baseRef]
      : ["worktree", "add", "--", path, branch],
  );

/**
 * 폴더 제거 (보관·삭제). force: 커밋 안 된 변경이 있어도 (사용자가 확인한 뒤)
 */
export const worktreeRemove = (repo: string, path: string, force: boolean): WorktreeResult<string> =>
  wrap(repo, ["worktree", "remove", ...(force ? ["--force"] : []), "--", path]);

// 밖에서 지운 폴더 기록 정리
export const worktreePrune = (repo: string): WorktreeResult<string> => wrap(repo, ["worktree", "prune"]);

// 브랜치 삭제 (작업 공간 삭제, 병합 안 됐어도 사용자가 확인한 뒤)
export const branchDelete = (repo: string, branch: string): WorktreeResult<string> =>
  wrap(repo, ["branch", "-D", "--", branch]);

export type WorktreeLoss = {
  // 커밋 안 된 파일 수
  readonly uncommitted: number;
  // 원격에 올리지 않은 커밋 수 (upstream이 없으면 기준 대비 커밋 수)
  readonly unpushed: number;
};

/**
 * 보관·삭제로 잃는 것 (설계 6.5 확인 문구)
 * @param baseRef - upstream이 없을 때 비교할 기준
 */
export const worktreeLoss = async (path: string, baseRef: string | null): Promise<WorktreeLoss> => {
  const status = await runGit(path, ["status", "--porcelain", "--untracked-files=all"]);
  const upstream = await runGit(path, ["rev-list", "--count", "@{u}..HEAD"]);
  const local = !upstream.ok && baseRef ? await runGit(path, ["rev-list", "--count", `${baseRef}..HEAD`]) : null;
  const count = upstream.ok ? upstream.value.stdout : local?.ok ? local.value.stdout : "0";
  return {
    uncommitted: status.ok ? status.value.stdout.split("\n").filter(Boolean).length : 0,
    unpushed: Number(count.trim()) || 0,
  };
};
