const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

// "2026-10-19" → [2026, 10, 19]
const partsOf = (date: string): readonly [number, number, number] => {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  return [year, month, day];
};

// "10/19 일" (툴팁·7일 축)
export const dayLabelOf = (date: string): string => {
  const [year, month, day] = partsOf(date);
  return `${month}/${day} ${WEEKDAYS[new Date(year, month - 1, day).getDay()] ?? ""}`;
};

// "10/19" (30일 축: 요일까지 쓰면 막대 다섯 칸에 안 들어감)
const shortDayLabelOf = (date: string): string => {
  const [, month, day] = partsOf(date);
  return `${month}/${day}`;
};

/**
 * 일별 막대 아래 축 라벨: 7일은 날마다, 30일은 오늘에서 5일 간격으로 거슬러 (오늘이 늘 끝에, 간격이 고르게)
 * @param dates - 막대 날짜 ("YYYY-MM-DD", 오래된 순)
 * @param today - 오늘 날짜 (마지막 막대)
 * @returns 막대마다 라벨, 비우는 자리는 null
 */
export const dayAxisLabels = (dates: readonly string[], today: string | undefined): readonly (string | null)[] => {
  const every = dates.length > 7 ? 5 : 1;
  return dates.map((date, index) =>
    date === today
      ? "오늘"
      : (dates.length - 1 - index) % every === 0
        ? every > 1
          ? shortDayLabelOf(date)
          : dayLabelOf(date)
        : null,
  );
};

// 막대 툴팁 제목: "10월 14일 (화)", 오늘은 "오늘 (월)"
export const dayTitleOf = (date: string, today: string | undefined): string => {
  const [year, month, day] = partsOf(date);
  const weekday = WEEKDAYS[new Date(year, month - 1, day).getDay()] ?? "";
  return date === today ? `오늘 (${weekday})` : `${month}월 ${day}일 (${weekday})`;
};

/**
 * 막대 툴팁을 어느 쪽에 둘지 (목업 11-08: 막대 왼쪽 12px, 왼쪽이 모자라면 오른쪽)
 * @param index - 막대 위치
 * @param count - 막대 수
 * @returns 막대 기준 툴팁 쪽
 */
export const tipSideOf = (index: number, count: number): "left" | "right" =>
  index + 0.5 >= count / 2 ? "left" : "right";
