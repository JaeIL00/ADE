import { describe, expect, it } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import {
  canMoveInto,
  explorerMenuItems,
  explorerMultiMenuItems,
  fileCommandOfKey,
  insertDraftRow,
  nameError,
  nameIssue,
  remapPath,
  targetDirOf,
  isWithin,
  trashDescription,
  trashTitle,
} from "./file-ops.mts";
import type { TreeRowModel } from "./tree-model.mts";

const p = (path: string): ProjectPath => path as ProjectPath;
const row = (path: string, depth: number, type: "dir" | "file"): TreeRowModel => ({
  path: p(path),
  name: path.split("/").at(-1) ?? path,
  type,
  depth,
  expanded: type === "dir",
  loading: false,
  ignored: false,
  badge: null,
  descendantBadge: null,
});

describe("targetDirOf", () => {
  it("폴더는 자신, 파일은 부모, 없으면 루트", () => {
    expect(targetDirOf(row("src", 0, "dir"))).toBe("src");
    expect(targetDirOf(row("src/a.ts", 1, "file"))).toBe("src");
    expect(targetDirOf(row("a.ts", 0, "file"))).toBe("");
    expect(targetDirOf(null)).toBe("");
  });
});

describe("nameError", () => {
  it.each(["a.ts", "lib/b.ts", ".env", "..foo"])("%s는 허용", (name) => expect(nameError(name)).toBeNull());
  it.each(["", "  ", "/a", "a/", "a//b", "../a", "a/./b", "a\\b"])("%j는 거부", (name) =>
    expect(nameError(name)).not.toBeNull(),
  );
});

describe("nameIssue", () => {
  const siblings = [
    { name: "Button.tsx", type: "file" },
    { name: "forms", type: "dir" },
  ];
  const file = { type: "file", current: null } as const;

  it("같은 이름은 종류와 실제 이름으로, 대소문자만 달라도 충돌 (macOS 기본 볼륨)", () => {
    expect(nameIssue("Button.tsx", siblings, file)).toEqual({
      tone: "error",
      text: "‘Button.tsx’ 파일이 이 폴더에 이미 있습니다. 다른 이름을 입력하세요.",
    });
    expect(nameIssue("button.tsx", siblings, file)?.tone).toBe("error");
    expect(nameIssue("Forms", siblings, { type: "dir", current: null })?.text).toContain("‘forms’ 폴더가");
  });

  it("있는 폴더 안에 만드는 경로는 충돌 아님, 파일 아래로는 충돌", () => {
    expect(nameIssue("forms/Field.tsx", siblings, file)).toBeNull();
    expect(nameIssue("Button.tsx/x.ts", siblings, file)?.tone).toBe("error");
  });

  it("이름 바꾸기: 자기 자신·대소문자만 바꾸기는 충돌 아님", () => {
    const rename = { type: "file", current: "Button.tsx" } as const;
    expect(nameIssue("Button.tsx", siblings, rename)).toBeNull();
    expect(nameIssue("button.tsx", siblings, rename)).toBeNull();
    expect(nameIssue("forms", siblings, rename)?.tone).toBe("error");
  });

  it("점으로 시작하면 숨김 안내(막지 않음), 비었으면 아무것도", () => {
    expect(nameIssue(".env", siblings, file)).toEqual({
      tone: "info",
      text: "숨김 파일로 만들어집니다.",
    });
    expect(nameIssue(".cache", siblings, { type: "dir", current: "cache" })?.text).toBe("숨김 폴더로 바뀝니다.");
    expect(nameIssue("  ", siblings, file)).toBeNull();
    expect(nameIssue(".", siblings, file)).toBeNull();
  });
});

describe("canMoveInto", () => {
  it("같은 폴더·자기 자신·하위로는 못 옮긴다", () => {
    expect(canMoveInto(p("src/a.ts"), p("src"))).toBe(false);
    expect(canMoveInto(p("src"), p("src"))).toBe(false);
    expect(canMoveInto(p("src"), p("src/api"))).toBe(false);
    expect(canMoveInto(p("a.ts"), p(""))).toBe(false);
  });

  it("다른 폴더·루트로는 옮길 수 있다 (이름이 비슷한 형제 포함)", () => {
    expect(canMoveInto(p("src/a.ts"), p(""))).toBe(true);
    expect(canMoveInto(p("src"), p("srcx"))).toBe(true);
  });
});

describe("remapPath", () => {
  it("자신과 하위 경로만 새 경로로", () => {
    expect(remapPath(p("src"), p("src"), p("lib"))).toBe("lib");
    expect(remapPath(p("src/a/b.ts"), p("src"), p("lib"))).toBe("lib/a/b.ts");
    expect(remapPath(p("srcx/a.ts"), p("src"), p("lib"))).toBe("srcx/a.ts");
  });
});

describe("insertDraftRow", () => {
  const rows = [row("src", 0, "dir"), row("src/a.ts", 1, "file"), row("b.ts", 0, "file")];

  it("부모 폴더 바로 아래에 한 단계 깊게 끼운다", () => {
    const result = insertDraftRow(rows, { kind: "create", parent: p("src"), type: "file" });
    expect(result.map((r) => [r.depth, r.draft ?? false])).toEqual([
      [0, false],
      [1, true],
      [1, false],
      [0, false],
    ]);
  });

  it("루트면 맨 위, 이름 변경이나 부모가 안 보이면 그대로", () => {
    expect(insertDraftRow(rows, { kind: "create", parent: p(""), type: "dir" })[0]).toMatchObject({
      depth: 0,
      draft: true,
      type: "dir",
    });
    expect(insertDraftRow(rows, { kind: "rename", path: p("b.ts") })).toBe(rows);
    expect(insertDraftRow(rows, { kind: "create", parent: p("gone"), type: "file" })).toBe(rows);
  });
});

describe("explorerMenuItems", () => {
  const ids = (items: ReturnType<typeof explorerMenuItems>) =>
    items.flatMap((item) => (item.type === "item" ? [item.id] : []));

  it("행이 있으면 이름 변경·휴지통 포함(파일은 채팅에 첨부도), 빈 곳이면 생성·Finder·경로만", () => {
    expect(ids(explorerMenuItems(row("a.ts", 0, "file")))).toEqual([
      "newFile",
      "newFolder",
      "reveal",
      "copyPath",
      "copyRelativePath",
      "attach",
      "rename",
      "trash",
    ]);
    // 폴더도 첨부 (@경로/ 참조, 목업 03-09b)
    expect(ids(explorerMenuItems(row("src", 0, "dir")))).toContain("attach");
    expect(ids(explorerMenuItems(null))).toEqual(["newFile", "newFolder", "reveal", "copyPath"]);
  });

  it("폴더만: 터미널에서 열기·하위 모두 접기 — 접을 하위가 없으면 숨기지 않고 비활성 (목업 03-06b)", () => {
    expect(ids(explorerMenuItems(row("src", 0, "dir")))).toEqual([
      "newFile",
      "newFolder",
      "reveal",
      "openInTerminal",
      "copyPath",
      "copyRelativePath",
      "attach",
      "collapseChildren",
      "rename",
      "trash",
    ]);
    const collapse = (open: boolean) =>
      explorerMenuItems(row("src", 0, "dir"), open).find(
        (item) => item.type === "item" && item.id === "collapseChildren",
      );
    expect(collapse(false)).toMatchObject({ enabled: false });
    expect(collapse(true)).not.toHaveProperty("enabled");
    expect(ids(explorerMenuItems(row("a.ts", 0, "file")))).not.toContain("openInTerminal");
  });
});

describe("fileCommandOfKey", () => {
  const key = (init: Partial<KeyboardEvent>) =>
    fileCommandOfKey({ key: "", code: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...init });

  it("⇧⌘L은 채팅에 첨부 (⌘L만은 아님)", () => {
    expect(key({ key: "L", code: "KeyL", metaKey: true, shiftKey: true })).toBe("attach");
    expect(key({ key: "l", code: "KeyL", metaKey: true })).toBeNull();
  });

  it("메뉴 accelerator와 같은 조합", () => {
    expect(key({ key: "F2" })).toBe("rename");
    expect(key({ key: "Backspace", metaKey: true })).toBe("trash");
    expect(key({ key: "ç", code: "KeyC", metaKey: true, altKey: true })).toBe("copyPath");
    expect(key({ key: "Ç", code: "KeyC", metaKey: true, altKey: true, shiftKey: true })).toBe("copyRelativePath");
  });

  it("수정 키 없는 Backspace·일반 키는 무시", () => {
    expect(key({ key: "Backspace" })).toBeNull();
    expect(key({ key: "c", code: "KeyC", metaKey: true })).toBeNull();
  });
});

describe("trashDescription (목업 03-08)", () => {
  const none = { isDir: false, changed: 0, touched: 0, openTabs: 0, dirtyTabs: 0 };
  it("평범한 파일은 되살리는 법만", () => {
    expect(trashDescription(none)).toBe("Finder의 휴지통에서 되살릴 수 있습니다.");
  });

  it("파일: 변경·Claude 수정·탭 결과를 이 항목에 맞게", () => {
    expect(trashDescription({ ...none, changed: 1, touched: 1, openTabs: 1 })).toBe(
      "Finder의 휴지통에서 되살릴 수 있습니다. 커밋하지 않은 변경이 있습니다. 이번 대화에서 Claude가 고친 파일입니다. 열린 탭 1개는 닫힙니다.",
    );
  });

  it("폴더: 안쪽 개수로, 저장하지 않은 탭은 남는다고", () => {
    expect(trashDescription({ isDir: true, changed: 3, touched: 2, openTabs: 0, dirtyTabs: 1 })).toBe(
      "폴더 안의 파일도 함께 옮겨집니다. Finder의 휴지통에서 되살릴 수 있습니다. 커밋하지 않은 변경이 있는 파일 3개가 들어 있습니다. 이번 대화에서 Claude가 고친 파일 2개가 들어 있습니다. 저장하지 않은 탭 1개는 남아 '삭제됨'으로 표시됩니다.",
    );
  });

  it("안쪽 판단은 경로 경계로 (src/ab는 src/a 안이 아님)", () => {
    expect([isWithin("src/a/b.ts", "src/a"), isWithin("src/a", "src/a"), isWithin("src/ab.ts", "src/a")]).toEqual([
      true,
      true,
      false,
    ]);
  });
});

describe("다중 선택 메뉴·휴지통 (목업 03-06b)", () => {
  it("개수를 라벨에, 하나에만 맞는 동작은 숨기지 않고 비활성, 폴더도 첨부 개수에 (목업 03-09b)", () => {
    const items = explorerMultiMenuItems(3).flatMap((item) => (item.type === "item" ? [item] : []));
    expect(items.map((item) => item.label)).toEqual([
      "새 파일…",
      "새 폴더…",
      "Finder에서 보기",
      "경로 3개 복사",
      "상대 경로 3개 복사",
      "채팅에 3개 첨부",
      "이름 변경…",
      "3개 항목을 휴지통으로 이동",
    ]);
    expect(items.filter((item) => item.enabled === false).map((item) => item.id)).toEqual([
      "newFile",
      "newFolder",
      "rename",
    ]);
    const folders = explorerMultiMenuItems(2).find((item) => item.type === "item" && item.id === "attach");
    expect(folders).toMatchObject({ label: "채팅에 2개 첨부" });
    expect(folders).not.toHaveProperty("enabled");
  });

  it("휴지통 제목은 하나면 이름, 여럿이면 개수 · 여러 파일이면 변경도 개수로", () => {
    expect(trashTitle(["src/a.ts"])).toBe('"a.ts" 항목을 휴지통으로 옮길까요?');
    expect(trashTitle(["a.ts", "b.ts"])).toBe("2개 항목을 휴지통으로 옮길까요?");
    expect(trashDescription({ isDir: false, changed: 2, touched: 0, openTabs: 0, dirtyTabs: 0, count: 2 })).toBe(
      "Finder의 휴지통에서 되살릴 수 있습니다. 커밋하지 않은 변경이 있는 파일 2개가 들어 있습니다.",
    );
  });
});
