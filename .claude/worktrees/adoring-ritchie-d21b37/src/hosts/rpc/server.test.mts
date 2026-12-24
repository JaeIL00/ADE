import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { dispatch } from "./server.mts";

const commands = {
  "echo.upper": { input: z.object({ text: z.string() }), output: z.string() },
  "echo.fail": { input: z.object({}), output: z.string() },
  "echo.throw": { input: z.object({}), output: z.string() },
} as const;

const handlers = {
  "echo.upper": ({ text }: { text: string }) => ok(text.toUpperCase()),
  "echo.fail": () => err(ipcError("FILE_NOT_FOUND", "없음")),
  "echo.throw": (): never => {
    throw new Error("boom");
  },
};

const request = (command: string, input: unknown) => ({ kind: "request", requestId: 1, command, input }) as const;

describe("dispatch", () => {
  it("검증된 입력으로 핸들러 결과를 그대로 돌려준다", async () => {
    expect(await dispatch(commands, handlers, request("echo.upper", { text: "a" }))).toEqual(ok("A"));
  });

  it("핸들러가 돌려준 오류 코드를 보존한다", async () => {
    expect(await dispatch(commands, handlers, request("echo.fail", {}))).toMatchObject({
      ok: false,
      error: { code: "FILE_NOT_FOUND" },
    });
  });

  it("예외는 HANDLER_FAILED로 바꾼다", async () => {
    expect(await dispatch(commands, handlers, request("echo.throw", {}))).toEqual(
      err(ipcError("HANDLER_FAILED", "boom")),
    );
  });

  it("입력 검증 실패는 INVALID_INPUT, 없는 명령은 UNKNOWN_COMMAND", async () => {
    expect(await dispatch(commands, handlers, request("echo.upper", { text: 1 }))).toMatchObject({
      error: { code: "INVALID_INPUT" },
    });
    expect(await dispatch(commands, handlers, request("toString", {}))).toMatchObject({
      error: { code: "UNKNOWN_COMMAND" },
    });
  });
});
