// 시각 표기 (DS 13.3) — 앱 전체가 이 하나를 씀 (예전엔 시작 화면·대화 목록·Git·설정이 제각각: "214일 전", "2025. 9. 21." 등)

const MINUTE = 60_000;
const pad = (value: number): string => String(value).padStart(2, "0");

/**
 * 시각만 "14:30" (저장됨·진단 기준처럼 방금 일어난 일의 시각)
 */
export const clockText = (at: number): string => {
  const date = new Date(at);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

// 같은 날(달력 기준)인지
const sameDay = (a: Date, b: Date): boolean => a.toDateString() === b.toDateString();

/**
 * 날짜만: 올해 "9월 21일", 다른 해 "2025년 9월 21일"
 */
export const dateText = (at: number, now: number): string => {
  const date = new Date(at);
  return date.getFullYear() === new Date(now).getFullYear()
    ? `${date.getMonth() + 1}월 ${date.getDate()}일`
    : `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일`;
};

/**
 * 상대 시각: 1분 미만 "방금" · 1시간 미만 "12분 전" · 오늘 "14:30" · 어제 "어제" · 그 전 날짜
 * @param at - 시각 (ms)
 * @param now - 지금 (ms)
 */
export const relativeTimeText = (
  at: number,
  now: number,
  // 날짜별 묶음 목록(머리글이 이미 "어제")이면 어제도 시각으로 — "어제" 머리글 아래 행마다 "어제"가 되풀이되지 않게
  options: { readonly grouped?: boolean } = {},
): string => {
  const elapsed = now - at;
  const date = new Date(at);
  const today = new Date(now);
  const yesterday = new Date(now - 24 * 60 * MINUTE);
  return elapsed < MINUTE
    ? "방금"
    : elapsed < 60 * MINUTE
      ? `${Math.floor(elapsed / MINUTE)}분 전`
      : sameDay(date, today)
        ? clockText(at)
        : sameDay(date, yesterday)
          ? options.grouped
            ? clockText(at)
            : "어제"
          : dateText(at, now);
};

/**
 * 날짜와 시각: 오늘 "오늘 14:30" · 어제 "어제 18:20" · 그 전 "9월 21일 18:20" (이어가기 구분선처럼 "언제까지"를 정확히 말할 때)
 */
export const dateTimeText = (at: number, now: number): string => {
  const date = new Date(at);
  const clock = clockText(at);
  const day = sameDay(date, new Date(now))
    ? "오늘"
    : sameDay(date, new Date(now - 24 * 60 * MINUTE))
      ? "어제"
      : dateText(at, now);
  return `${day} ${clock}`;
};
