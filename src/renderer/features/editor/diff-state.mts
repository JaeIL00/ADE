import type { EditorDiff } from "../../stores/editor.mts";

// diff 탭이 비교하는 상태: 비교할 내용 없음 · 두 쪽이 같음 · 바뀜
export type DiffState = "missing" | "unchanged" | "changed";

/**
 * 비교 상태 (커밋·충돌 비교는 늘 바뀜으로 봄 — 고정된 사본)
 * missing: stage에도 작업 트리에도 없음(지워졌거나 만들어진 적 없음) — 빈 편집기 두 개와 [파일 stage]가 뜨던 경우
 * unchanged: stage와 작업 트리가 같음(이미 stage·커밋됨) — 변경이 없는데 [파일 stage]가 남던 경우
 */
export const diffStateOf = (diff: Pick<EditorDiff, "original" | "modified" | "commit" | "conflict">): DiffState =>
  diff.commit || diff.conflict
    ? "changed"
    : diff.original === null && diff.modified === null
      ? "missing"
      : diff.original === diff.modified
        ? "unchanged"
        : "changed";

// 수정본 기준 변경 범위 (줄 번호, 양끝 포함)
export type ChangeRange = { readonly start: number; readonly end: number };

/**
 * Monaco 줄 변경 → 수정본 범위: 지우기만 한 변경(끝 0)은 지운 자리 앞뒤 줄 (이동하면 커서가 그 다음 줄에 섬)
 * @param changes - DiffEditor.getLineChanges()
 */
export const changeRangesOf = (
  changes: readonly { readonly modifiedStartLineNumber: number; readonly modifiedEndLineNumber: number }[],
): readonly ChangeRange[] =>
  changes.map((change) =>
    change.modifiedEndLineNumber === 0
      ? { start: Math.max(1, change.modifiedStartLineNumber), end: change.modifiedStartLineNumber + 1 }
      : { start: change.modifiedStartLineNumber, end: change.modifiedEndLineNumber },
  );

// 변경 이동 캡슐 (목업 04-10 "2 / 4"): 커서가 든 변경 순번(없으면 null)과 전체 수
export type ChangePosition = { readonly index: number | null; readonly total: number };

/**
 * 커서 줄이 몇 번째 변경 안에 있는지
 * @param ranges - 수정본 변경 범위 (위에서 아래 순)
 * @param line - 수정본 커서 줄
 */
export const changePositionOf = (ranges: readonly ChangeRange[], line: number): ChangePosition => {
  const found = ranges.findIndex((range) => line >= range.start && line <= range.end);
  return { index: found >= 0 ? found + 1 : null, total: ranges.length };
};

// 캡슐 글 "2 / 4" — 변경 밖이면 "– / 4" (모양이 같아 폭이 흔들리지 않게)
export const changePositionText = ({ index, total }: ChangePosition): string => `${index ?? "–"} / ${total}`;

// 읽기 프로그램 이름 "변경 4개 중 2번째" · "변경 4개"
export const changePositionLabel = ({ index, total }: ChangePosition): string =>
  index === null ? `변경 ${total}개` : `변경 ${total}개 중 ${index}번째`;
