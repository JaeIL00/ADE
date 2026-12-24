import { describe, expect, it } from "vitest";
import { HOST_IDLE_LABEL, type PingConnection, hostIssueText, hostPingStatus } from "./useHostPing.mts";

describe("hostPingStatus", () => {
  it("연결 전·재연결 중·미리보기", () => {
    expect(hostPingStatus({ status: "connecting" }, null)).toBe("연결 중");
    // 아직 필요 없어 연결하지 않은 Host (터미널): 경고가 아닌 고정 문구
    expect(hostPingStatus({ status: "idle" }, null)).toBe(HOST_IDLE_LABEL);
    expect(hostPingStatus({ status: "reconnecting" }, null)).toBe("재연결 중");
    expect(hostPingStatus({ status: "unavailable" }, null)).toBe("브라우저 미리보기: Host 없음");
  });

  it("연결됐지만 ping 응답 전이면 연결 중, 응답이 오면 그 값", () => {
    // 문구는 연결 상태만 봄 (클라이언트는 쓰지 않음)
    const connected = { status: "connected", client: {} } as unknown as PingConnection;
    expect(hostPingStatus(connected, null)).toBe("연결 중");
    expect(hostPingStatus(connected, "pid 42")).toBe("pid 42");
  });

  it("연결 실패는 오류 코드", () => {
    const error = { code: "HOST_UNAVAILABLE" as const, message: "없음" };
    expect(hostPingStatus({ status: "failed", error }, null)).toBe("HOST_UNAVAILABLE");
  });
});

describe("hostIssueText", () => {
  it("내부 이름·오류 코드 대신 사용자 말, 원래 코드는 툴팁", () => {
    expect(hostIssueText("agent", "TIMEOUT")).toEqual({ text: "Claude 연결 · 응답 없음", title: "agent · TIMEOUT" });
    expect(hostIssueText("pty", "재연결 중").text).toBe("터미널 · 다시 연결하는 중…");
    expect(hostIssueText("workspace", "HANDLER_FAILED").text).toBe("파일·Git · 연결 오류");
  });
});
