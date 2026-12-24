import { describe, expect, it } from "vitest";
import { splitNameTail } from "./name-tail.mts";

describe("splitNameTail", () => {
  it("긴 이름은 순번·확장자를 끝으로 떼어 둠", () => {
    expect(splitNameTail("붙여넣은 이미지 1.png")).toEqual(["붙여넣은 이미지", " 1.png"]);
    expect(splitNameTail("screenshot-2026.png")).toEqual(["screenshot-20", "26.png"]);
  });

  it("짧은 이름은 나누지 않음", () => {
    expect(splitNameTail("shot.png")).toEqual(["shot.png", ""]);
  });
});
