import { describe, expect, it } from "vitest";
import { closePromptOf } from "./close-guard.mts";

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
