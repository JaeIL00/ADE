import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ shell: { openExternal: vi.fn() } }));

const { isOpenableExternal } = await import("./security.mts");

describe("isOpenableExternal", () => {
  it("https 전부와 이 컴퓨터의 http(개발 서버)만 연다", () => {
    expect(isOpenableExternal("https://example.com")).toBe(true);
    expect(isOpenableExternal("http://localhost:5173/")).toBe(true);
    expect(isOpenableExternal("http://127.0.0.1:3000")).toBe(true);
    expect(isOpenableExternal("http://[::1]:8080")).toBe(true);
    expect(isOpenableExternal("http://example.com")).toBe(false);
    expect(isOpenableExternal("http://localhost.evil.com")).toBe(false);
    expect(isOpenableExternal("file:///etc/passwd")).toBe(false);
    expect(isOpenableExternal("javascript:alert(1)")).toBe(false);
    expect(isOpenableExternal("not a url")).toBe(false);
  });
});
