import { describe, expect, it } from "vitest";
import { isTscCommand, tscErrorCount } from "./tsc-output.mts";

describe("tsc 출력 (TS-06)", () => {
  it("타입 검사 명령만", () => {
    expect(
      ["npx tsc --noEmit", "tsc -b", "cd web && npx vue-tsc", "npm run typecheck", "pnpm typecheck"].map(isTscCommand),
    ).toEqual([true, true, true, true, true]);
    expect(["npm test", "echo tsconfig", "node tsc.js", "git status"].map(isTscCommand)).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  it("요약 줄이 있으면 그 수, 없으면 오류 줄 수, 깨끗하면 0, 오류 줄 없이 실패면 모름", () => {
    expect(tscErrorCount("a.ts(1,1): error TS2322: x\nFound 3 errors in 2 files.", true)).toBe(3);
    expect(tscErrorCount("Found 1 error in a.ts:2", true)).toBe(1);
    expect(tscErrorCount("a.ts(1,1): error TS2322: x\nb.ts(2,2): error TS2339: y", true)).toBe(2);
    expect(tscErrorCount("", false)).toBe(0);
    expect(tscErrorCount("sh: tsc: command not found", true)).toBeNull();
  });
});
