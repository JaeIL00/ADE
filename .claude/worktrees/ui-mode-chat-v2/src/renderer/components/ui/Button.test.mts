import { describe, expect, it } from "vitest";
import { buttonVariants } from "./Button.tsx";

// 목업 13-06 버튼 변형 × 상태: 채운 버튼·위험 버튼도 hover와 눌림이 서로 다르게 보임
describe("buttonVariants 상태", () => {
  it("Primary 눌림은 hover보다 어둡게", () => {
    expect(buttonVariants({ variant: "primary" })).toContain("active:brightness-92");
  });
  it("Destructive는 hover 밝게 · 눌림 어둡게, Destructive Plain도 눌림이 있음", () => {
    const destructive = buttonVariants({ variant: "destructive" });
    expect(destructive).toContain("hover:brightness-108");
    expect(destructive).toContain("active:brightness-90");
    expect(buttonVariants({ variant: "destructivePlain" })).toContain("active:brightness-95");
  });
  it("밝기 변화도 부드럽게 전환", () => {
    expect(buttonVariants({}).split(" ")).toContain("transition");
  });
});
