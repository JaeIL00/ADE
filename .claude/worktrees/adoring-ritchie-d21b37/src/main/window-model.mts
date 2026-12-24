// 메인 창 목록에서 쓰는 순수 계산 (여러 창, VS Code처럼 창마다 프로젝트 하나)

export type WindowEntryView = { readonly id: number; readonly root: string | null };

type Bounds = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
type Area = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

// 새 창을 기준 창에서 비켜 놓는 간격 (macOS 창 계단식 배치)
export const CASCADE_OFFSET = 28;

/**
 * 프로젝트가 이미 열린 창 찾기
 * @param exceptId - 제외할 창 (요청한 창 자신)
 * @returns 창 id, 없으면 null
 */
export const windowWithRoot = (
  entries: readonly WindowEntryView[],
  root: string,
  exceptId: number | null = null,
): number | null => entries.find((entry) => entry.id !== exceptId && entry.root === root)?.id ?? null;

/**
 * 명령을 받을 창: 지정한 창 → 마지막으로 포커스한 창 → 첫 창
 * @returns 창 id, 창이 없으면 null
 */
export const targetWindowOf = (
  ids: readonly number[],
  preferred: number | null,
  lastFocused: number | null,
): number | null =>
  [preferred, lastFocused].find((id): id is number => id !== null && ids.includes(id)) ?? ids[0] ?? null;

/**
 * 계단식 위치: 기준 창에서 오른쪽 아래로, 화면 밖으로 나가면 작업 영역 왼쪽 위로
 * @param from - 기준 창 크기·위치 (없으면 null → 기본 위치)
 * @param area - 기준 창이 있는 화면의 작업 영역
 */
export const cascadePosition = (
  from: Bounds | null,
  area: Area | null,
): { readonly x: number; readonly y: number } | null => {
  const next = from ? { x: from.x + CASCADE_OFFSET, y: from.y + CASCADE_OFFSET } : null;
  const fits =
    next && from && area
      ? next.x + from.width <= area.x + area.width && next.y + from.height <= area.y + area.height
      : true;
  return next && area && !fits ? { x: area.x, y: area.y } : next;
};

/**
 * 창 URL: 열 프로젝트가 있으면 ?root= 로 전달
 * @param base - 개발 서버 URL 또는 앱 index.html
 */
export const windowUrlOf = (base: string, root: string | null): string =>
  root ? `${base}?${new URLSearchParams({ root }).toString()}` : base;
