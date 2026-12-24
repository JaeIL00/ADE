import { describe, expect, it } from "vitest";
import { createConflictAttribution } from "./conflict-attribution.mts";

describe("충돌 원인 기억", () => {
  it("Claude로 밝혀진 충돌은 대화가 바뀌어 지금 판정이 거짓이 되어도 Claude", () => {
    const attribute = createConflictAttribution();
    const conflict = { text: "v2", mtimeMs: 1 };
    // 파일 변경 알림이 도구 결과보다 먼저: 아직 모름
    expect(attribute(conflict, false)).toBe(false);
    expect(attribute(conflict, true)).toBe(true);
    // 새 대화로 턴이 비어 지금 판정은 거짓
    expect(attribute(conflict, false)).toBe(true);
  });

  it("새 충돌(다른 변경)은 다시 판정, 충돌이 없으면 거짓", () => {
    const attribute = createConflictAttribution();
    attribute({ text: "v2", mtimeMs: 1 }, true);
    expect(attribute({ text: "v3", mtimeMs: 2 }, false)).toBe(false);
    expect(attribute(null, true)).toBe(false);
  });
});
