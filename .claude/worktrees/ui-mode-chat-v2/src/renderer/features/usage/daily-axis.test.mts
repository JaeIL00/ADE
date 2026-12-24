import { describe, expect, it } from "vitest";
import { dayAxisLabels, dayLabelOf, dayTitleOf, tipSideOf } from "./daily-axis.mts";

// 2026-10-19(월)까지 n일
const datesUntil = (n: number): string[] =>
  Array.from({ length: n }, (_, index) => {
    const at = new Date(2026, 9, 19 - (n - 1 - index));
    return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
  });

describe("dayAxisLabels", () => {
  it("7일: 날마다 날짜·요일, 마지막은 오늘", () => {
    const dates = datesUntil(7);
    expect(dayAxisLabels(dates, dates.at(-1))).toEqual([
      "10/13 화",
      "10/14 수",
      "10/15 목",
      "10/16 금",
      "10/17 토",
      "10/18 일",
      "오늘",
    ]);
  });

  it("30일: 오늘에서 5일 간격으로 거슬러 날짜만 (요일 없음)", () => {
    const dates = datesUntil(30);
    const labels = dayAxisLabels(dates, dates.at(-1));
    expect(labels.filter((label) => label !== null)).toEqual(["9/24", "9/29", "10/4", "10/9", "10/14", "오늘"]);
    expect(labels[0]).toBeNull();
  });

  it("툴팁 라벨은 요일까지", () => {
    expect(dayLabelOf("2026-10-19")).toBe("10/19 월");
  });
});

describe("막대 툴팁", () => {
  it("제목: 날짜·요일, 오늘은 오늘", () => {
    expect(dayTitleOf("2026-10-14", "2026-10-19")).toBe("10월 14일 (수)");
    expect(dayTitleOf("2026-10-19", "2026-10-19")).toBe("오늘 (월)");
  });

  it("오른쪽 절반 막대는 왼쪽에, 왼쪽 절반은 오른쪽에", () => {
    expect([tipSideOf(0, 7), tipSideOf(2, 7), tipSideOf(3, 7), tipSideOf(6, 7)]).toEqual([
      "right",
      "right",
      "left",
      "left",
    ]);
  });
});
