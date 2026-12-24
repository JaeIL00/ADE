import { describe, expect, it } from "vitest";
import { TREE_DIR_DRAG_TYPE, TREE_DRAG_TYPE } from "../explorer/drag-type.mts";
import { acceptsOpenDrop, projectPathOfDrop } from "./drop-open.mts";

describe("acceptsOpenDrop (목업 04-13)", () => {
  it("OS 파일·탐색기 파일 행은 받고, 폴더 행·글 끌기는 받지 않음", () => {
    expect(acceptsOpenDrop(["Files"])).toBe(true);
    expect(acceptsOpenDrop([TREE_DRAG_TYPE])).toBe(true);
    expect(acceptsOpenDrop([TREE_DRAG_TYPE, TREE_DIR_DRAG_TYPE])).toBe(false);
    expect(acceptsOpenDrop(["text/plain"])).toBe(false);
  });
});

describe("projectPathOfDrop", () => {
  it("프로젝트 안이면 기준 경로, 밖·루트 자체면 null", () => {
    expect(projectPathOfDrop("/p/app", "/p/app/src/a.ts")).toBe("src/a.ts");
    expect(projectPathOfDrop("/p/app/", "/p/app/README.md")).toBe("README.md");
    // 이름이 겹치는 옆 폴더는 밖
    expect(projectPathOfDrop("/p/app", "/p/app2/a.ts")).toBeNull();
    expect(projectPathOfDrop("/p/app", "/p/app")).toBeNull();
  });
});
