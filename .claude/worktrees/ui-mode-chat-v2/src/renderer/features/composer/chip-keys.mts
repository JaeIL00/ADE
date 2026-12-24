// 첨부 칩 키보드 (목업 07-02): 입력창 맨 앞 ← → 마지막 칩, 칩 사이 ←→, 마지막 칩에서 →·Esc → 입력창, ⌫·⌦ 제거

export type ChipKeyAction = {
  // 옮길 곳: 칩 순번(제거 전 기준) · 입력창 · 그대로
  readonly focus: number | "input" | null;
  readonly remove: boolean;
};

/**
 * 칩에서 누른 키
 * @param index - 지금 칩 순번, count - 칩 수
 * @param removable - 지울 수 있는 칩 (보고 있는 파일 카드는 끄고 켜기라 지우지 않음)
 * @returns 처리하지 않는 키는 null
 */
export const chipKeyAction = (key: string, index: number, count: number, removable: boolean): ChipKeyAction | null =>
  key === "ArrowLeft"
    ? { focus: index > 0 ? index - 1 : null, remove: false }
    : key === "ArrowRight"
      ? { focus: index + 1 < count ? index + 1 : "input", remove: false }
      : key === "Escape"
        ? { focus: "input", remove: false }
        : (key === "Backspace" || key === "Delete") && removable
          ? // 지우기 전에 옮김: 앞 칩, 첫 칩이면 다음 칩(지우면 그 자리로 옴), 하나뿐이면 입력창
            { focus: index > 0 ? index - 1 : count > 1 ? 1 : "input", remove: true }
          : null;

// 입력창에서 칩으로: 커서가 맨 앞이고 선택이 없을 때의 ← (그 밖에는 글 안에서 커서 이동)
export const entersChips = (
  key: string,
  selectionStart: number,
  selectionEnd: number,
  modified: boolean,
  chipCount: number,
): boolean => key === "ArrowLeft" && !modified && selectionStart === 0 && selectionEnd === 0 && chipCount > 0;
