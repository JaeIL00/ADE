import type { FsChange, FsChangeType } from "#shared/domain/fs-events.mts";

type PathSpan = { readonly first: FsChangeType; readonly last: FsChangeType };

// 묶음 전 존재 여부 × 묶음 후 존재 여부 → 최종 변경 (둘 다 없으면 null)
const netChange = ({ first, last }: PathSpan): FsChangeType | null => {
  const existedBefore = first !== "create";
  const existsAfter = last !== "delete";
  return existedBefore ? (existsAfter ? "update" : "delete") : existsAfter ? "create" : null;
};

/**
 * 같은 경로의 이벤트를 최종 상태 하나로 합침 (경로가 처음 나온 순서 유지)
 * @param events - 시간순 원시 이벤트
 * @returns 합친 변경 목록
 */
export const coalesce = (events: readonly FsChange[]): readonly FsChange[] => {
  const spans = events.reduce(
    (acc, { type, path }) => acc.set(path, { first: acc.get(path)?.first ?? type, last: type }),
    new Map<FsChange["path"], PathSpan>(),
  );
  return [...spans].flatMap(([path, span]) => {
    const type = netChange(span);
    return type ? [{ type, path }] : [];
  });
};
