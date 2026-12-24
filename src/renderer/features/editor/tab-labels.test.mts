import { describe, expect, it } from "vitest";
import { tabHintsOf } from "./tab-labels.mts";

describe("tabHintsOf", () => {
  it("이름이 겹치지 않으면 힌트 없음", () => {
    expect(tabHintsOf(["src/a.ts", "src/b.ts"]).size).toBe(0);
  });

  it("겹치면 가장 가까운 상위 폴더로 구분", () => {
    const hints = tabHintsOf(["src/components/index.ts", "src/hooks/index.ts", "README.md"]);
    expect(hints.get("src/components/index.ts")).toBe("components");
    expect(hints.get("src/hooks/index.ts")).toBe("hooks");
    expect(hints.has("README.md")).toBe(false);
  });

  it("가까운 폴더도 같으면 한 단계 더, 루트 파일은 '루트'", () => {
    const hints = tabHintsOf(["x/ui/index.ts", "y/ui/index.ts", "index.ts"]);
    expect(hints.get("x/ui/index.ts")).toBe("x/ui");
    expect(hints.get("y/ui/index.ts")).toBe("y/ui");
    expect(hints.get("index.ts")).toBe("루트");
  });
});
