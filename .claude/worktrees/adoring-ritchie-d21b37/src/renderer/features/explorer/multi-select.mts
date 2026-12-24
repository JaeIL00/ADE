import type { ProjectPath } from "#shared/domain/brand.mts";
import type { TreeRowModel } from "./tree-model.mts";

// 행 클릭 방식 (목업 03-02 "다중 선택", Finder·VS Code): ⌘클릭 더하기·빼기 · ⇧클릭 범위 · 그냥 클릭
// ⌃클릭은 macOS에서 우클릭이라 쓰지 않음
export type ClickMode = "single" | "toggle" | "range";

export const clickModeOf = (event: { readonly metaKey: boolean; readonly shiftKey: boolean }): ClickMode =>
  event.shiftKey ? "range" : event.metaKey ? "toggle" : "single";

/**
 * ⌘클릭: 선택에 없으면 더하고 있으면 뺌 (마지막 하나는 남김 — 선택이 비지 않게)
 */
export const toggledSelection = (selection: readonly ProjectPath[], path: ProjectPath): readonly ProjectPath[] =>
  selection.includes(path)
    ? selection.length > 1
      ? selection.filter((item) => item !== path)
      : selection
    : [...selection, path];

/**
 * ⇧클릭: 기준 행부터 누른 행까지 보이는 행 (안내·입력 행 제외). 기준이 안 보이면 누른 행만
 * @param rows - 보이는 행 · anchor - 마지막으로 그냥 클릭·⌘클릭한 행 · target - 누른 행
 */
export const rangeSelection = (
  rows: readonly TreeRowModel[],
  anchor: ProjectPath | null,
  target: ProjectPath,
): readonly ProjectPath[] => {
  const from = rows.findIndex((row) => row.path === anchor);
  const to = rows.findIndex((row) => row.path === target);
  return from < 0 || to < 0
    ? [target]
    : rows
        .slice(Math.min(from, to), Math.max(from, to) + 1)
        .filter((row) => !row.draft && row.note === undefined)
        .map((row) => row.path);
};

/**
 * 동작 대상: 여럿 고른 행 중 하나에서 부르면 고른 것 모두, 아니면 그 행만 (Finder 규칙)
 */
export const targetsOf = (selection: readonly ProjectPath[], path: ProjectPath): readonly ProjectPath[] =>
  selection.length > 1 && selection.includes(path) ? selection : [path];
