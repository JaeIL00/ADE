// @ 파일 멘션 검색 (UX 4): 순위 매기기와 입력창 트리거 파싱

// 순위: 작을수록 앞 (파일명 앞부분 > 파일명 포함 > 경로 포함 > 글자 순서 일치)
const scoreOf = (path: string, needle: string): number | null => {
  const lower = path.toLowerCase();
  const name = lower.slice(lower.lastIndexOf("/") + 1);
  const subsequence = [...needle].reduce<number | null>(
    (from, char) => (from === null ? null : ((index) => (index < 0 ? null : index + 1))(lower.indexOf(char, from))),
    0,
  );
  return name.startsWith(needle)
    ? 0
    : name.includes(needle)
      ? 1
      : lower.includes(needle)
        ? 2
        : subsequence !== null
          ? 3
          : null;
};

/**
 * 경로 목록 → 검색 결과
 * @param query - "@" 뒤 글자 (빈 문자열이면 얕은 경로부터)
 * @returns 점수·경로 길이 순 상위 limit개
 */
export const rankPaths = (paths: readonly string[], query: string, limit: number): readonly string[] => {
  const needle = query.toLowerCase();
  return paths
    .flatMap((path) => {
      const score = needle ? scoreOf(path, needle) : 0;
      return score === null ? [] : [{ path, score }];
    })
    .toSorted((a, b) => a.score - b.score || a.path.length - b.path.length || a.path.localeCompare(b.path))
    .slice(0, limit)
    .map((entry) => entry.path);
};

// 입력창 멘션: 커서 앞 "@검색어" (줄 시작 또는 공백 뒤 @만, 이메일 a@b는 제외)
export type MentionQuery = { readonly query: string; readonly start: number };

export const mentionQueryOf = (text: string, caret: number): MentionQuery | null => {
  const match = /(^|\s)@([^\s@]*)$/.exec(text.slice(0, caret));
  return match ? { query: match[2] ?? "", start: caret - (match[2]?.length ?? 0) - 1 } : null;
};

/**
 * 멘션을 선택한 경로로 바꾼 텍스트와 새 커서 위치
 */
export const applyMention = (
  text: string,
  mention: MentionQuery,
  caret: number,
  path: string,
): { readonly text: string; readonly caret: number } => {
  const inserted = `@${path} `;
  return {
    text: `${text.slice(0, mention.start)}${inserted}${text.slice(caret)}`,
    caret: mention.start + inserted.length,
  };
};
