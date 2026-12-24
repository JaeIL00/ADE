// 이름이 같은 탭 구분 (VS Code처럼): 이름이 겹칠 때만 서로를 가르는 가장 짧은 상위 폴더 꼬리를 붙임
// 예: src/a/index.ts · src/b/index.ts → "a" · "b", 그래도 겹치면 한 단계씩 더 ("x/a" · "y/a")

const dirsOf = (path: string): readonly string[] => path.split("/").slice(0, -1);
const nameOf = (path: string): string => path.split("/").at(-1) ?? path;

// 경로들 각각의 꼬리 k단계 (폴더가 모자라면 있는 만큼, 루트 파일은 "루트")
const tailOf = (path: string, depth: number): string => {
  const dirs = dirsOf(path);
  return dirs.length === 0 ? "루트" : dirs.slice(-depth).join("/");
};

// 모두 서로 다를 때까지 늘린 깊이 (가장 깊은 폴더 수가 상한)
const depthToDistinguish = (paths: readonly string[]): number => {
  const max = Math.max(1, ...paths.map((path) => dirsOf(path).length));
  return (
    Array.from({ length: max }, (_, index) => index + 1).find(
      (depth) => new Set(paths.map((path) => tailOf(path, depth))).size === paths.length,
    ) ?? max
  );
};

/**
 * 탭 경로 → 구분 힌트 (겹치지 않으면 힌트 없음)
 * @returns 경로별 힌트 ("components", "a/components", "루트")
 */
export const tabHintsOf = (paths: readonly string[]): ReadonlyMap<string, string> => {
  const unique = [...new Set(paths)];
  const groups = Map.groupBy(unique, nameOf);
  return new Map(
    [...groups.values()]
      .filter((group) => group.length > 1)
      .flatMap((group) => {
        const depth = depthToDistinguish(group);
        return group.map((path) => [path, tailOf(path, depth)] as const);
      }),
  );
};
