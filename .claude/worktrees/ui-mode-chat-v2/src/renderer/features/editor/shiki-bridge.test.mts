import { describe, expect, it } from "vitest";
import { normalizeColor, scopeIndexOf } from "./shiki-bridge.mts";

describe("normalizeColor", () => {
  it("# 빼고 소문자, 짧은 표기는 늘림", () => {
    expect(normalizeColor("#CF222E")).toBe("cf222e");
    expect(normalizeColor("#abc")).toBe("aabbcc");
    expect(normalizeColor(undefined)).toBe("");
  });
});

describe("scopeIndexOf", () => {
  it("같은 색·모양이면 먼저 나온 규칙의 scope (테마를 바꿔도 같은 이름으로 다시 칠함)", () => {
    const rules = [
      { token: "keyword", foreground: "CF222E" },
      { token: "storage", foreground: "cf222e" },
      { token: "comment", foreground: "6E7781", fontStyle: "italic" },
      { token: "plain" },
    ];
    const index = scopeIndexOf(rules);
    expect(index.get("cf222e|")).toBe("keyword");
    expect(index.get("6e7781|italic")).toBe("comment");
    expect(index.size).toBe(2);
  });
});
