import type { ProjectPath } from "#shared/domain/brand.mts";
import { runGit } from "./run.mts";

// status --porcelain -z 출력 → 무시된 폴더 ("!! dist/" → "dist")
export const parseIgnoredDirs = (stdout: string): readonly ProjectPath[] =>
  stdout
    .split("\0")
    .filter((entry) => entry.startsWith("!! ") && entry.endsWith("/"))
    .map((entry) => entry.slice(3, -1) as ProjectPath);

/**
 * 무시 규칙에 걸리는 폴더 (파일 감시 제외용)
 * --ignored=matching: 폴더 자신이 규칙에 맞는 것만 (ls-files --directory는 무시된 것만 든 상위 폴더까지 묶어 보고함)
 * 추적 파일이 든 폴더는 폴더째 나오지 않으므로 제외해도 추적 파일 변경을 놓치지 않음
 * @returns 루트 기준 폴더 경로, 저장소가 아니거나 실패하면 빈 목록
 */
export const listIgnoredDirs = async (root: string): Promise<readonly ProjectPath[]> => {
  const result = await runGit(root, ["status", "--porcelain", "-z", "--ignored=matching", "--untracked-files=normal"]);
  return result.ok ? parseIgnoredDirs(result.value.stdout) : [];
};
