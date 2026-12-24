import { describe, expect, it } from "vitest";
import { clockText, dateText, dateTimeText, relativeTimeText } from "./time-text.mts";

// 2026-10-19 15:00 (로컬)
const NOW = new Date(2026, 9, 19, 15, 0).getTime();
const at = (month: number, day: number, hour: number, minute = 0, year = 2026): number =>
  new Date(year, month - 1, day, hour, minute).getTime();

describe("relativeTimeText", () => {
  it.each([
    [NOW - 20_000, "방금"],
    [NOW - 12 * 60_000, "12분 전"],
    [at(10, 19, 9, 5), "09:05"],
    [at(10, 18, 23, 30), "어제"],
    [at(10, 17, 10), "10월 17일"],
    [at(9, 21, 10, 0, 2025), "2025년 9월 21일"],
  ])("%d → %s", (time, expected) => expect(relativeTimeText(time, NOW)).toBe(expected));

  it("자정 직후의 전날 밤은 몇 분 전이어도 1시간이 넘으면 '어제'", () => {
    const justAfterMidnight = new Date(2026, 9, 19, 0, 30).getTime();
    expect(relativeTimeText(at(10, 18, 22, 0), justAfterMidnight)).toBe("어제");
    expect(relativeTimeText(at(10, 19, 0, 10), justAfterMidnight)).toBe("20분 전");
  });
});

it("날짜별 묶음 목록이면 어제도 시각 (머리글이 이미 어제)", () => {
  expect(relativeTimeText(at(10, 18, 21, 0), NOW, { grouped: true })).toBe("21:00");
  expect(relativeTimeText(at(10, 17, 10), NOW, { grouped: true })).toBe("10월 17일");
});

describe("dateText", () => {
  it("올해는 연도 없이", () => {
    expect(dateText(at(3, 4, 12), NOW)).toBe("3월 4일");
    expect(dateText(at(12, 31, 12, 0, 2025), NOW)).toBe("2025년 12월 31일");
  });
});

describe("dateTimeText (이어가기 구분선)", () => {
  const now = new Date(2026, 9, 20, 15, 0).getTime();
  it("오늘·어제는 그 말과 시각, 그 전은 날짜와 시각, 다른 해는 연도까지", () => {
    expect(dateTimeText(new Date(2026, 9, 20, 9, 5).getTime(), now)).toBe("오늘 09:05");
    expect(dateTimeText(new Date(2026, 9, 19, 18, 20).getTime(), now)).toBe("어제 18:20");
    expect(dateTimeText(new Date(2026, 8, 21, 7, 0).getTime(), now)).toBe("9월 21일 07:00");
    expect(dateTimeText(new Date(2025, 8, 21, 7, 0).getTime(), now)).toBe("2025년 9월 21일 07:00");
  });
});

describe("clockText", () => {
  it("24시간 두 자리", () => {
    expect(clockText(new Date(2026, 9, 20, 9, 5).getTime())).toBe("09:05");
    expect(clockText(new Date(2026, 9, 20, 14, 32).getTime())).toBe("14:32");
  });
});
