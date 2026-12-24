import { describe, expect, it } from "vitest";
import {
  type AskQuestion,
  answersFromResult,
  optionIndexOfKey,
  emptySelection,
  isComplete,
  parseQuestions,
  stepAction,
  toAnswer,
  toggleOption,
  typeOther,
} from "./question.mts";

const color: AskQuestion = {
  question: "Which color should I use?",
  header: "Color",
  multiSelect: false,
  options: [
    { label: "Red", description: "warm", preview: null },
    { label: "Blue", description: "cool", preview: null },
  ],
};
const features: AskQuestion = { ...color, question: "Which features?", header: "Features", multiSelect: true };

describe("질문 파싱", () => {
  it("SDK 입력 → 질문, 형식이 다른 질문·선택지는 버림", () => {
    const parsed = parseQuestions({
      questions: [
        {
          question: "Which color should I use?",
          header: "Color",
          multiSelect: false,
          options: [{ label: "Red", description: "warm" }, { label: "Blue", description: "cool", preview: "## B" }, {}],
        },
        { question: "", options: [{ label: "x" }] },
        { question: "No options?", options: [] },
      ],
    });
    expect(parsed).toEqual([
      {
        ...color,
        options: [
          { label: "Red", description: "warm", preview: null },
          { label: "Blue", description: "cool", preview: "## B" },
        ],
      },
    ]);
    expect(parseQuestions({})).toEqual([]);
  });
});

describe("선택과 답", () => {
  it("하나만 고르는 질문은 바꾸고, 직접 입력하면 선택지를 해제", () => {
    const red = toggleOption(color, emptySelection, "Red");
    expect(toggleOption(color, red, "Blue")).toEqual({ labels: ["Blue"], other: "" });
    expect(typeOther(color, red, "Green")).toEqual({ labels: [], other: "Green" });
  });

  it("여러 개 고르는 질문은 선택지 순서로 쉼표로 이음 + 직접 입력", () => {
    const both = toggleOption(features, toggleOption(features, emptySelection, "Blue"), "Red");
    const withOther = typeOther(features, both, " Green ");
    expect(toAnswer([features], [withOther]).answers).toEqual({ "Which features?": "Red, Blue, Green" });
    expect(toggleOption(features, both, "Red").labels).toEqual(["Blue"]);
  });

  it("모든 질문에 답해야 완료, 메모는 있을 때만 annotations", () => {
    const red = toggleOption(color, emptySelection, "Red");
    expect(isComplete([color, features], [red, emptySelection])).toBe(false);
    expect(isComplete([color], [red])).toBe(true);
    expect(toAnswer([color], [red])).toEqual({ answers: { "Which color should I use?": "Red" } });
    expect(toAnswer([color], [red], ["  밝은 톤으로 "]).annotations).toEqual({
      "Which color should I use?": { notes: "밝은 톤으로" },
    });
  });
});

describe("한 번에 하나씩 (단계)", () => {
  const red = toggleOption(color, emptySelection, "Red");
  const blue = toggleOption(features, emptySelection, "Blue");

  it("지금 질문에 답해야 다음, 마지막이면 보내기", () => {
    expect(stepAction([color, features], [emptySelection, emptySelection], 0)).toEqual({ kind: "blocked" });
    expect(stepAction([color, features], [red, emptySelection], 0)).toEqual({ kind: "next", to: 1 });
    expect(stepAction([color, features], [red, blue], 1)).toEqual({ kind: "submit" });
    expect(stepAction([color], [red], 0)).toEqual({ kind: "submit" });
  });

  it("마지막 질문에 답했는데 앞 질문이 비었으면 그 질문으로", () => {
    expect(stepAction([color, features], [emptySelection, blue], 1)).toEqual({ kind: "goto", to: 0 });
  });
});

describe("optionIndexOfKey (목업 05-07 숫자키)", () => {
  it("1~9는 그 위치, 선택지 범위 밖·0·글자는 없음", () => {
    expect(optionIndexOfKey("1", 3)).toBe(0);
    expect(optionIndexOfKey("3", 3)).toBe(2);
    expect(optionIndexOfKey("4", 3)).toBeNull();
    expect(optionIndexOfKey("0", 3)).toBeNull();
    expect(optionIndexOfKey("a", 3)).toBeNull();
    expect(optionIndexOfKey("Enter", 3)).toBeNull();
  });
});

describe("도구 결과에서 답 읽기", () => {
  it("질문별 답 (하나·여러 개, 쉼표가 든 답)", () => {
    expect(
      answersFromResult(
        [color],
        'Your questions have been answered: "Which color should I use?"="Blue". You can now continue with these answers in mind.',
      ),
    ).toEqual({ "Which color should I use?": "Blue" });
    expect(
      answersFromResult(
        [color, features],
        'User has answered your questions: "Which color should I use?"="Red, mostly", "Which features?"="A, B".',
      ),
    ).toEqual({ "Which color should I use?": "Red, mostly", "Which features?": "A, B" });
  });

  it("결과에 없는 질문은 빠짐", () => {
    expect(answersFromResult([color], "사용자가 질문에 답하지 않고 건너뛰었습니다.")).toEqual({});
  });
});
