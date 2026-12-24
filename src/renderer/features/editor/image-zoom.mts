// 이미지 미리보기 확대 (ED-04, 목업 04-06): 10~800%, 한 단계 ×1.25, 메뉴 프리셋

export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 8;
const STEP = 1.25;
export const ZOOM_PRESETS: readonly number[] = [0.25, 0.5, 1, 2, 4];

type Size = { readonly width: number; readonly height: number };

const clamp = (scale: number): number => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, scale));

// 맞춤 배율: 영역 안에 다 들어오는 만큼 (작은 이미지는 키우지 않음)
export const fitScale = (natural: Size, box: Size): number =>
  natural.width > 0 && natural.height > 0 && box.width > 0 && box.height > 0
    ? Math.min(1, box.width / natural.width, box.height / natural.height)
    : 1;

// 한 단계 확대·축소 (범위 안으로)
export const stepZoom = (scale: number, direction: 1 | -1): number =>
  clamp(direction > 0 ? scale * STEP : scale / STEP);

// 31% · 100% · 12.5%처럼 짧게 (1% 아래 소수 한 자리)
export const zoomText = (scale: number): string => {
  const percent = scale * 100;
  return `${percent < 10 ? percent.toFixed(1).replace(/\.0$/, "") : Math.round(percent)}%`;
};
