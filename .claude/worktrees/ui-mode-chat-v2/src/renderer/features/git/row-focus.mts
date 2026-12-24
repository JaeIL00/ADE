import { focusLost } from "../../lib/focus-fallback.mts";

// 행이 사라질 때까지 기다리는 최대 시간 (Git 상태 다시 읽기가 끝나야 행이 옮겨감)
const WAIT_MS = 5000;

// 같은 목록에서 이어받기: 같은 순번(없으면 마지막) 행의 같은 동작 버튼, 없으면 행의 첫 버튼
// 동작 버튼은 행에 포커스가 있을 때만 보이므로(display:none) 행 버튼에 먼저 포커스
const focusNext = (list: Element, index: number, label: string): boolean => {
  const rows = [...list.children].filter((child) => child.tagName === "LI");
  const row = rows[Math.min(index, rows.length - 1)];
  const buttons = row ? [...row.querySelectorAll<HTMLElement>("button")] : [];
  const same = buttons.find((button) => button.getAttribute("aria-label")?.endsWith(` ${label}`));
  buttons[0]?.focus();
  same?.focus();
  return buttons.length > 0;
};

/**
 * 행 동작(stage·unstage 등)으로 행이 목록에서 사라지면 다음 행의 같은 동작으로 포커스 (VS Code 소스 제어처럼 ⏎를 이어 누름)
 * 목록이 비면 fallback (커밋 메시지)
 * @param button - 누른 동작 버튼
 * @param label - 동작 이름 (aria-label 끝부분)
 */
export const keepFocusInList = (button: HTMLElement, label: string, fallback: () => void): void => {
  const row = button.closest("li");
  const list = row?.parentElement;
  const root = list?.closest("[data-component=GitPanel]") ?? document.body;
  const index = row && list ? [...list.children].indexOf(row) : -1;
  // 행이 빠진 다음 프레임에 (다른 요소가 포커스를 받았으면 그대로)
  const handOff = (): void => {
    const moved = focusLost() && list?.isConnected === true && focusNext(list, index, label);
    focusLost() && !moved && fallback();
  };
  const observer =
    row && list
      ? new MutationObserver(() => {
          const removed = !row.isConnected;
          removed && observer?.disconnect();
          removed && requestAnimationFrame(handOff);
        })
      : null;
  observer?.observe(root, { childList: true, subtree: true });
  setTimeout(() => observer?.disconnect(), WAIT_MS);
};
