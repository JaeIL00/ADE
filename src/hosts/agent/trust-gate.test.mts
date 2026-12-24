import { describe, expect, it } from "vitest";
import { createTrustGate } from "./trust-gate.mts";

describe("createTrustGate", () => {
  it("Main이 보낸 루트만 신뢰하고, 목록이 오기 전에는 아무것도 신뢰하지 않는다", () => {
    const gate = createTrustGate();
    expect(gate.isTrusted("/a")).toBe(false);
    gate.set(["/a"]);
    expect(gate.isTrusted("/a")).toBe(true);
    expect(gate.isTrusted("/a/sub")).toBe(false);
    expect(gate.isTrusted("/b")).toBe(false);
  });

  it("새 목록은 이전 목록을 대체한다 (신뢰 해제 반영)", () => {
    const gate = createTrustGate();
    gate.set(["/a", "/b"]);
    gate.set(["/b"]);
    expect(gate.isTrusted("/a")).toBe(false);
  });
});
