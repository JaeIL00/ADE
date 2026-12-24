/**
 * 최근 연속 종료 기록 갱신 (재시작 폭주 방지: Host·Renderer 공용)
 * @param windowMs - 이 시간 안의 기록만 셈
 * @returns 창 안의 기록 + 이번 시각 (길이가 상한을 넘으면 복구 중단)
 */
export const recordCrash = (crashes: readonly number[], now: number, windowMs: number): readonly number[] =>
  [...crashes, now].filter((time) => now - time < windowMs);
