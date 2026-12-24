import { describe, expect, it } from "vitest";
import { SHORTCUT_GROUPS, SHORTCUTS } from "#shared/shortcuts.mts";
import { filterShortcutGroups } from "./shortcut-search.mts";

const ids = (query: string) => filterShortcutGroups(query).flatMap((group) => group.ids);

describe("filterShortcutGroups", () => {
  it("빈 검색은 키가 있는 항목 전체, 묶음 순서 그대로", () => {
    expect(filterShortcutGroups("").map((group) => group.label)).toEqual(
      SHORTCUT_GROUPS.filter((group) => group.ids.some((id) => SHORTCUTS[id].keys.length > 0)).map((g) => g.label),
    );
  });

  it("이름으로 찾음 (대소문자 무시)", () => {
    expect(ids("팔레트")).toContain("palette.open");
    expect(ids("git")).toContain("view.git");
  });

  it("키 표기로 찾음: 기호 또는 영어 키 이름", () => {
    expect(ids("⌘K")).toContain("palette.open");
    expect(ids("cmd+k")).toContain("palette.open");
    expect(ids("cmd shift n")).toContain("window.new");
    expect(ids("cmd shift n")).not.toContain("chat.new");
  });

  it("묶음 이름이 맞으면 묶음 전체, 맞는 것이 없으면 빈 목록", () => {
    const explorer = SHORTCUT_GROUPS.find((group) => group.label === "탐색기");
    expect(filterShortcutGroups("탐색기").find((group) => group.label === "탐색기")?.ids).toEqual(
      explorer?.ids.filter((id) => SHORTCUTS[id].keys.length > 0),
    );
    expect(filterShortcutGroups("없는단축키이름")).toEqual([]);
  });
});
