import type { CommitFile } from "#shared/domain/git.mts";
import { type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { parseCommitFiles } from "./commands.mts";
import { parseNumstat } from "./parsers.mts";
import { runGit } from "./run.mts";

// 브랜치 비교 (설계 6.4.1): 지금 브랜치의 merge-base..HEAD — 커밋된 내용끼리만 (다른 worktree의 작업 중 파일은 읽지 않음)

export type CompareFile = CommitFile & { readonly added: number; readonly deleted: number; readonly binary: boolean };

export type BranchCompare = {
  readonly target: string;
  // 비교 기준 커밋 (diff 왼쪽)
  readonly mergeBase: string;
  readonly head: string;
  readonly commits: number;
  readonly files: readonly CompareFile[];
};

// 원격 추적 브랜치가 있으면 그쪽 (PR에 들어갈 내용 미리 보기와 같게)
const targetRefOf = async (root: string, target: string): Promise<string> =>
  (await runGit(root, ["rev-parse", "--verify", "-q", `refs/remotes/origin/${target}`])).ok
    ? `origin/${target}`
    : target;

const line = async (root: string, args: readonly string[]): Promise<string | null> => {
  const result = await runGit(root, args);
  return result.ok ? result.value.stdout.trim() || null : null;
};

/**
 * 비교 대상과 지금 브랜치의 차이 (파일 목록·줄 수)
 * @param target - 비교 대상 브랜치 (기본은 작업 공간의 기준 브랜치)
 */
export const gitCompare = async (root: string, target: string): Promise<IpcResult<BranchCompare>> => {
  const ref = await targetRefOf(root, target);
  const [mergeBase, head] = await Promise.all([
    line(root, ["merge-base", ref, "HEAD"]),
    line(root, ["rev-parse", "HEAD"]),
  ]);
  const [names, numstat, count] =
    mergeBase && head
      ? await Promise.all([
          runGit(root, ["diff", "--name-status", "-M", "--no-color", mergeBase, head]),
          runGit(root, ["diff", "--numstat", "-z", "-M", mergeBase, head]),
          line(root, ["rev-list", "--count", `${mergeBase}..${head}`]),
        ])
      : [null, null, null];
  const stats = numstat?.ok ? parseNumstat(numstat.value.stdout) : [];
  const files = names?.ok
    ? parseCommitFiles(names.value.stdout).map((file) => {
        const stat = stats.find((entry) => entry.path === file.path);
        return { ...file, added: stat?.added ?? 0, deleted: stat?.deleted ?? 0, binary: stat?.binary ?? false };
      })
    : [];
  return mergeBase && head
    ? ok({ target, mergeBase, head, commits: Number(count ?? 0), files })
    : err(ipcError("GIT_FAILED", `${target}와 공통 조상을 찾지 못했습니다.`));
};
