import type { Hunk } from "#shared/domain/git.mts";

export type GutterKind = "added" | "modified" | "deleted";

// 거터 표시 한 칸 (줄 번호는 1부터, 양 끝 포함)
export type GutterMark = {
  readonly kind: GutterKind;
  readonly startLine: number;
  readonly endLine: number;
  readonly className: string;
};

// 삭제는 선이 아닌 자리 표시: 앞 줄 아래 경계, 맨 앞 삭제는 1번 줄 위 경계
export const GUTTER_CLASS: Readonly<Record<GutterKind | "deletedTop", string>> = {
  added: "ml-1 w-1! bg-git-added",
  modified: "ml-1 w-1! bg-git-modified",
  deleted: "ml-1 w-2! border-b-2 border-git-deleted",
  deletedTop: "ml-1 w-2! border-t-2 border-git-deleted",
};

// hunk → 표시 종류 (-U0 기준: 한쪽 줄 수 0이면 순수 추가·삭제)
const kindOf = (hunk: Hunk): GutterKind =>
  hunk.oldLines === 0 ? "added" : hunk.newLines === 0 ? "deleted" : "modified";

/**
 * hunk 목록 → 거터 표시
 * @returns 삭제는 한 줄짜리 (newStart 0이면 1번 줄)
 */
export const gutterMarks = (hunks: readonly Hunk[]): readonly GutterMark[] =>
  hunks.map((hunk) => {
    const kind = kindOf(hunk);
    const start = Math.max(hunk.newStart, 1);
    const top = kind === "deleted" && hunk.newStart === 0;
    return {
      kind,
      startLine: start,
      endLine: kind === "deleted" ? start : start + hunk.newLines - 1,
      className: GUTTER_CLASS[top ? "deletedTop" : kind],
    };
  });

// 줄에 걸친 hunk (거터 클릭 → 인라인 펼침)
export const hunkAtLine = (hunks: readonly Hunk[], line: number): Hunk | null =>
  hunks.find((hunk) => {
    const mark = gutterMarks([hunk])[0];
    return mark !== undefined && line >= mark.startLine && line <= mark.endLine;
  }) ?? null;

// 펼침 영역을 넣을 줄 (이 줄 아래). 맨 앞 삭제는 0 = 첫 줄 위
export const peekAfterLine = (hunk: Hunk): number =>
  hunk.newLines === 0 ? hunk.newStart : hunk.newStart + hunk.newLines - 1;

// 펼침에 보일 이전 내용 (삭제·수정 전 줄)
export const removedLines = (hunk: Hunk): readonly string[] =>
  hunk.lines.filter((line) => line.type === "del").map((line) => line.text);
