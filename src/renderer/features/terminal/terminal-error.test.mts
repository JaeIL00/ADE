import { describe, expect, it } from "vitest";
import { terminalErrorCopy } from "./terminal-error.mts";

describe("terminalErrorCopy", () => {
  it("작업 폴더가 없으면 폴더 이름(전체 경로는 자세히에)과 확인할 일", () => {
    const copy = terminalErrorCopy({ code: "FILE_NOT_FOUND", message: "없음" }, "/private/var/folders/x/app/");
    expect(copy.cause).toContain("‘app’");
    expect(copy.cause).not.toContain("/private");
    expect(copy.action).toContain("다시 시도");
  });

  it("응답 없음·시간 초과는 같은 안내", () => {
    expect(terminalErrorCopy({ code: "TIMEOUT", message: "" }, "/a")).toEqual(
      terminalErrorCopy({ code: "HOST_UNAVAILABLE", message: "" }, "/a"),
    );
  });

  it("그 밖은 일반 안내 (원문은 자세히에)", () => {
    expect(terminalErrorCopy({ code: "HANDLER_FAILED", message: "spawn ENOENT" }, "/a").cause).not.toContain("ENOENT");
  });
});
