import { describe, expect, it } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import {
  type EditorAction,
  type EditorState,
  diffKeyOf,
  editorReducer,
  fileTab,
  initialEditor,
  movedPathOf,
} from "./editor.mts";

const p = (path: string): ProjectPath => path as ProjectPath;
const text = (value: string, mtimeMs = 1) => ({ kind: "text" as const, text: value, mtimeMs });
const apply = (state: EditorState, ...actions: EditorAction[]): EditorState => actions.reduce(editorReducer, state);

describe("editorReducer", () => {
  it("새 파일 탭: 번호를 붙여 열고, 처음 저장하면 그 자리에서 실제 파일 탭이 됨", () => {
    const opened = apply(
      initialEditor,
      { type: "opened", path: p("a.ts"), content: text("a") },
      { type: "untitledOpened" },
      { type: "untitledOpened" },
    );
    expect(opened.tabs.map((tab) => [tab.path, tab.untitled, tab.mtimeMs])).toEqual([
      ["a.ts", false, 1],
      ["제목 없음-1", true, null],
      ["제목 없음-2", true, null],
    ]);
    expect(opened.recent).toEqual(["a.ts"]);
    const saved = apply(
      { ...opened, active: "제목 없음-1" },
      { type: "savedAs", key: "제목 없음-1", path: p("src/b.ts"), mtimeMs: 5, text: "b", at: 1 },
    );
    expect(saved.tabs.map((tab) => [tab.path, tab.untitled])).toEqual([
      ["a.ts", false],
      ["src/b.ts", false],
      ["제목 없음-2", true],
    ]);
    expect(saved.tabs[1]).toMatchObject({ savedText: "b", mtimeMs: 5, dirty: false });
    expect(saved.active).toBe("src/b.ts");
    expect(saved.disposeQueue).toEqual(["제목 없음-1"]);
  });

  it("새 파일 탭을 이미 열린 파일에 덮어써 저장하면 그 탭으로 (내용 다시 읽음)", () => {
    const state = apply(
      initialEditor,
      { type: "opened", path: p("a.ts"), content: text("old") },
      { type: "untitledOpened" },
      { type: "savedAs", key: "제목 없음-1", path: p("a.ts"), mtimeMs: 9, text: "new", at: 1 },
    );
    expect(state.tabs.map((tab) => tab.path)).toEqual(["a.ts"]);
    expect(state.tabs[0]).toMatchObject({ savedText: "new", mtimeMs: 9, reloadToken: 1 });
    expect(state.active).toBe("a.ts");
  });

  it("파일을 열면 탭이 생기고 활성이 된다, 같은 파일은 탭을 늘리지 않는다", () => {
    const state = apply(
      initialEditor,
      { type: "opened", path: p("a.ts"), content: text("a") },
      { type: "opened", path: p("b.ts"), content: text("b") },
      { type: "opened", path: p("a.ts"), content: text("a") },
    );
    expect(state.tabs.map((tab) => tab.path)).toEqual(["a.ts", "b.ts"]);
    expect(state.active).toBe("a.ts");
  });

  it("편집하면 미저장 표시, 저장하면 해제되고 새 mtime을 기억한다 (ED-02)", () => {
    const edited = apply(
      initialEditor,
      { type: "opened", path: p("a.ts"), content: text("a", 1) },
      { type: "edited", path: p("a.ts"), dirty: true },
    );
    expect(edited.tabs[0]).toMatchObject({ dirty: true, mtimeMs: 1 });
    const saved = apply(edited, { type: "saved", path: p("a.ts"), mtimeMs: 2, text: "a2", at: 1000 });
    expect(saved.tabs[0]).toMatchObject({ dirty: false, mtimeMs: 2, savedText: "a2" });
  });

  // 키 입력마다 edited가 오므로, 바뀐 게 없으면 상태를 그대로 돌려줘 구독자가 다시 그리지 않게 (감사 6번)
  it("미저장 여부가 그대로인 편집·없는 파일의 편집은 상태를 바꾸지 않는다", () => {
    const dirty = apply(
      initialEditor,
      { type: "opened", path: p("a.ts"), content: text("a", 1) },
      { type: "edited", path: p("a.ts"), dirty: true },
    );
    expect(apply(dirty, { type: "edited", path: p("a.ts"), dirty: true })).toBe(dirty);
    expect(apply(dirty, { type: "edited", path: p("없음.ts"), dirty: true })).toBe(dirty);
    const clean = apply(dirty, { type: "edited", path: p("a.ts"), dirty: false });
    expect(clean).not.toBe(dirty);
    expect(clean.tabs[0]?.dirty).toBe(false);
  });

  it("외부 변경: 미저장이 없으면 다시 불러오고, 있으면 충돌 상태 (ED-03)", () => {
    const opened = apply(initialEditor, { type: "opened", path: p("a.ts"), content: text("a", 1) });
    const reloaded = apply(opened, { type: "externalChange", path: p("a.ts"), content: text("claude", 5) });
    expect(reloaded.tabs[0]).toMatchObject({ savedText: "claude", mtimeMs: 5, conflict: null, reloadToken: 1 });

    const dirty = apply(opened, { type: "edited", path: p("a.ts"), dirty: true });
    const conflicted = apply(dirty, { type: "externalChange", path: p("a.ts"), content: text("claude", 5) });
    expect(conflicted.tabs[0]).toMatchObject({ dirty: true, mtimeMs: 1, conflict: { text: "claude", mtimeMs: 5 } });
  });

  it("외부 변경으로 바이너리·대용량이 되어도 미저장 변경은 남기고 저장 실패 사유로 알림", () => {
    const dirty = apply(
      initialEditor,
      { type: "opened", path: p("data.json"), content: text("a", 1) },
      { type: "edited", path: p("data.json"), dirty: true },
    );
    const changed = apply(dirty, {
      type: "externalChange",
      path: p("data.json"),
      content: { kind: "tooLarge", size: 6_000_000 },
    });
    expect(changed.tabs[0]).toMatchObject({ kind: "text", dirty: true, mtimeMs: 1, saveError: expect.any(String) });
  });

  it("같은 경로의 diff 탭이 먼저 열려 있어도 fileTab은 파일 탭", () => {
    const state = apply(
      initialEditor,
      { type: "diffOpened", path: p("a.ts"), diff: { staged: false, original: "old", modified: "new" } },
      { type: "opened", path: p("a.ts"), content: text("a", 7) },
    );
    expect(state.tabs).toHaveLength(2);
    expect(fileTab(state, p("a.ts"))).toMatchObject({ key: "a.ts", mtimeMs: 7 });
  });

  it("충돌 해결: 다시 불러오기는 디스크 내용으로, 내 변경 유지는 디스크 mtime 기준으로 저장 가능하게", () => {
    const conflicted = apply(
      initialEditor,
      { type: "opened", path: p("a.ts"), content: text("a", 1) },
      { type: "edited", path: p("a.ts"), dirty: true },
      { type: "externalChange", path: p("a.ts"), content: text("claude", 5) },
    );
    expect(apply(conflicted, { type: "resolveConflict", path: p("a.ts"), choice: "reload" }).tabs[0]).toMatchObject({
      dirty: false,
      savedText: "claude",
      mtimeMs: 5,
      conflict: null,
      reloadToken: 1,
    });
    expect(apply(conflicted, { type: "resolveConflict", path: p("a.ts"), choice: "keep" }).tabs[0]).toMatchObject({
      dirty: true,
      mtimeMs: 5,
      conflict: null,
      reloadToken: 0,
    });
  });

  it("충돌을 고르면 열려 있던 비교 탭을 닫고, 비교 중이었으면 파일 탭으로 (목업 04-05)", () => {
    const comparing = apply(
      initialEditor,
      { type: "opened", path: p("a.ts"), content: text("mine", 1) },
      { type: "opened", path: p("b.ts"), content: text("b", 1) },
      { type: "edited", path: p("a.ts"), dirty: true },
      { type: "externalChange", path: p("a.ts"), content: text("claude", 5) },
      {
        type: "diffOpened",
        path: p("a.ts"),
        diff: { staged: false, original: "claude", modified: "mine", conflict: true },
      },
    );
    expect(comparing.active).toBe(diffKeyOf(p("a.ts"), false, true));
    const kept = apply(comparing, { type: "resolveConflict", path: p("a.ts"), choice: "keep" });
    expect(kept.tabs.map((tab) => tab.key)).toEqual(["a.ts", "b.ts"]);
    expect(kept.active).toBe("a.ts");
    // 다른 탭을 보던 중 배너에서 골라도 낡은 비교 탭은 닫힘, 보던 탭은 그대로
    const elsewhere = apply(
      comparing,
      { type: "activate", key: "b.ts" },
      { type: "resolveConflict", path: p("a.ts"), choice: "reload" },
    );
    expect(elsewhere.tabs.map((tab) => tab.key)).toEqual(["a.ts", "b.ts"]);
    expect(elsewhere.active).toBe("b.ts");
  });

  it("탭을 닫으면 모델 정리 목록에 넣고, 이웃 탭을 활성으로", () => {
    const state = apply(
      initialEditor,
      { type: "opened", path: p("a.ts"), content: text("a") },
      { type: "opened", path: p("b.ts"), content: text("b") },
      { type: "opened", path: p("c.ts"), content: text("c") },
      { type: "activate", key: "b.ts" },
      { type: "close", key: "b.ts" },
    );
    expect(state.tabs.map((tab) => tab.path)).toEqual(["a.ts", "c.ts"]);
    expect(state.active).toBe("c.ts");
    expect(state.disposeQueue).toEqual(["b.ts"]);
    expect(apply(state, { type: "disposed", paths: [p("b.ts")] }).disposeQueue).toEqual([]);
  });

  it("바이너리·5MB 초과는 읽기 전용 안내 탭 (ED-05)", () => {
    const state = apply(initialEditor, { type: "opened", path: p("img.png"), content: { kind: "binary", size: 10 } });
    expect(state.tabs[0]).toMatchObject({ kind: "binary", size: 10 });
  });

  it("외부 삭제: 미저장이 없으면 탭을 닫고, 있으면 삭제 충돌", () => {
    const opened = apply(initialEditor, { type: "opened", path: p("a.ts"), content: text("a") });
    expect(apply(opened, { type: "externalDelete", path: p("a.ts") }).tabs).toEqual([]);
    const dirty = apply(
      opened,
      { type: "edited", path: p("a.ts"), dirty: true },
      { type: "externalDelete", path: p("a.ts") },
    );
    expect(dirty.tabs[0]?.conflict).toEqual({ deleted: true });
  });

  it("diff 탭은 같은 파일의 편집 탭과 따로 열리고, 다시 열면 내용을 갱신한다 (GT-03)", () => {
    const state = apply(
      initialEditor,
      { type: "opened", path: p("a.ts"), content: text("a") },
      { type: "diffOpened", path: p("a.ts"), diff: { staged: false, original: "old", modified: "new" } },
      { type: "diffOpened", path: p("a.ts"), diff: { staged: false, original: "old", modified: "newer" } },
    );
    expect(state.tabs.map((tab) => tab.key)).toEqual(["a.ts", diffKeyOf(p("a.ts"), false)]);
    expect(state.active).toBe("diff:work:a.ts");
    expect(state.tabs[1]?.diff?.modified).toBe("newer");
  });

  it("diff 탭에서 stage하면 같은 자리에서 비교 기준만 바뀐다 (목업 08), 반대쪽 탭이 이미 있으면 그쪽으로 합침", () => {
    const work = diffKeyOf(p("a.ts"), false);
    const staged = diffKeyOf(p("a.ts"), true);
    const state = apply(
      initialEditor,
      { type: "diffOpened", path: p("a.ts"), diff: { staged: false, original: "o", modified: "w" } },
      { type: "opened", path: p("b.ts"), content: text("b") },
      { type: "activate", key: work },
      { type: "diffOpened", path: p("a.ts"), diff: { staged: true, original: "o", modified: "w" }, replace: work },
    );
    expect(state.tabs.map((tab) => tab.key)).toEqual([staged, "b.ts"]);
    expect(state.active).toBe(staged);
    const merged = apply(
      state,
      { type: "diffOpened", path: p("a.ts"), diff: { staged: false, original: "w", modified: "w2" } },
      { type: "diffOpened", path: p("a.ts"), diff: { staged: true, original: "o", modified: "w" }, replace: work },
    );
    expect(merged.tabs.map((tab) => tab.key)).toEqual([staged, "b.ts"]);
  });

  it("뒤에서 하는 diff 갱신은 이미 닫힌 탭을 되살리지 않는다", () => {
    const state = apply(initialEditor, {
      type: "diffOpened",
      path: p("a.ts"),
      diff: { staged: false, original: "o", modified: "w" },
      focus: false,
    });
    expect(state.tabs).toEqual([]);
  });

  it("diff 탭을 닫아도 편집 모델 정리 대상에는 넣지 않고, 파일 동작은 편집 탭에만 적용", () => {
    const state = apply(
      initialEditor,
      { type: "opened", path: p("a.ts"), content: text("a") },
      { type: "diffOpened", path: p("a.ts"), diff: { staged: true, original: null, modified: "x" } },
      { type: "edited", path: p("a.ts"), dirty: true },
      { type: "close", key: diffKeyOf(p("a.ts"), true) },
    );
    expect(state.disposeQueue).toEqual([]);
    expect(state.tabs).toMatchObject([{ key: "a.ts", dirty: true }]);
  });

  it("위치 이동 요청은 매번 새 token", () => {
    const first = editorReducer(initialEditor, { type: "reveal", path: "a.ts" as ProjectPath, line: 3, column: 2 });
    const second = editorReducer(first, { type: "reveal", path: "a.ts" as ProjectPath, line: 3, column: 2 });
    expect(first.reveal).toEqual({ path: "a.ts", line: 3, column: 2, token: 1 });
    expect(second.reveal?.token).toBe(2);
  });

  it("포커스 요청은 위치를 건드리지 않고 매번 새 token", () => {
    const first = editorReducer(initialEditor, { type: "focus", path: "a.ts" as ProjectPath });
    const second = editorReducer(first, { type: "focus", path: "a.ts" as ProjectPath });
    expect(first.focusRequest).toEqual({ path: "a.ts", token: 1 });
    expect(second.focusRequest?.token).toBe(2);
    expect(second.reveal).toBeNull();
  });

  it("커서 줄 기록: 같은 줄이면 상태를 바꾸지 않는다", () => {
    const first = editorReducer(initialEditor, { type: "cursor", path: p("a.ts"), line: 3 });
    expect(first.cursor).toEqual({ path: "a.ts", line: 3 });
    expect(editorReducer(first, { type: "cursor", path: p("a.ts"), line: 3 })).toBe(first);
    expect(editorReducer(first, { type: "cursor", path: p("a.ts"), line: 4 }).cursor?.line).toBe(4);
    // 같은 줄에서 선택만 넓혀도 보고 있는 줄은 바뀜
    const focused = editorReducer(first, {
      type: "cursor",
      path: p("a.ts"),
      line: 3,
      focus: { startLine: 3, endLine: 5 },
    });
    expect(focused.cursor?.focus).toEqual({ startLine: 3, endLine: 5 });
  });
});

describe("충돌 비교 탭", () => {
  it("작업 트리 diff와 다른 탭으로 열림 (같은 경로라도 덮어쓰지 않음)", () => {
    expect(diffKeyOf("a.ts" as ProjectPath, false, true)).toBe("diff:conflict:a.ts");
    expect(diffKeyOf("a.ts" as ProjectPath, false)).toBe("diff:work:a.ts");
  });
});

describe("미리보기 탭 (목업 04)", () => {
  const open = (path: string, preview: boolean): EditorAction => ({
    type: "opened",
    path: p(path),
    content: text(path),
    preview,
  });

  it("한 번 클릭으로 연 탭은 다음 한 번 클릭이 그 자리에서 대체하고 모델 정리 대상에 넣음", () => {
    const state = apply(initialEditor, open("pinned.ts", false), open("a.ts", true), open("b.ts", true));
    expect(state.tabs.map((tab) => [tab.path, tab.preview])).toEqual([
      ["pinned.ts", false],
      ["b.ts", true],
    ]);
    expect(state.active).toBe("b.ts");
    expect(state.disposeQueue).toEqual(["a.ts"]);
  });

  it("고치기 시작하거나 고정하면 대체되지 않음", () => {
    const edited = apply(
      initialEditor,
      open("a.ts", true),
      { type: "edited", path: p("a.ts"), dirty: true },
      open("b.ts", true),
    );
    expect(edited.tabs.map((tab) => tab.path)).toEqual(["a.ts", "b.ts"]);
    expect(edited.tabs[0]?.preview).toBe(false);
    const pinned = apply(initialEditor, open("a.ts", true), { type: "pin", key: "a.ts" }, open("b.ts", true));
    // 이미 연 미리보기 탭을 고정 열기로 다시 열면 고정 (두 번 클릭의 비동기 겹침)
    expect(apply(initialEditor, open("a.ts", true), open("a.ts", false)).tabs[0]?.preview).toBe(false);
    expect(pinned.tabs.map((tab) => tab.path)).toEqual(["a.ts", "b.ts"]);
  });
});

describe("저장 실패 (목업 04)", () => {
  it("실패하면 이유를 기억하고 변경은 유지, 저장에 성공하면 비움", () => {
    const failed = apply(
      initialEditor,
      { type: "opened", path: p("a.ts"), content: text("a") },
      { type: "edited", path: p("a.ts"), dirty: true },
      { type: "saveFailed", path: p("a.ts"), message: "a.ts 파일을 저장하지 못했습니다." },
    );
    expect(failed.tabs[0]).toMatchObject({ dirty: true, saveError: "a.ts 파일을 저장하지 못했습니다." });
    const saved = apply(failed, { type: "saved", path: p("a.ts"), mtimeMs: 2, text: "a2", at: 1000 });
    expect(saved.tabs[0]).toMatchObject({ dirty: false, saveError: null });
  });
});

describe("저장 피드백 (목업 04-15)", () => {
  const opened = apply(
    initialEditor,
    { type: "opened", path: p("a.ts"), content: text("a") },
    { type: "edited", path: p("a.ts"), dirty: true },
  );

  it("쓰는 동안 저장 중, 끝나면 내리고 변경 표시는 결과대로", () => {
    const saving = apply(opened, { type: "saveStarted", path: p("a.ts") });
    expect(saving.tabs[0]).toMatchObject({ saving: true, dirty: true });
    // 실패·충돌: 스피너만 내리고 저장 안 됨 점은 남음
    expect(apply(saving, { type: "saveEnded", path: p("a.ts") }).tabs[0]).toMatchObject({ saving: false, dirty: true });
    expect(apply(saving, { type: "saved", path: p("a.ts"), mtimeMs: 2, text: "a2", at: 1 }).tabs[0]).toMatchObject({
      saving: false,
      dirty: false,
    });
  });

  it("쓰는 동안 더 고친 내용이 있으면 저장 뒤에도 변경 표시가 남음 (닫을 때 묻도록)", () => {
    const saving = apply(opened, { type: "saveStarted", path: p("a.ts") });
    expect(
      apply(saving, { type: "saved", path: p("a.ts"), mtimeMs: 2, text: "a2", current: "a2 more", at: 1 }).tabs[0],
    ).toMatchObject({ saving: false, dirty: true, savedText: "a2", mtimeMs: 2 });
  });

  it("성공하면 어느 파일을 언제 저장했는지 기억, 다시 저장하면 token이 바뀜 (같은 분이어도 새로 보이게)", () => {
    const first = apply(opened, { type: "saved", path: p("a.ts"), mtimeMs: 2, text: "a2", at: 1000 });
    expect(first.lastSaved).toEqual({ path: "a.ts", at: 1000, token: 1 });
    const again = apply(first, { type: "saved", path: p("a.ts"), mtimeMs: 3, text: "a3", at: 1000 });
    expect(again.lastSaved?.token).toBe(2);
    // 실패는 마지막 성공을 바꾸지 않음
    expect(apply(again, { type: "saveFailed", path: p("a.ts"), message: "x" }).lastSaved?.token).toBe(2);
  });
});

describe("최근 연 파일 (⌘P, 목업 03-05b)", () => {
  it("파일 탭이 앞으로 올 때마다 맨 앞으로, diff 탭은 넣지 않음, 지워진 파일은 뺌", () => {
    const opened = apply(
      initialEditor,
      { type: "opened", path: p("a.ts"), content: text("a") },
      { type: "opened", path: p("b.ts"), content: text("b") },
      { type: "activate", key: "a.ts" },
    );
    expect(opened.recent).toEqual(["a.ts", "b.ts"]);
    const diff = apply(opened, {
      type: "diffOpened",
      path: p("c.ts"),
      diff: { staged: false, original: "", modified: "c" },
    });
    expect(diff.recent).toEqual(["a.ts", "b.ts"]);
    expect(apply(opened, { type: "externalDelete", path: p("b.ts") }).recent).toEqual(["a.ts"]);
  });
});

describe("옮기기·이름 바꾸기 (탐색기 끌기)", () => {
  const opened = apply(
    initialEditor,
    { type: "opened", path: p("src/a.ts"), content: text("a", 1) },
    { type: "opened", path: p("src/lib/b.ts"), content: text("b", 1) },
    { type: "opened", path: p("other.ts"), content: text("o", 1) },
    { type: "edited", path: p("src/a.ts"), dirty: true },
    { type: "activate", key: "src/a.ts" },
    { type: "cursor", path: p("src/a.ts"), line: 3 },
  );

  it("옮긴 경로: 자신·폴더 안만, 이름이 앞부분만 같은 형제는 아님", () => {
    expect(movedPathOf(p("src/a.ts"), p("src/a.ts"), p("lib/a.ts"))).toBe("lib/a.ts");
    expect(movedPathOf(p("src/lib/b.ts"), p("src"), p("app/src"))).toBe("app/src/lib/b.ts");
    expect(movedPathOf(p("src2/c.ts"), p("src"), p("app/src"))).toBeNull();
  });

  it("파일을 옮기면 탭이 새 경로로 남고 저장 안 한 변경·활성·최근·커서가 따라감, 옛 모델은 정리", () => {
    const state = apply(opened, { type: "renamed", from: p("src/a.ts"), to: p("lib/a2.ts") });
    expect(state.tabs.map((tab) => tab.key)).toEqual(["lib/a2.ts", "src/lib/b.ts", "other.ts"]);
    expect(state.tabs[0]).toMatchObject({ path: "lib/a2.ts", dirty: true, savedText: "a", mtimeMs: 1, conflict: null });
    expect(state.active).toBe("lib/a2.ts");
    expect(state.recent).toEqual(["lib/a2.ts", "other.ts", "src/lib/b.ts"]);
    expect(state.cursor).toEqual({ path: "lib/a2.ts", line: 3 });
    expect(state.disposeQueue).toEqual(["src/a.ts"]);
  });

  it("폴더를 옮기면 그 안 탭 모두 따라가고, 활성 탭 순서·최근 순서는 그대로", () => {
    const state = apply(opened, { type: "renamed", from: p("src"), to: p("app/src") });
    expect(state.tabs.map((tab) => tab.path)).toEqual(["app/src/a.ts", "app/src/lib/b.ts", "other.ts"]);
    expect(state.recent).toEqual(["app/src/a.ts", "other.ts", "app/src/lib/b.ts"]);
    expect(state.disposeQueue).toEqual(["src/a.ts", "src/lib/b.ts"]);
  });

  it("뒤이어 오는 옛 경로 삭제 이벤트는 옮긴 탭을 닫거나 '삭제됨'으로 만들지 않음", () => {
    const state = apply(
      opened,
      { type: "renamed", from: p("src"), to: p("app/src") },
      { type: "externalDelete", path: p("src/a.ts") },
      { type: "externalDelete", path: p("src/lib/b.ts") },
    );
    expect(state.tabs.map((tab) => [tab.path, tab.conflict])).toEqual([
      ["app/src/a.ts", null],
      ["app/src/lib/b.ts", null],
      ["other.ts", null],
    ]);
  });

  it("작업 트리·충돌 diff 탭은 따라가고, staged·커밋 diff는 기록이라 그대로", () => {
    const diffs = apply(
      initialEditor,
      { type: "diffOpened", path: p("a.ts"), diff: { staged: false, original: "", modified: "a" } },
      { type: "diffOpened", path: p("a.ts"), diff: { staged: false, original: "", modified: "a", conflict: true } },
      { type: "diffOpened", path: p("a.ts"), diff: { staged: true, original: "", modified: "a" } },
      {
        type: "diffOpened",
        path: p("a.ts"),
        diff: { staged: true, original: "", modified: "a", commit: { hash: "abc", shortHash: "abc" } },
      },
    );
    const state = apply(diffs, { type: "renamed", from: p("a.ts"), to: p("b.ts") });
    expect(state.tabs.map((tab) => tab.key)).toEqual([
      "diff:work:b.ts",
      "diff:conflict:b.ts",
      "diff:staged:a.ts",
      "diff:commit-abc:a.ts",
    ]);
    // diff 탭 모델은 DiffEditor가 정리
    expect(state.disposeQueue).toEqual([]);
    expect(state.active).toBe("diff:commit-abc:a.ts");
  });
});
