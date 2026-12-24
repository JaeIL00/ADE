import { describe, expect, it } from "vitest";
import { originOf } from "./origin.mts";

describe("originOf", () => {
  it.each([
    ["app://bundle/index.html", "app://bundle"],
    ["app://bundle/assets/x.js?v=1#top", "app://bundle"],
    ["http://localhost:5173/", "http://localhost:5173"],
    ["https://example.com/a", "https://example.com"],
    ["not a url", "null"],
  ])("%s → %s", (url, expected) => {
    expect(originOf(url)).toBe(expected);
  });

  it("다른 호스트의 커스텀 스킴은 구분한다", () => {
    expect(originOf("app://evil/index.html")).not.toBe(originOf("app://bundle/index.html"));
  });
});
