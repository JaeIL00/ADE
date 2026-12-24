import { describe, expect, it } from "vitest";
import type { RequestId } from "#shared/domain/brand.mts";
import type { ChatApproval } from "../../stores/chat.mts";
import { approvalBody, approvalNotice, completionNotice, newPending } from "./use-notifications.mts";

const approval = (id: string, status: ChatApproval["status"] = "pending"): ChatApproval => ({
  requestId: id as RequestId,
  toolUseId: null,
  tool: { kind: "bash", command: "npm test", description: null, background: false },
  risk: "R2",
  title: null,
  displayName: null,
  reason: null,
  protectedBranch: null,
  overwrite: false,
  defaultToNo: false,
  always: [],
  status,
  denyReason: null,
});

describe("알림 대상", () => {
  it("새로 생긴 대기 승인만, 본문은 도구 한 줄(MCP·모르는 도구는 SDK 문구)", () => {
    expect(
      newPending([approval("a")], [approval("a"), approval("b"), approval("c", "allowed")]).map((a) => a.requestId),
    ).toEqual(["b"]);
    expect(approvalBody(approval("a"))).toBe("명령 실행: npm test");
    // 내부 도구 ID 대신 도구 줄과 같은 말
    expect(
      approvalBody({
        ...approval("a"),
        tool: { kind: "edit", path: "/p/src/a.ts", oldString: "", newString: "" } as never,
      }),
    ).toBe("편집 · src/a.ts");
    expect(
      approvalBody({ ...approval("a"), tool: { kind: "mcp", server: "github", tool: "create_issue" } as never }),
    ).toBe("github · create_issue");
    // 앱 문구로 설명되는 도구는 SDK 원문(영어·내부 도구 이름) 대신 한국어 요약
    expect(approvalBody({ ...approval("a"), title: "Claude wants to run npm test" })).toBe("명령 실행: npm test");
    // MCP는 SDK 원문이 더 구체적
    expect(
      approvalBody({
        ...approval("a"),
        title: "Claude wants to create an issue in GitHub",
        tool: { kind: "mcp", server: "github", tool: "create_issue" } as never,
      }),
    ).toBe("Claude wants to create an issue in GitHub");
  });
});

describe("completionNotice", () => {
  it("완료: 결과 첫 줄(80자까지), 비어 있으면 다음 지시 안내", () => {
    expect(completionNotice("completed", "\n로그인 폼을 만들었습니다.\n자세히…")).toEqual({
      title: "Claude가 응답을 마쳤습니다",
      body: "로그인 폼을 만들었습니다.",
    });
    expect(completionNotice("completed", null)?.body).toBe("다음 지시를 기다립니다.");
    expect(completionNotice("completed", "가".repeat(100))?.body).toHaveLength(80);
  });

  it("오류·최대 턴은 다른 제목, 직접 중단은 알리지 않음", () => {
    expect(completionNotice("error", null)?.title).toBe("Claude가 오류로 멈췄습니다");
    expect(completionNotice("maxTurns", null)?.title).toContain("최대 턴");
    expect(completionNotice("interrupted", "부분 응답")).toBeNull();
  });
});

describe("approvalNotice (목업 06-07)", () => {
  it("한 건은 승인 필요 · 프로젝트, 여러 건은 N건, 본문은 첫 건, 위험 명령은 접두", () => {
    expect(approvalNotice([approval("a")], "/Users/jay/my-app")).toEqual({
      title: "승인 필요 · my-app",
      body: "명령 실행: npm test",
    });
    const danger = { ...approval("b"), risk: "R3" as const, tool: { ...approval("b").tool, command: "rm -rf dist" } };
    expect(approvalNotice([danger, approval("a")], "/Users/jay/my-app")).toEqual({
      title: "승인 대기 2건 · my-app",
      body: "위험한 명령 · 명령 실행: rm -rf dist",
    });
    expect(approvalNotice([], "/Users/jay/my-app")).toBeNull();
    // 경로는 프로젝트 기준 (제목에 프로젝트가 있으므로 임시·홈 폴더 경로를 되풀이하지 않음)
    const write = {
      ...approval("c"),
      tool: { kind: "write" as const, path: "/Users/jay/my-app/src/form.css", content: "" },
    };
    expect(approvalNotice([write], "/Users/jay/my-app")?.body).toBe("작성 · src/form.css");
  });
});
