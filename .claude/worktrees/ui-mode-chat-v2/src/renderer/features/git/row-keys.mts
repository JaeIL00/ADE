import type { IconConcept } from "../../theme/icons.tsx";

// 행 동작 중 키로 부를 수 있는 것 (아이콘 개념으로 구분 — 같은 개념이면 같은 뜻)
type KeyableAction = { readonly icon: IconConcept };

/**
 * Git 행 키보드 (목업 08-02): Space = stage 토글(Changes는 stage, Staged는 unstage), ⌘⌫ = 변경 취소(확인 대화상자)
 * 변경 취소는 탐색기 휴지통과 같은 ⌘⌫ — 파괴적 파일 동작의 키를 하나로 (맨 ⌫는 실수로 누르기 쉬움)
 * @returns 부를 행 동작, 없으면 null
 */
export const rowKeyAction = <T extends KeyableAction>(
  event: { readonly key: string; readonly metaKey: boolean; readonly ctrlKey: boolean },
  actions: readonly T[],
): T | null => {
  const mod = event.metaKey || event.ctrlKey;
  const wanted: readonly IconConcept[] =
    event.key === " " && !mod ? ["stage", "unstage"] : event.key === "Backspace" && mod ? ["discard"] : [];
  return actions.find((action) => wanted.includes(action.icon)) ?? null;
};
