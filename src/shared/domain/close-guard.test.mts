import { describe, expect, it } from "vitest";
import { NO_GUARD, closePromptOf, workspacesClosePrompt } from "./close-guard.mts";

describe("closePromptOf", () => {
  it("잃을 것이 없으면 묻지 않음", () => {
    expect(closePromptOf({ unsavedFiles: [], running: false })).toBeNull();
  });

  it("저장 안 한 파일: 파일 이름과 개수", () => {
    expect(closePromptOf({ unsavedFiles: ["src/a.ts"], running: false })?.detail).toContain("a.ts의 변경 사항");
    expect(closePromptOf({ unsavedFiles: ["src/a.ts", "b.ts", "c.ts"], running: false })?.detail).toContain(
      "a.ts 외 2개 파일",
    );
  });

  it("실행 중: 중단을 알리고 확인 버튼은 '중단하고 닫기'", () => {
    expect(closePromptOf({ unsavedFiles: [], running: true })).toMatchObject({ confirm: "중단하고 닫기" });
  });

  it("둘 다면 둘 다 알림", () => {
    const prompt = closePromptOf({ unsavedFiles: ["a.ts"], running: true });
    expect(prompt?.detail).toContain("a.ts");
    expect(prompt?.detail).toContain("중단");
  });
});

describe("workspacesClosePrompt", () => {
  it("작업 공간 여럿이면 응답 중·승인 대기 수", () => {
    expect(workspacesClosePrompt({ unsavedFiles: [], running: true }, 3, 2, 1)).toEqual({
      message: "응답 중 2개, 승인 대기 1개가 있습니다.",
      detail: "종료하면 응답이 중단됩니다.",
      confirm: "종료",
    });
  });

  it("하나뿐이거나 잃을 것이 응답이 아니면 기존 문구", () => {
    expect(workspacesClosePrompt({ unsavedFiles: [], running: true }, 1, 1, 0)).toEqual(
      closePromptOf({ unsavedFiles: [], running: true }),
    );
    expect(workspacesClosePrompt(NO_GUARD, 3, 0, 0)).toBeNull();
  });
});
