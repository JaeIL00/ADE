import { describe, expect, it } from "vitest";
import { ponytailLevelOf } from "./ponytail.mts";

describe("ponytailLevelOf", () => {
  it("SessionStart·mode tracker 머리글에서 레벨을 읽음", () => {
    expect(ponytailLevelOf("PONYTAIL MODE ACTIVE — level: full\n\n# Ponytail")).toBe("full");
    expect(ponytailLevelOf('{"hookSpecificOutput":{"additionalContext":"PONYTAIL MODE CHANGED — level: ultra"}}')).toBe(
      "ultra",
    );
    expect(ponytailLevelOf('{"hookSpecificOutput":{"additionalContext":"PONYTAIL MODE OFF"}}')).toBe("off");
  });

  it("다른 훅 출력·기본 레벨 알림은 무시", () => {
    expect(ponytailLevelOf('{"continue":true}')).toBeNull();
    expect(ponytailLevelOf("PONYTAIL DEFAULT SET — new sessions start in lite.")).toBeNull();
  });
});
