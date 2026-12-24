import { expect, it } from "vitest";
import { overlapsOf } from "./workspace-overlap.mts";

it("같은 파일을 고치는 작업 공간끼리", () => {
  const result = overlapsOf(
    new Map([
      ["main", ["src/auth/session.mts", "a.ts"]],
      ["tr", ["src/auth/session.mts"]],
      ["re", ["README.md"]],
    ]),
  );
  expect(result.get("tr")).toEqual([{ path: "src/auth/session.mts", with: ["main"] }]);
  expect(result.get("main")).toEqual([{ path: "src/auth/session.mts", with: ["tr"] }]);
  expect(result.get("re")).toEqual([]);
});
