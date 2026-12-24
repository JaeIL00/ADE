/**
 * 점진적 공개에서 숨길 개수: 숨길 양이 최소치보다 적으면 접지 않음 ("1개 더 보기"처럼 클릭이 내용보다 비싼 경우 방지)
 * @param total - 전체 개수
 * @param limit - 접었을 때 보일 개수
 * @param minHidden - 접기 위한 최소 숨김 개수
 * @returns 숨길 개수 (0이면 모두 보임)
 */
export const hiddenCount = (total: number, limit: number, minHidden: number): number =>
  total - limit >= minHidden ? total - limit : 0;
