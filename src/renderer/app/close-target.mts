// ⌘W가 닫을 대상: 포커스가 편집기면 편집기 탭, 터미널이면 터미널 탭, 그 밖(대화·탐색기·시작 화면)은 창
export type CloseTarget = "editor" | "terminal" | "window";

/**
 * @param inEditor - 포커스가 편집기 영역 안이고 열린 탭이 있음
 * @param inTerminal - 포커스가 터미널 안이고 열린 터미널이 있음
 */
export const closeTargetOf = (inEditor: boolean, inTerminal: boolean): CloseTarget =>
  inEditor ? "editor" : inTerminal ? "terminal" : "window";
