import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { runGit } from "./git/run.mts";

// git 저장소가 아닐 때 훑지 않는 폴더와 최대 파일 수 (직접 훑기만: git 목록은 새 파일이 앞이라 자르면 추적 파일을 잃음)
const SKIP_DIRS: ReadonlySet<string> = new Set(["node_modules", ".git", "dist", "out", "build", ".next"]);
const MAX_FILES = 20_000;

// 폴더를 직접 훑기 (git 저장소가 아닐 때, 너비 우선으로 상한까지)
const walk = async (root: string): Promise<readonly string[]> => {
  const step = async (dirs: readonly string[], found: readonly string[]): Promise<readonly string[]> => {
    const entries = await Promise.all(
      dirs.map(async (dir) =>
        (await readdir(join(root, dir), { withFileTypes: true }).catch(() => [])).map((dirent) => ({
          path: dir ? `${dir}/${dirent.name}` : dirent.name,
          dir: dirent.isDirectory(),
          skip: SKIP_DIRS.has(dirent.name),
        })),
      ),
    );
    const flat = entries.flat();
    const files = [...found, ...flat.filter((entry) => !entry.dir).map((entry) => entry.path)];
    const next = flat.filter((entry) => entry.dir && !entry.skip).map((entry) => entry.path);
    return next.length === 0 || files.length >= MAX_FILES ? files.slice(0, MAX_FILES) : step(next, files);
  };
  return step([""], []);
};

/**
 * 프로젝트 파일 목록 (@ 멘션, UX 4): git 저장소면 추적 + 무시되지 않은 새 파일, 아니면 직접 훑기
 * @returns 루트 기준 경로
 */
export const listProjectFiles = async (root: string): Promise<readonly string[]> => {
  const result = await runGit(root, ["ls-files", "--cached", "--others", "--exclude-standard", "--deduplicate", "-z"]);
  return result.ok ? result.value.stdout.split("\0").filter(Boolean) : walk(root);
};
