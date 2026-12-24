import { describe, expect, it } from "vitest";
import { buildConflictRequest } from "./conflict-request.mts";

describe("buildConflictRequest", () => {
  it("충돌 파일 경로를 모두 담고, 해결한 파일만 stage하고 커밋은 하지 말라고 요청한다", () => {
    const text = buildConflictRequest(["src/a.ts", "한글 폴더/b.ts"]);
    expect(text).toContain("파일 2개");
    expect(text).toContain("- src/a.ts");
    expect(text).toContain("- 한글 폴더/b.ts");
    expect(text).toMatch(/해결한 파일은 `git add`로 stage/);
    expect(text).toMatch(/커밋.*실행하지 마세요/);
    expect(text).toMatch(/AskUserQuestion.*어느 브랜치.*pull/);
  });

  it("파일이 많으면 앞부분만 나열하고 나머지는 개수로", () => {
    const text = buildConflictRequest(Array.from({ length: 53 }, (_, index) => `f${index}.ts`));
    expect(text).toContain("- f49.ts");
    expect(text).not.toContain("- f50.ts");
    expect(text).toContain("외 3개 파일");
  });
});
