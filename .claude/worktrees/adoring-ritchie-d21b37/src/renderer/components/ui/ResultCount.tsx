// 검색 결과 수 문구: 입력 전엔 비움 (읽을 것 없음)
export const resultCountText = (count: number, query: string): string =>
  count > 0 ? `결과 ${count}개` : query ? "결과 없음" : "";

/**
 * 결과 수를 화면 읽기 프로그램에 알림 (UX 리서치 5.5): 입력할 때마다 목록이 바뀌어도 몇 개인지·없는지 들림
 * 선택 항목은 combobox의 aria-activedescendant가 읽음
 */
export const ResultCount: React.FC<{ readonly count: number; readonly query: string }> = ({ count, query }) => (
  <p role="status" className="sr-only">
    {resultCountText(count, query)}
  </p>
);
