// 모든 작업 공간 그리드 배치 (설계 v0.4 4.7): 작업 공간 수에 맞춰 화면을 꽉 채우고, 최소 크기 아래로는 세로 스크롤

export type GridSize = { readonly width: number; readonly height: number };

export type GridLayout = {
  readonly cols: number;
  readonly rows: number;
  // 칸 높이 (px): 화면에 다 들어가면 높이를 꽉 채운 값, 넘치면 보이는 줄 수로 나눈 값
  readonly cellHeight: number;
  readonly scroll: boolean;
};

// 칸 최소 크기: 대화 몇 턴과 승인 카드가 읽히는 크기
export const GRID_MIN: GridSize = { width: 420, height: 320 };

// 칸 사이 간격 (px, --space-3)
export const GRID_GAP = 12;

// 칸 비율 목표 (가로:세로 4:3) · 빈칸 하나의 벌점 (빈칸이 많은 배치보다 비율이 조금 어긋난 배치가 나음)
const IDEAL_ASPECT = 4 / 3;
const EMPTY_PENALTY = 0.5;

// n칸을 cols열로 놓을 때 줄 수
const rowsOf = (count: number, cols: number): number => Math.ceil(count / cols);

// gap을 뺀 한 칸 길이
const spanOf = (total: number, parts: number, gap: number): number => (total - (parts - 1) * gap) / parts;

/**
 * 그리드 배치 (순수 함수)
 * @param count - 칸 수 (작업 공간 수)
 * @param viewport - 그리드 영역 크기
 * @returns 열·줄 수, 칸 높이, 스크롤 여부
 */
export const gridLayoutOf = (
  count: number,
  viewport: GridSize,
  gap: number = GRID_GAP,
  min: GridSize = GRID_MIN,
): GridLayout => {
  const n = Math.max(count, 1);
  const maxCols = Math.max(1, Math.min(n, Math.floor((viewport.width + gap) / (min.width + gap))));
  // 화면에 다 들어가는 열 수 (줄 높이가 최소 이상)
  const fitting = Array.from({ length: maxCols }, (_, index) => index + 1).filter(
    (cols) => spanOf(viewport.height, rowsOf(n, cols), gap) >= min.height,
  );
  const scoreOf = (cols: number): number => {
    const rows = rowsOf(n, cols);
    const aspect = spanOf(viewport.width, cols, gap) / Math.max(spanOf(viewport.height, rows, gap), 1);
    return Math.abs(aspect - IDEAL_ASPECT) + (cols * rows - n) * EMPTY_PENALTY;
  };
  const best = fitting.reduce<number | null>(
    (picked, cols) => (picked === null || scoreOf(cols) < scoreOf(picked) ? cols : picked),
    null,
  );
  const visibleRows = Math.max(1, Math.floor((viewport.height + gap) / (min.height + gap)));
  return best !== null
    ? { cols: best, rows: rowsOf(n, best), cellHeight: spanOf(viewport.height, rowsOf(n, best), gap), scroll: false }
    : {
        cols: maxCols,
        rows: rowsOf(n, maxCols),
        cellHeight: Math.max(min.height, spanOf(viewport.height, visibleRows, gap)),
        scroll: true,
      };
};

/**
 * 칸을 줄로 나눔 (마지막 줄은 남는 너비를 나눠 채움 — 빈칸 없음)
 */
export const gridRowsOf = <T,>(items: readonly T[], cols: number): readonly (readonly T[])[] =>
  Array.from({ length: Math.ceil(items.length / Math.max(cols, 1)) }, (_, row) =>
    items.slice(row * cols, row * cols + cols),
  );
