// 목록 키보드 (DS 11.0, WAI-ARIA 목록·macOS 목록 보기): ↑↓ 이웃 행 · Home/End 처음·끝 — 앱의 모든 행 목록이 같은 키로
// 끝에서는 멈춤 (처음↔끝으로 돌지 않음: 어디가 끝인지 알 수 있게)

/**
 * 키 → 옮겨 갈 행 위치
 * @param key - KeyboardEvent.key · index - 지금 행(없으면 -1) · count - 행 수
 * @returns 옮겨 갈 위치, 움직이지 않으면 null
 */
export const listKeyIndex = (key: string, index: number, count: number): number | null => {
  const target =
    key === "ArrowDown"
      ? index + 1
      : key === "ArrowUp"
        ? index - 1
        : key === "Home"
          ? 0
          : key === "End"
            ? count - 1
            : null;
  return target === null || index < 0 || count === 0 || target < 0 || target >= count || target === index
    ? null
    : target;
};

/**
 * 목록 컨테이너의 keydown에서: 포커스가 있는 행(selector)에서 이웃 행으로 포커스 이동
 * @param selector - 행 버튼 선택자 (예: "[data-list-row]")
 */
export const moveListFocus = (event: React.KeyboardEvent<HTMLElement>, selector: string): void => {
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(selector)];
  const next = listKeyIndex(event.key, rows.indexOf(event.target as HTMLElement), rows.length);
  next !== null && event.preventDefault();
  next !== null && rows[next]?.focus();
};
