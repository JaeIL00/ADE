// 끌어 놓아 순서 바꾸기 계산 (순수 함수): 레일 작업 공간·대화 탭이 같은 규칙으로

// 이만큼 움직여야 끌기로 봄 (그 전에 떼면 그냥 클릭)
export const DRAG_THRESHOLD_PX = 4;

/**
 * 놓을 자리: 포인터보다 가운데가 앞에 있는 항목 수 (0 = 맨 앞, 길이 = 맨 뒤)
 * @param centers - 항목 가운데 좌표 (화면 순서)
 * @param pointer - 포인터 좌표 (같은 축)
 */
export const slotOf = (centers: readonly number[], pointer: number): number =>
  centers.filter((center) => center < pointer).length;

/**
 * 끈 항목을 그 자리로 옮긴 새 순서
 * @param slot - 원래 목록 기준 끼울 자리 (0 ~ 길이)
 * @returns 바뀌지 않으면 같은 배열
 */
export const movedTo = (ids: readonly string[], id: string, slot: number): readonly string[] => {
  const from = ids.indexOf(id);
  const index = slot > from ? slot - 1 : slot;
  const without = ids.filter((item) => item !== id);
  return from < 0 || index === from ? ids : [...without.slice(0, index), id, ...without.slice(index)];
};

// 끄는 동안 자리 표시가 필요 없는 곳 (제자리: 끈 항목 바로 앞·뒤)
export const isNoopSlot = (ids: readonly string[], id: string, slot: number): boolean => {
  const from = ids.indexOf(id);
  return slot === from || slot === from + 1;
};
