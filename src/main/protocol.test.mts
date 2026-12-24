import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ net: {}, protocol: {} }));

const { bundleFileOf } = await import("./protocol.mts");

const ROOT = "/app/out/renderer";

describe("bundleFileOf", () => {
  it("루트는 index.html, 나머지는 번들 폴더 안 경로 (% 인코딩 해제)", () => {
    expect(bundleFileOf(ROOT, "app://bundle/")).toBe(join(ROOT, "index.html"));
    expect(bundleFileOf(ROOT, "app://bundle/assets/a%20b.js")).toBe(join(ROOT, "assets/a b.js"));
  });

  it("번들 밖을 가리키면 null", () => {
    expect(bundleFileOf(ROOT, "app://bundle/..%2F..%2Fetc%2Fpasswd")).toBeNull();
    // URL 파서가 %2E%2E 세그먼트는 먼저 접어 번들 안 경로가 됨
    expect(bundleFileOf(ROOT, "app://bundle/%2E%2E/secret")).toBe(join(ROOT, "secret"));
  });

  it("잘못된 % 인코딩은 예외 대신 null (요청이 실패하지 않고 404)", () => {
    expect(bundleFileOf(ROOT, "app://bundle/bad%E0%A4%A.js")).toBeNull();
  });
});
