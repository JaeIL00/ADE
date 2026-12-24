import { describe, expect, it } from "vitest";
import { TREE_DIR_DRAG_TYPE, TREE_DRAG_TYPE } from "../explorer/drag-type.mts";
import { acceptsOpenDrop } from "./drop-open.mts";

describe("acceptsOpenDrop (목업 04-13)", () => {
  it("OS 파일·탐색기 파일 행은 받고, 폴더 행·글 끌기는 받지 않음", () => {
    expect(acceptsOpenDrop(["Files"])).toBe(true);
    expect(acceptsOpenDrop([TREE_DRAG_TYPE])).toBe(true);
    expect(acceptsOpenDrop([TREE_DRAG_TYPE, TREE_DIR_DRAG_TYPE])).toBe(false);
    expect(acceptsOpenDrop(["text/plain"])).toBe(false);
  });
});
