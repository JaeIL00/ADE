import { describe, expect, it } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { type EditorState, editorReducer, initialEditor } from "../../stores/editor.mts";
import { blameLabel, blameTargetOf } from "./blame-model.mts";

const p = (path: string): ProjectPath => path as ProjectPath;
const opened = (path: string): EditorState =>
  editorReducer(initialEditor, { type: "opened", path: p(path), content: { kind: "text", text: "a", mtimeMs: 1 } });

describe("blameLabel", () => {
  const authors = ["신재일", null];

  it("커서 줄의 작성자, 커밋 전 줄은 '커밋 전'", () => {
    expect(blameLabel(authors, 1)).toBe("신재일");
    expect(blameLabel(authors, 2)).toBe("커밋 전");
  });

  it("커서가 없거나 범위를 벗어난 줄은 표시 없음", () => {
    expect(blameLabel(authors, null)).toBeNull();
    expect(blameLabel(authors, 3)).toBeNull();
    expect(blameLabel([], 1)).toBeNull();
  });
});

describe("blameTargetOf", () => {
  it("활성 파일 탭의 경로", () => {
    expect(blameTargetOf(opened("a.ts"))).toBe("a.ts");
  });

  it("탭 없음·저장 전 변경·diff 탭은 대상 없음", () => {
    expect(blameTargetOf(initialEditor)).toBeNull();
    expect(blameTargetOf(editorReducer(opened("a.ts"), { type: "edited", path: p("a.ts"), dirty: true }))).toBeNull();
    const diff = editorReducer(opened("a.ts"), {
      type: "diffOpened",
      path: p("a.ts"),
      diff: { staged: false, original: "a", modified: "b" },
    });
    expect(blameTargetOf(diff)).toBeNull();
  });
});
