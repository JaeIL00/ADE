import { describe, expect, it } from "vitest";
import { archivePrompt, removePrompt } from "./workspace-loss.mts";

describe("removePrompt", () => {
  it("잃는 것을 모두 말함 (목업 17-20)", () => {
    expect(removePrompt("fix-login-token", { uncommitted: 2, unpushed: 1 }, false)).toEqual({
      title: "fix-login-token 작업 공간을 삭제할까요?",
      description:
        "커밋하지 않은 변경 2개 파일과, 원격에 올리지 않은 커밋 1개가 사라집니다. 대화 기록은 보관됨 목록에 남습니다.",
      confirm: "삭제",
      destructive: true,
    });
  });

  it("잃는 것이 없어도 묻고, 응답 중이면 멈춤도", () => {
    expect(removePrompt("a", { uncommitted: 0, unpushed: 0 }, true).description).toBe(
      "폴더와 브랜치를 지웁니다. 대화 기록은 보관됨 목록에 남습니다. Claude가 응답 중입니다. 계속하면 응답이 중단됩니다.",
    );
  });

  it("브랜치를 바꾼 작업 공간: 브랜치는 남아 올리지 않은 커밋도 잃지 않음", () => {
    expect(removePrompt("a", { uncommitted: 0, unpushed: 2 }, false, true).description).toBe(
      "폴더를 지웁니다. 브랜치는 남습니다. 대화 기록은 보관됨 목록에 남습니다.",
    );
    expect(removePrompt("a", { uncommitted: 1, unpushed: 2 }, false, true).description).toBe(
      "커밋하지 않은 변경 1개 파일이 사라집니다. 브랜치는 남습니다. 대화 기록은 보관됨 목록에 남습니다.",
    );
  });
});

describe("archivePrompt", () => {
  it("git 변경이 없어도 에디터에 저장하지 않은 파일이 있으면 위험 확인", () => {
    expect(archivePrompt("a", { uncommitted: 0, unpushed: 0 }, false, 2)).toMatchObject({
      description:
        "저장하지 않은 파일 2개의 편집 내용이 사라집니다. 브랜치와 커밋, 대화 기록은 남고 보관됨 목록에서 다시 열 수 있습니다.",
      destructive: true,
    });
  });

  it("잃는 것이 없으면 묻지 않음", () => {
    expect(archivePrompt("a", { uncommitted: 0, unpushed: 3 }, false)).toBeNull();
  });

  it("커밋 안 한 변경이 있으면 위험 확인", () => {
    expect(archivePrompt("a", { uncommitted: 2, unpushed: 0 }, false)).toMatchObject({
      description:
        "커밋하지 않은 변경 2개 파일이 사라집니다. 브랜치와 커밋, 대화 기록은 남고 보관됨 목록에서 다시 열 수 있습니다.",
      destructive: true,
    });
  });
});
