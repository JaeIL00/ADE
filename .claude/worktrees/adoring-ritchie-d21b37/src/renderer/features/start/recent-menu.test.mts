import { describe, expect, it } from "vitest";
import { recentMenuItems } from "./recent-menu.mts";

const labels = (items: ReturnType<typeof recentMenuItems>) =>
  items.map((item) => (item.type === "item" ? `${item.label}${item.enabled === false ? "(끔)" : ""}` : "-"));

describe("recentMenuItems", () => {
  it("전환기: 새 창에서 열기 · Finder에서 보기 · 경로 복사 · 목록에서 제거", () => {
    expect(labels(recentMenuItems({ root: "/a", openedAt: 1, exists: true }, true))).toEqual([
      "새 창에서 열기",
      "-",
      "Finder에서 보기",
      "경로 복사",
      "-",
      "목록에서 제거",
    ]);
  });

  it("없는 폴더는 열기·Finder를 끄고 제거·경로 복사만", () => {
    expect(labels(recentMenuItems({ root: "/gone", openedAt: 1, exists: false }, false))).toEqual([
      "Finder에서 보기(끔)",
      "경로 복사",
      "-",
      "목록에서 제거",
    ]);
  });
});
