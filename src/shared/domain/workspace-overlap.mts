// 겹침 경고 (설계 6.4.2): 두 작업 공간이 기준 대비 같은 파일을 고치면 나중에 병합할 때 충돌

export type Overlap = { readonly path: string; readonly with: readonly string[] };

/**
 * 작업 공간별 겹치는 파일 (정보일 뿐 아무것도 막지 않음)
 * @param changed - 작업 공간 id → 기준 대비 바뀐 파일
 * @returns 작업 공간 id → 겹치는 파일과 같은 파일을 고치는 다른 작업 공간
 */
export const overlapsOf = (changed: ReadonlyMap<string, readonly string[]>): ReadonlyMap<string, readonly Overlap[]> =>
  new Map(
    [...changed].map(([id, paths]) => [
      id,
      paths
        .map((path) => ({
          path,
          with: [...changed].filter(([other, list]) => other !== id && list.includes(path)).map(([other]) => other),
        }))
        .filter((overlap) => overlap.with.length > 0),
    ]),
  );
