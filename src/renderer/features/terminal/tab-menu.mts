import type { ContextMenuItem } from "#shared/ipc/main.contract.mts";

// 터미널 탭 우클릭 동작 (목업 09-03)
export type TerminalTabCommand = "rename" | "duplicate" | "clear" | "interrupt" | "close";

const item = (id: TerminalTabCommand, label: string, extra: Partial<ContextMenuItem> = {}): ContextMenuItem => ({
  type: "item",
  id,
  label,
  ...extra,
});
const SEPARATOR: ContextMenuItem = { type: "separator" };

/**
 * 터미널 탭 우클릭 메뉴: 이름·복제 / 지우기 / 프로세스 종료(실행 중일 때만)·터미널 종료
 * @param running - 셸이 아닌 프로세스가 앞에서 도는지
 */
export const terminalTabMenuItems = (running: boolean): readonly ContextMenuItem[] => [
  item("rename", "이름 변경…"),
  item("duplicate", "탭 복제"),
  SEPARATOR,
  item("clear", "출력 지우기"),
  SEPARATOR,
  item("interrupt", "프로세스 종료", { accelerator: "Ctrl+C", enabled: running }),
  item("close", "터미널 종료", { accelerator: "CmdOrCtrl+W" }),
];

// 메뉴에서 고른 id → 동작 (모르는 id는 무시)
export const terminalTabCommandOf = (id: string | null): TerminalTabCommand | null =>
  id === "rename" || id === "duplicate" || id === "clear" || id === "interrupt" || id === "close" ? id : null;
