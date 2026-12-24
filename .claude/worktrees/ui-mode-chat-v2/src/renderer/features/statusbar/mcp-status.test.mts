import { describe, expect, it } from "vitest";
import { mcpStatusOf, mcpSummary } from "./mcp-status.mts";

describe("mcpSummary", () => {
  it("서버가 없으면 숨김, 연결 실패·인증 필요는 문제로 셈", () => {
    expect(mcpSummary([])).toBeNull();
    expect(mcpSummary([{ name: "github", status: "connected" }])?.text).toBe("MCP 1");
    expect(
      mcpSummary([
        { name: "github", status: "connected" },
        { name: "linear", status: "failed" },
        { name: "slack", status: "needs-auth" },
      ]),
    ).toEqual({ count: 3, problems: 2, text: "MCP 3 · 문제 2" });
  });

  it("상태는 한국어로, 모르는 상태는 원문 그대로 문제로", () => {
    expect(mcpStatusOf("pending")).toEqual({ label: "연결 중", tone: "busy" });
    expect(mcpStatusOf("weird")).toEqual({ label: "weird", tone: "problem" });
  });
});
