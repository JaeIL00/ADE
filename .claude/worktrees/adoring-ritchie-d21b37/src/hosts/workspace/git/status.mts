import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { GitStatus } from "#shared/domain/git.mts";
import { type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { type GitError, runGit } from "./run.mts";
import { limitStatusFiles, parseStatusV2 } from "./status-parser.mts";

// git 실행 오류 → 경계 오류 (원인 + 다음 행동)
export const gitErrorToIpc = (error: GitError) =>
  error.kind === "notFound"
    ? ipcError("GIT_NOT_FOUND", "git을 찾을 수 없습니다. Xcode Command Line Tools를 설치한 뒤 다시 시도하세요.")
    : ipcError("GIT_FAILED", error.message);

// 원격 목록 캐시 (저장소 → .git/config 수정 시각 + 원격 없음 여부): stage·저장마다 오는 상태 갱신이
// 매번 git remote 프로세스를 띄우지 않게. 원격을 더하거나 지우면 config가 바뀌어 다시 확인
const remoteCache = new Map<string, { readonly stamp: number; readonly none: boolean }>();

const configStamp = (root: string): Promise<number | null> =>
  stat(join(root, ".git", "config")).then(
    (info) => info.mtimeMs,
    // 워크트리(.git이 파일)·저장소 아님: 캐시 없이 매번 확인
    () => null,
  );

// 원격이 하나도 없는지: 없으면 "브랜치 게시"·"커밋 & 푸시"가 반드시 실패
const lacksRemote = async (root: string): Promise<boolean> => {
  const stamp = await configStamp(root);
  const cached = stamp === null ? undefined : remoteCache.get(root);
  return cached?.stamp === stamp
    ? cached.none
    : runGit(root, ["remote"]).then((remotes) => {
        const none = remotes.ok && remotes.value.stdout.trim() === "";
        stamp !== null && remoteCache.set(root, { stamp, none });
        return none;
      });
};

/**
 * 저장소 상태 (untracked 폴더 안 파일까지 개별 경로, 파일 수는 상한까지)
 * @returns 상태, 저장소가 아니면 { notRepo: true }
 */
export const gitStatus = async (root: string): Promise<IpcResult<GitStatus | { readonly notRepo: true }>> => {
  const [result, noRemote] = await Promise.all([
    runGit(root, ["status", "--porcelain=v2", "-z", "--branch", "--untracked-files=all"]),
    lacksRemote(root),
  ]);
  return result.ok
    ? ok({ ...limitStatusFiles(parseStatusV2(result.value.stdout)), ...(noRemote ? { noRemote: true as const } : {}) })
    : result.error.kind === "notRepo"
      ? ok({ notRepo: true as const })
      : err(gitErrorToIpc(result.error));
};
