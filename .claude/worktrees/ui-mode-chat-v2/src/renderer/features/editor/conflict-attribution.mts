import type { EditorConflict } from "../../stores/editor.mts";

/**
 * 충돌 원인 기억: 한 번 Claude로 밝혀진 충돌은 그 충돌이 바뀌기 전까지 Claude
 * 원인은 최근 턴의 도구로 판정하는데, 새 대화로 턴이 비면 같은 충돌이 "다른 곳에서"로 바뀌었음
 * (파일 변경 알림이 도구 결과보다 먼저 올 수 있어 처음 판정을 고정하지 않고 "Claude가 되면 유지")
 * @returns (충돌, 지금 판정) → 보일 판정
 */
export const createConflictAttribution = (): ((conflict: EditorConflict | null, live: boolean) => boolean) => {
  const known = new WeakSet<EditorConflict>();
  return (conflict, live) => {
    live && conflict && known.add(conflict);
    return conflict !== null && (live || known.has(conflict));
  };
};
