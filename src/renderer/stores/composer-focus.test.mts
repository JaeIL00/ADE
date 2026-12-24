import { describe, expect, it } from "vitest";
import { insertedText, restoredText, returnedText } from "./composer-focus.mts";

describe("되감은 메시지 입력창 복원 (목업 14-07)", () => {
  it("입력창이 비어 있을 때만 넣고, 쓰던 글은 덮지 않음", () => {
    expect(restoredText("", "다시 보낼 글")).toBe("다시 보낼 글");
    expect(restoredText("  \n", "다시 보낼 글")).toBe("다시 보낼 글");
    expect(restoredText("쓰던 글", "다시 보낼 글")).toBeNull();
    expect(restoredText("", null)).toBeNull();
  });
});

describe("CLI에 닿지 못한 메시지 되돌리기", () => {
  it("쓰던 글이 있으면 그 앞에 붙여 둘 다 남김", () => {
    expect(returnedText("", "못 보낸 글")).toBe("못 보낸 글");
    expect(returnedText("쓰던 글", "못 보낸 글")).toBe("못 보낸 글\n\n쓰던 글");
  });
});

describe("스킬 메뉴바 선택을 입력창 커서 자리에", () => {
  it("빈 입력창이면 그대로, 커서는 넣은 글 뒤", () => {
    expect(insertedText("", 0, 0, "/grill-me ")).toEqual({ text: "/grill-me ", caret: 10 });
  });

  it("공백 뒤 커서 자리에 끼우고 뒤 글은 그대로", () => {
    expect(insertedText("앞 뒤", 2, 2, "/tdd ")).toEqual({ text: "앞 /tdd 뒤", caret: 7 });
  });

  it("선택 영역은 대체", () => {
    expect(insertedText("앞 지울글 뒤", 2, 5, "/tdd ")).toEqual({ text: "앞 /tdd  뒤", caret: 7 });
  });

  it("단어에 붙으면 앞에 공백을 더함", () => {
    expect(insertedText("고쳐줘", 3, 3, "/tdd ")).toEqual({ text: "고쳐줘 /tdd ", caret: 9 });
  });
});
