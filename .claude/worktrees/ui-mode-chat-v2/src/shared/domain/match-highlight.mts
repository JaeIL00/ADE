// 검색 결과에서 일치한 글자 범위 (목업 03-05: 일치 글자 굵게) — 순위(file-search·palette)와 같은 기준으로

// [시작, 끝) 글자 위치
export type MatchRange = readonly [number, number];

// 대소문자 무시 부분 문자열 한 곳
const substringRanges = (text: string, needle: string): readonly MatchRange[] | null => {
  const index = text.toLowerCase().indexOf(needle);
  return index < 0 ? null : [[index, index + needle.length]];
};

// 이웃한 위치를 한 범위로
const mergePositions = (positions: readonly number[]): readonly MatchRange[] =>
  positions.reduce<readonly MatchRange[]>((ranges, at) => {
    const last = ranges.at(-1);
    return last && last[1] === at ? [...ranges.slice(0, -1), [last[0], at + 1]] : [...ranges, [at, at + 1]];
  }, []);

// 글자 순서 일치 (앞에서부터 처음 맞는 글자)
const subsequenceRanges = (text: string, needle: string): readonly MatchRange[] | null => {
  const lower = text.toLowerCase();
  const found = [...needle].reduce<{ readonly from: number; readonly at: readonly number[] } | null>(
    (acc, char) =>
      acc === null
        ? null
        : ((index) => (index < 0 ? null : { from: index + 1, at: [...acc.at, index] }))(lower.indexOf(char, acc.from)),
    { from: 0, at: [] },
  );
  return found && mergePositions(found.at);
};

/**
 * 이름·명령·대화 제목: 부분 문자열 (팔레트 filterByLabel과 같음)
 * @returns 일치 범위, 검색어가 없거나 안 맞으면 빈 배열
 */
export const labelMatch = (text: string, query: string): readonly MatchRange[] =>
  query === "" ? [] : (substringRanges(text, query.toLowerCase()) ?? []);

// 범위를 [from, to) 구간으로 자르고 from만큼 당김
const clip = (ranges: readonly MatchRange[], from: number, to: number): readonly MatchRange[] =>
  ranges.flatMap(([start, end]): MatchRange[] => {
    const a = Math.max(start, from);
    const b = Math.min(end, to);
    return a < b ? [[a - from, b - from]] : [];
  });

/**
 * 파일 경로: 파일명 > 경로 > 글자 순서 (rankPaths 순위와 같은 기준), 파일명·폴더로 나눠 돌려줌
 * @returns name - 파일명 안 범위, dir - 폴더 경로 안 범위
 */
export const pathMatch = (
  path: string,
  query: string,
): { readonly name: readonly MatchRange[]; readonly dir: readonly MatchRange[] } => {
  const needle = query.toLowerCase();
  const cut = path.lastIndexOf("/");
  const nameStart = cut + 1;
  const inName = needle === "" ? null : substringRanges(path.slice(nameStart), needle);
  const ranges = inName
    ? inName.map(([start, end]): MatchRange => [start + nameStart, end + nameStart])
    : needle === ""
      ? []
      : (substringRanges(path, needle) ?? subsequenceRanges(path, needle) ?? []);
  return { name: clip(ranges, nameStart, path.length), dir: cut < 0 ? [] : clip(ranges, 0, cut) };
};

/**
 * 글자 순서 검색(브랜치 메뉴 fuzzy와 같은 기준): 이어진 부분 문자열이 있으면 그것, 없으면 순서대로 맞은 글자
 * @returns 일치 범위, 검색어가 없거나 안 맞으면 빈 배열
 */
export const fuzzyMatch = (text: string, query: string): readonly MatchRange[] => {
  const needle = query.toLowerCase();
  return needle === "" ? [] : (substringRanges(text, needle) ?? subsequenceRanges(text, needle) ?? []);
};
