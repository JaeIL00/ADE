// 마크다운 분할 보기 동기화 (목업 04-07): 편집기 스크롤 → 미리보기 스크롤, 커서 블록 강조

// 미리보기 블록 위치: 원문 시작 줄 · 미리보기 스크롤 안 위쪽 좌표
export type BlockAnchor = { readonly line: number; readonly top: number };

// 커서 블록 강조 유지 시간 (목업 04-07: 1.2s 뒤 페이드)
export const SYNC_FLASH_MS = 1200;

/**
 * 줄이 속한 블록의 시작 줄 (그 줄 이전에 시작한 블록 중 마지막)
 * @param starts - 블록 시작 줄 (오름차순)
 */
export const blockLineFor = (starts: readonly number[], line: number): number | null =>
  starts.reduce<number | null>((found, start) => (start <= line ? start : found), null);

/**
 * 편집기 맨 위 줄(소수) → 미리보기 scrollTop: 앞뒤 블록 사이를 줄 비율로 보간 (VS Code 미리보기와 같은 방식)
 * @param lineCount - 원문 줄 수 (마지막 블록 뒤 끝점)
 * @param endTop - 미리보기 내용 끝 좌표
 */
export const previewScrollFor = (
  anchors: readonly BlockAnchor[],
  topLine: number,
  lineCount: number,
  endTop: number,
): number => {
  const points: readonly BlockAnchor[] = [{ line: 1, top: 0 }, ...anchors, { line: lineCount + 1, top: endTop }];
  const index = points.reduce((found, point, at) => (point.line <= topLine ? at : found), 0);
  const current = points[index] ?? { line: 1, top: 0 };
  const next = points[index + 1] ?? current;
  const span = Math.max(1, next.line - current.line);
  const ratio = Math.min(1, Math.max(0, (topLine - current.line) / span));
  return Math.max(0, current.top + ratio * (next.top - current.top));
};

/**
 * 블록이 보이게 하는 scrollTop (이미 다 보이면 null — 움직이지 않음). 위에서 1/3 지점에 둠 (목업 04 줄 이동과 같은 규칙)
 */
export const revealScrollFor = (
  block: { readonly top: number; readonly bottom: number },
  view: { readonly top: number; readonly height: number },
): number | null =>
  block.top >= view.top && block.bottom <= view.top + view.height
    ? null
    : Math.max(0, block.top - view.height / 3);
