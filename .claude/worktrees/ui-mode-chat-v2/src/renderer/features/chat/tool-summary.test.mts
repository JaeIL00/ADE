import { describe, expect, it } from "vitest";
import { describeTool, progressLabel } from "./tool-summary.mts";

describe("progressLabel", () => {
  it("내부 도구 ID 대신 도구 줄과 같은 말", () => {
    expect(progressLabel({ kind: "askUserQuestion", input: {} })).toBe("답변 대기");
    expect(
      progressLabel({ kind: "task", description: "코드 구조 조사", subagentType: "Explore" } as Parameters<
        typeof progressLabel
      >[0]),
    ).toBe("서브에이전트 · 코드 구조 조사");
    expect(progressLabel({ kind: "read", path: "/repo/src/app/main.ts" } as Parameters<typeof progressLabel>[0])).toBe(
      "읽기 · app/main.ts",
    );
  });

  it("명령은 설명, 없으면 명령 자체", () => {
    const bash = { kind: "bash", command: "npm test", description: null, background: false } as const;
    expect(progressLabel(bash)).toBe("npm test");
    expect(progressLabel({ ...bash, description: "테스트 실행" })).toBe("테스트 실행");
  });
});

describe("describeTool 경로", () => {
  it("프로젝트 안이면 프로젝트 기준 (루트의 파일에 프로젝트 폴더 이름을 달지 않음), 밖이면 끝 두 단계", () => {
    const write = (path: string) => ({ kind: "write", path, content: "" }) as Parameters<typeof describeTool>[0];
    expect(describeTool(write("/p/basic/demo.html"), "/p/basic").target).toBe("demo.html");
    expect(describeTool(write("/p/basic/src/app/main.ts"), "/p/basic").target).toBe("app/main.ts");
    expect(describeTool(write("/tmp/x/out.txt"), "/p/basic").target).toBe("x/out.txt");
  });
});

describe("SDK 기본 도구 이름", () => {
  it("내부 이름 대신 사람이 읽는 말, 모르는 도구는 이름 그대로", () => {
    const other = (name: string, input: Record<string, unknown> = {}) =>
      ({ kind: "other", name, input }) as Parameters<typeof describeTool>[0];
    expect(describeTool(other("ExitPlanMode"))).toMatchObject({ verb: "계획 검토" });
    expect(describeTool(other("WebFetch", { url: "https://a.dev" }))).toMatchObject({
      verb: "웹 페이지",
      target: "https://a.dev",
    });
    expect(describeTool(other("WebSearch", { query: "vite 설정" }))).toMatchObject({
      verb: "웹 검색",
      target: "vite 설정",
    });
    expect(progressLabel(other("ExitPlanMode"))).toBe("계획 검토");
    expect(describeTool(other("CustomTool"))).toMatchObject({ verb: "CustomTool" });
  });
});

describe("describeTool 작업 목록", () => {
  const update = (subject: string | null, status: "completed" | "in_progress" | "deleted" | null) =>
    ({ kind: "taskUpdate", taskId: "2", status, subject, activeForm: null }) as const;

  it("작업 이름이 있으면 '작업 완료 · 이름' (작업 추가와 같은 꼴)", () => {
    expect(describeTool(update("결과 페이지 만들기", "completed")).verb).toBe("작업 완료 · 결과 페이지 만들기");
    expect(describeTool(update("색 고르기", "in_progress")).verb).toBe("작업 시작 · 색 고르기");
  });

  it("이름을 모르면 번호로", () => {
    expect(describeTool(update(null, "deleted")).verb).toBe("작업 #2 삭제");
  });
});
