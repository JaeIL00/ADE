import { describe, expect, it } from "vitest";
import { ProjectPathSchema } from "./fs.mts";

describe("ProjectPathSchema", () => {
  it.each(["", "src/a.ts", "..foo", "a/..b/c"])("%j 허용", (path) => {
    expect(ProjectPathSchema.safeParse(path).success).toBe(true);
  });

  it.each(["/etc/passwd", "../x", "a/../../b", "a\\b"])("%j 거부 (INVALID_INPUT 대상)", (path) => {
    expect(ProjectPathSchema.safeParse(path).success).toBe(false);
  });
});
