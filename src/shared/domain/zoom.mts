// 앱 확대 단계 (⌘+·⌘−·⌘0): 90% 아래로는 줄이지 않음 — 타이틀 바 신호등 자리(80px×배율)가 신호등(약 68px)보다 좁아짐
export const ZOOM_STEPS: readonly number[] = [0.9, 1, 1.1, 1.25, 1.5];

export type ZoomCommand = "in" | "out" | "reset";

/**
 * 다음 확대 배율 (단계 사이 값이면 가장 가까운 단계부터)
 * @returns 끝 단계면 그대로
 */
export const nextZoom = (current: number, command: ZoomCommand): number => {
  const index = ZOOM_STEPS.reduce<number>(
    (best, step, i) => (Math.abs(step - current) < Math.abs((ZOOM_STEPS[best] ?? 1) - current) ? i : best),
    1,
  );
  const target = command === "reset" ? 1 : command === "in" ? index + 1 : index - 1;
  return command === "reset" ? 1 : (ZOOM_STEPS[Math.min(Math.max(target, 0), ZOOM_STEPS.length - 1)] ?? 1);
};

// 타이틀 바(44px)가 배율만큼 커질 때 신호등(약 18px)을 세로 가운데에 (100%에서 y 13)
export const TITLEBAR_PX = 44;
export const trafficLightYOf = (zoom: number): number => Math.round((TITLEBAR_PX * zoom - 18) / 2);
