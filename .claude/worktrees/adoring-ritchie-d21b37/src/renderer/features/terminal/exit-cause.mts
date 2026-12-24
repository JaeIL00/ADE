// 알려진 실패 원인 (목업 09-08): 출력에서 찾을 때만 요약, 못 찾으면 없음 (추측하지 않음, P5)
const PATTERNS: readonly { readonly pattern: RegExp; readonly text: (match: RegExpExecArray) => string }[] = [
  { pattern: /EADDRINUSE[^\n]*?:(\d{2,5})\b/, text: (match) => `이미 사용 중인 포트: ${match[1]}` },
  { pattern: /command not found: (\S+)/, text: (match) => `명령을 찾지 못했습니다: ${match[1]}` },
  { pattern: /(\S+): command not found/, text: (match) => `명령을 찾지 못했습니다: ${match[1]}` },
  { pattern: /Cannot find module '([^']+)'/, text: (match) => `모듈을 찾지 못했습니다: ${match[1]}` },
  { pattern: /ENOENT[^\n]*?'([^']+)'/, text: (match) => `파일·폴더를 찾지 못했습니다: ${match[1]}` },
  { pattern: /EACCES[^\n]*?'([^']+)'/, text: (match) => `권한이 없습니다: ${match[1]}` },
  { pattern: /permission denied: (\S+)/i, text: (match) => `권한이 없습니다: ${match[1]}` },
];

// 끝쪽만 봄 (오래 돈 서버 로그의 앞부분 오류로 지금 종료를 설명하지 않게)
const TAIL_LINES = 40;

/**
 * 비정상 종료의 원인 요약 (목업 09-08 "EADDRINUSE, ENOENT, command not found")
 * @param output - 마지막 출력 (ANSI 제거된 글)
 * @returns 한 줄 요약, 알려진 원인이 없으면 null
 */
export const exitCauseOf = (output: string | undefined): string | null => {
  const tail = (output ?? "").split("\n").slice(-TAIL_LINES).join("\n");
  return PATTERNS.reduce<string | null>((found, { pattern, text }) => {
    const match = found === null ? pattern.exec(tail) : null;
    return found ?? (match ? text(match) : null);
  }, null);
};

/**
 * 화면 줄 → 원래 줄: 터미널 폭에서 꺾인 줄(wrapped)은 앞 줄에 이어 붙임
 * 좁은 하단 패널에서 긴 오류 줄이 두 화면 줄로 나뉘면 원인 패턴·채팅 첨부가 끊겼음
 */
export const joinWrapped = (rows: readonly { readonly text: string; readonly wrapped: boolean }[]): string =>
  rows
    .reduce<readonly string[]>(
      (lines, row) =>
        row.wrapped && lines.length > 0 ? [...lines.slice(0, -1), `${lines.at(-1)}${row.text}`] : [...lines, row.text],
      [],
    )
    .join("\n");
