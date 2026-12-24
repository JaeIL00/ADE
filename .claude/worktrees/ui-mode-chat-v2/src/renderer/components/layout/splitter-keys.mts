// 스플리터 키보드 조절 (DS 10.5): 방향키 16px, ⇧와 함께 64px
export const SPLITTER_STEP = 16;
export const SPLITTER_STEP_LARGE = 64;

/**
 * 키 → 경계 이동량 (px, 오른쪽·아래가 +). 해당 방향 키가 아니면 null
 */
export const splitterKeyDelta = (
  key: string,
  shift: boolean,
  orientation: "horizontal" | "vertical",
): number | null => {
  const step = shift ? SPLITTER_STEP_LARGE : SPLITTER_STEP;
  const [back, forward] = orientation === "horizontal" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
  return key === forward ? step : key === back ? -step : null;
};
