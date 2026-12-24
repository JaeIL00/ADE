import { describe, expect, it } from "vitest";
import { assertNever, err, ok } from "./result.mts";

describe("Result", () => {
  it("ok는 값을 감싼다", () => {
    expect(ok(42)).toEqual({ ok: true, value: 42 });
  });

  it("err는 오류를 감싼다", () => {
    expect(err("CLI_NOT_FOUND")).toEqual({ ok: false, error: "CLI_NOT_FOUND" });
  });

  it("assertNever는 처리하지 않은 값을 알리며 예외를 던진다", () => {
    expect(() => assertNever("unexpected" as never)).toThrow('처리하지 않은 경우: "unexpected"');
  });
});
