import { describe, expect, it } from "vitest";
import { otherChangesOf } from "./other-changes.mts";

describe("otherChangesOf (목업 14-03)", () => {
  it("편집·작성 도구가 건드린 파일과 Git 내부를 빼고, 중복 없이 정렬", () => {
    expect(
      otherChangesOf(
        ["package.json", "src/a.ts", "package-lock.json", "package.json", ".git/index", ".git"],
        ["src/a.ts"],
      ),
    ).toEqual(["package-lock.json", "package.json"]);
    expect(otherChangesOf(["src/a.ts"], ["src/a.ts"])).toEqual([]);
  });
});
