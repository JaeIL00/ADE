import { type Result, err, ok } from "#shared/result.mts";
import { runGit } from "./run.mts";

// 작업 공간 마무리 git 동작 (설계 6.5): 기준 반영 · 기준 브랜치에 병합

export type SyncResult = { readonly conflict: boolean; readonly files: readonly string[] };

const lines = async (cwd: string, args: readonly string[]): Promise<readonly string[]> => {
  const result = await runGit(cwd, args);
  return result.ok
    ? result.value.stdout
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    : [];
};

// 충돌 파일 (병합 중 unmerged)
const conflictFiles = (cwd: string): Promise<readonly string[]> =>
  lines(cwd, ["diff", "--name-only", "--diff-filter=U"]);

/**
 * 기준 반영: 작업 공간 브랜치에 기준 브랜치를 merge(기본) 또는 rebase
 * @param baseRef - 기준 커밋 참조 (원격 추적 브랜치가 있으면 그쪽)
 * @returns 충돌이면 conflict + 파일 (기존 충돌 해결 흐름으로)
 */
export const syncWithBase = async (
  path: string,
  baseRef: string,
  mode: "merge" | "rebase",
): Promise<Result<SyncResult, string>> => {
  const dirty = await lines(path, ["status", "--porcelain", "--untracked-files=no"]);
  const result =
    dirty.length > 0
      ? null
      : await runGit(path, mode === "merge" ? ["merge", "--no-edit", baseRef] : ["rebase", baseRef]);
  const files = result && !result.ok ? await conflictFiles(path) : [];
  return dirty.length > 0
    ? err("커밋하지 않은 변경이 있습니다. 커밋하거나 정리한 뒤 반영하세요.")
    : result?.ok
      ? ok({ conflict: false, files: [] })
      : files.length > 0
        ? ok({ conflict: true, files })
        : err(result && !result.ok ? result.error.message : "반영하지 못했습니다.");
};

export type MergePreview = { readonly base: string; readonly commits: number; readonly files: number };

/**
 * 병합 미리보기: 저장소 폴더 작업 공간이 기준 브랜치에 있고 깨끗해야 함 (설계 6.5)
 * @returns 막히면 이유
 */
export const mergePreview = async (
  repo: string,
  branch: string,
  base: string,
): Promise<Result<MergePreview, string>> => {
  const [current = ""] = await lines(repo, ["symbolic-ref", "--short", "-q", "HEAD"]);
  const dirty = await lines(repo, ["status", "--porcelain", "--untracked-files=no"]);
  const [count = "0"] = await lines(repo, ["rev-list", "--count", `${base}..${branch}`]);
  const files = await lines(repo, ["diff", "--name-only", `${base}...${branch}`]);
  return current !== base
    ? err(
        `${base}에 병합하려면 ${base} 브랜치 작업 공간이 필요합니다. 지금 ${current || "분리된 HEAD"} 작업 공간을 ${base}로 전환한 뒤 병합하세요.`,
      )
    : dirty.length > 0
      ? err(`${base} 작업 공간에 커밋하지 않은 변경이 있습니다. 정리한 뒤 병합하세요.`)
      : Number(count) === 0
        ? err(`${base}에 없는 커밋이 없습니다.`)
        : ok({ base, commits: Number(count), files: files.length });
};

/**
 * 기준 브랜치에 병합 (그 브랜치가 열린 저장소 폴더에서): --no-ff 기본, squash 설정
 */
export const mergeIntoBase = async (
  repo: string,
  branch: string,
  mode: "no-ff" | "squash",
): Promise<Result<SyncResult, string>> => {
  const result = await runGit(
    repo,
    mode === "no-ff" ? ["merge", "--no-ff", "--no-edit", branch] : ["merge", "--squash", branch],
  );
  const committed =
    result.ok && mode === "squash" ? await runGit(repo, ["commit", "--no-edit", "-m", `Squash ${branch}`]) : result;
  const files = !result.ok ? await conflictFiles(repo) : [];
  return committed.ok
    ? ok({ conflict: false, files: [] })
    : files.length > 0
      ? ok({ conflict: true, files })
      : err(committed.ok ? "" : committed.error.message);
};

/**
 * 커밋하지 않은 변경 가져오기 (설계 6.6 분기): 추적 파일은 stash 커밋으로 옮겨 적용, 추적 안 된 파일은 복사
 * 원본 작업 트리는 건드리지 않음 (stash create는 목록에 남기지 않음)
 * @returns 옮긴 파일 수
 */
export const carryChanges = async (
  source: string,
  target: string,
  copyFile: (from: string, to: string) => Promise<void>,
): Promise<Result<number, string>> => {
  const stash = await lines(source, ["stash", "create"]);
  const hash = stash[0] ?? null;
  const applied = hash ? await runGit(target, ["stash", "apply", hash]) : null;
  const tracked = hash ? await lines(target, ["diff", "--name-only", "HEAD"]) : [];
  const untracked = await lines(source, ["ls-files", "--others", "--exclude-standard"]);
  await Promise.all(untracked.map((path) => copyFile(`${source}/${path}`, `${target}/${path}`)));
  return applied && !applied.ok ? err(applied.error.message) : ok(tracked.length + untracked.length);
};

// 지금 HEAD 커밋 (분기 출발점)
export const headOf = async (path: string): Promise<string | null> =>
  (await lines(path, ["rev-parse", "HEAD"]))[0] ?? null;
