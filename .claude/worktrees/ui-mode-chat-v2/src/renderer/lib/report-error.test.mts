import { describe, expect, it } from "vitest";
import { toRendererLog } from "./report-error.mts";

describe("toRendererLog", () => {
  it("Error는 메시지와 스택, 그 밖의 값은 문자열", () => {
    const error = new Error("boom");
    const entry = toRendererLog("ErrorBoundary:대화", error);
    expect(entry).toMatchObject({ level: "error", source: "ErrorBoundary:대화", message: "boom" });
    expect(entry.stack).toContain("report-error.test");
    expect(toRendererLog("window", "plain")).toEqual({ level: "error", source: "window", message: "plain" });
  });

  it("IPC 입력 상한에 맞게 자름", () => {
    const entry = toRendererLog("window", "x".repeat(30_000));
    expect(entry.message).toHaveLength(20_000);
  });
});
