import { describe, expect, it } from "vitest";
import { appendMemory, memoryEntryOf } from "./memory.mts";

describe("메모리 규칙 (목업 14-11)", () => {
  it("한 줄 목록 표기: 줄바꿈은 공백, 앞의 #·-는 뺌", () => {
    expect(memoryEntryOf("API 응답은\n Result 타입으로")).toBe("- API 응답은 Result 타입으로");
    expect(memoryEntryOf("# - 테스트 먼저")).toBe("- 테스트 먼저");
  });

  it("끝에 붙이기: 빈 파일 · 줄바꿈 없는 끝 · 있는 끝", () => {
    expect(appendMemory("", "- a")).toBe("- a\n");
    expect(appendMemory("# 규칙\n- x", "- a")).toBe("# 규칙\n- x\n- a\n");
    expect(appendMemory("# 규칙\n", "- a")).toBe("# 규칙\n- a\n");
  });
});
