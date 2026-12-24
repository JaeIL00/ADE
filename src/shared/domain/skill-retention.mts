// 퇴화 방지 기능 공용 값 (기획 docs/plans/skill-retention.md): 변경 설명 요청

// 변경 설명 요청 첫 줄 (EX-02). 작업 습관 집계(HB-02)가 이 줄로 셈
export const EXPLAIN_REQUEST_TITLE = "변경 설명 요청";

// 설명 요청에 넣는 파일 수 상한 (요청 길이)
export const EXPLAIN_FILE_LIMIT = 20;

// 설명 요청 파일 한 줄
export type ExplainFile = { readonly path: string; readonly added: number | null; readonly deleted: number | null };

// 사용자 메시지가 변경 설명 요청인지
export const isExplainRequest = (text: string): boolean => text.trimStart().startsWith(EXPLAIN_REQUEST_TITLE);

// "+12 −3" (통계를 모르면 빈 글)
const statText = (file: ExplainFile): string =>
  file.added === null || file.deleted === null ? "" : ` (+${file.added} −${file.deleted})`;

/**
 * 변경 설명 요청 (EX-02): 파일을 고치지 말고 다섯 항목으로 설명하게
 * @param files - 그 턴에 바뀐 파일
 */
export const buildExplainRequest = (files: readonly ExplainFile[]): string => {
  const shown = files.slice(0, EXPLAIN_FILE_LIMIT);
  const rest = files.length - shown.length;
  return [
    EXPLAIN_REQUEST_TITLE,
    "아래 파일은 직전에 당신이 바꾼 것입니다. 파일을 고치지 말고 읽기만 해서 설명하세요.",
    ...shown.map((file) => `- ${file.path}${statText(file)}`),
    ...(rest > 0 ? [`- 외 ${rest}개`] : []),
    "다음 다섯 항목으로 답하세요. 각 항목은 3줄 이내, 근거는 파일:줄.",
    "1. 의도: 무엇을 왜 이렇게 바꿨는지",
    "2. 흐름: 호출 순서 또는 데이터 흐름 한 줄 그림",
    "3. 가정: 이 코드가 맞으려면 참이어야 하는 것",
    '4. 테스트가 증명하지 못한 것: 통과한 테스트가 있으면 무엇을 증명했고 무엇은 확인하지 못했는지 (테스트가 없으면 "테스트 없음")',
    "5. 직접 볼 곳: 사람이 꼭 읽어야 할 위치 2~3곳",
  ].join("\n");
};
