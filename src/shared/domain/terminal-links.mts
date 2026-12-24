// 터미널 출력 링크 (목업 09: 파일 경로:줄:열 → ⌘클릭으로 편집기, 개발 서버 주소 → 기본 브라우저)

export type TerminalLink =
  | { readonly kind: "url"; readonly start: number; readonly end: number; readonly url: string }
  | {
      readonly kind: "file";
      readonly start: number;
      readonly end: number;
      readonly path: string;
      readonly line: number | null;
      readonly column: number | null;
    };

// 주소 끝에 붙은 문장 부호는 주소가 아님 ("localhost:5173/." 등)
const URL_PATTERN = /\bhttps?:\/\/[^\s"'<>`]+/g;
const TRAILING = /[.,;:!?)\]}'"]+$/;
// 경로: 폴더 구분자 1개 이상 + 확장자 (+ :줄[:열]) — 이름만("App.tsx")은 제외해 오탐을 줄임 (인라인 코드 경로와 같은 기준)
const PATH_PATTERN = /(^|[\s('"`[])((?:\.{0,2}\/)?(?:[\w@.-]+\/)+[\w@.-]+\.[A-Za-z0-9]+)(?::(\d+)(?::(\d+))?)?/g;

/**
 * 출력 한 줄에서 링크 찾기
 * @returns 글자 위치 [start, end) 와 대상 (주소와 겹치는 경로는 뺌)
 */
export const terminalLinksOf = (text: string): readonly TerminalLink[] => {
  const urls = [...text.matchAll(URL_PATTERN)].map((match): TerminalLink => {
    const url = match[0].replace(TRAILING, "");
    return { kind: "url", start: match.index, end: match.index + url.length, url };
  });
  const files = [...text.matchAll(PATH_PATTERN)].flatMap((match): TerminalLink[] => {
    const start = match.index + (match[1]?.length ?? 0);
    const end = match.index + match[0].length;
    const inUrl = urls.some((url) => start < url.end && end > url.start);
    return inUrl || !match[2]
      ? []
      : [
          {
            kind: "file",
            start,
            end,
            path: match[2],
            line: match[3] ? Number(match[3]) : null,
            column: match[4] ? Number(match[4]) : null,
          },
        ];
  });
  return [...urls, ...files].toSorted((a, b) => a.start - b.start);
};
