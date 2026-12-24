import type { ProjectPath } from "#shared/domain/brand.mts";
import type { TreeEntry } from "#shared/domain/fs.mts";
import { parentDirOf } from "../../queries/workspace-events.mts";

// 새 파일 탭 (탭 바 빈 곳 두 번 클릭): 디스크에 없는 탭, 처음 저장할 때 OS 저장 대화상자로 위치를 고름

export const UNTITLED_PREFIX = "제목 없음-";

/**
 * 다음 새 파일 탭 이름: 열린 새 파일 탭이 쓰지 않는 가장 작은 번호
 * @param paths - 열린 새 파일 탭 경로
 */
export const nextUntitledPath = (paths: readonly string[]): ProjectPath => {
  const used = new Set(paths);
  const n = Array.from({ length: paths.length + 1 }, (_, index) => index + 1).find(
    (candidate) => !used.has(`${UNTITLED_PREFIX}${candidate}`),
  );
  return `${UNTITLED_PREFIX}${n ?? paths.length + 1}` as ProjectPath;
};

/**
 * 저장 대화상자를 열 폴더: 탐색기에서 고른 폴더는 그 폴더, 파일은 그 부모, 고른 게 없으면 루트
 * @param selected - 탐색기에서 고른 항목
 * @param siblings - 고른 항목의 부모 폴더 목록 (탐색기가 이미 불러 둔 것, 없으면 파일로 봄)
 */
export const saveDirOf = (selected: ProjectPath | null, siblings: readonly TreeEntry[] | undefined): ProjectPath =>
  selected === null
    ? ("" as ProjectPath)
    : siblings?.find((entry) => entry.path === selected)?.type === "dir"
      ? selected
      : parentDirOf(selected);

/**
 * 저장 대화상자 기본 경로 (절대): 폴더 + 탭 이름
 * @param root - 프로젝트 루트 절대 경로
 */
export const defaultSavePathOf = (root: string, dir: ProjectPath, name: string): string =>
  [root.replace(/\/$/, ""), dir, name].filter(Boolean).join("/");
