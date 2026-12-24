import { describe, expect, it } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { TreeEntry } from "#shared/domain/fs.mts";
import type { GitFileStatus } from "#shared/domain/git.mts";
import {
  GIT_BADGE_ICON,
  GIT_BADGE_LABEL,
  GIT_BADGE_TEXT,
  buildGitIndex,
  expandableDirs,
  flattenTree,
  gitBadgeOf,
  hasPendingDirs,
  parentDirsOf,
} from "./tree-model.mts";

const p = (path: string): ProjectPath => path as ProjectPath;
const dir = (path: string, ignored = false): TreeEntry => ({
  name: path.split("/").at(-1) ?? path,
  path: p(path),
  type: "dir",
  ignored,
});
const file = (path: string, ignored = false): TreeEntry => ({ ...dir(path, ignored), type: "file" });
const status = (path: string, index: GitFileStatus["index"], worktree: GitFileStatus["worktree"], conflict = false) =>
  ({ path: p(path), index, worktree, conflict }) as GitFileStatus;

describe("gitBadgeOf (DS 3.6)", () => {
  it.each([
    [status("a", "modified", "unmodified"), "M"],
    [status("a", "unmodified", "modified"), "M"],
    [status("a", "added", "modified"), "A"],
    [status("a", "unmodified", "untracked"), "U"],
    [status("a", "unmodified", "deleted"), "D"],
    [status("a", "renamed", "modified"), "R"],
    [status("a", "modified", "modified", true), "!"],
    [status("a", "unmodified", "ignored"), null],
  ] as const)("%j → %s", (value, badge) => expect(gitBadgeOf(value)).toBe(badge));
});

describe("flattenTree", () => {
  const entries = new Map<ProjectPath, readonly TreeEntry[]>([
    [p(""), [dir("src"), dir("node_modules", true), file("package.json")]],
    [p("src"), [dir("src/api"), file("src/App.tsx")]],
    [p("src/api"), [file("src/api/auth.mts")]],
  ]);

  it("펼친 폴더만 자식을 포함하고 깊이를 매긴다", () => {
    const rows = flattenTree({ expanded: new Set([p("src")]), entries, git: buildGitIndex([]) });
    expect(rows.map((row) => [row.path, row.depth, row.expanded])).toEqual([
      ["src", 0, true],
      ["src/api", 1, false],
      ["src/App.tsx", 1, false],
      ["node_modules", 0, false],
      ["package.json", 0, false],
    ]);
  });

  it("펼친 빈 폴더는 '비어 있음', 읽지 못한 폴더는 원인 안내 행 (불러오는 중으로 남지 않음, 목업 03-10)", () => {
    const withEmpty = new Map([...entries, [p("src/api"), []]]);
    const rows = flattenTree({
      expanded: new Set([p("src"), p("src/api"), p("node_modules")]),
      entries: withEmpty,
      git: buildGitIndex([]),
      errors: new Map([[p("node_modules"), "EACCES: 권한 없음"]]),
    });
    expect(rows.find((row) => row.path === "node_modules")).toMatchObject({ loading: false });
    expect(rows.filter((row) => row.note).map((row) => [row.note?.kind, row.name, row.depth])).toEqual([
      ["empty", "비어 있음", 2],
      ["error", "EACCES: 권한 없음", 1],
    ]);
    // 안내 행은 그 폴더 바로 아래, 다음 형제 앞
    const names = rows.map((row) => row.name);
    expect(names.indexOf("비어 있음")).toBe(names.indexOf("api") + 1);
  });

  it("읽지 못한 폴더는 기다리지 않음 (전체 펼치기가 끝남)", () => {
    expect(hasPendingDirs(entries, new Set([p("src"), p("lib")]))).toBe(true);
    expect(hasPendingDirs(entries, new Set([p("src"), p("lib")]), new Map([[p("lib"), "x"]]))).toBe(false);
  });

  it("펼쳤지만 아직 목록이 없으면 loading 행 표시", () => {
    const rows = flattenTree({ expanded: new Set([p("src"), p("node_modules")]), entries, git: buildGitIndex([]) });
    expect(rows.find((row) => row.path === "node_modules")).toMatchObject({ expanded: true, loading: true });
  });

  it("파일에 Git 배지, 변경된 파일을 품은 폴더에 변경 표시", () => {
    const git = buildGitIndex([
      status("src/api/auth.mts", "added", "unmodified"),
      status("package.json", "unmodified", "modified"),
    ]);
    const rows = flattenTree({ expanded: new Set([p("src"), p("src/api")]), entries, git });
    const byPath = Object.fromEntries(rows.map((row) => [row.path, row]));
    expect(byPath["src/api/auth.mts"]).toMatchObject({ badge: "A", descendantBadge: null });
    expect(byPath["package.json"]).toMatchObject({ badge: "M" });
    expect(byPath["src"]).toMatchObject({ badge: null, descendantBadge: "A" });
    expect(byPath["src/api"]).toMatchObject({ descendantBadge: "A" });
    expect(byPath["src/App.tsx"]).toMatchObject({ badge: null });
  });

  it("폴더의 변경 표시는 자손 중 가장 강한 상태 (충돌 > 삭제 > … > 수정)", () => {
    const git = buildGitIndex([
      status("src/a.ts", "unmodified", "modified"),
      status("src/b.ts", "modified", "modified", true),
    ]);
    expect(git.descendantBadge.get(p("src"))).toBe("!");
    expect(git.descendantBadge.get(p(""))).toBe("!");
  });

  it("무시된 항목은 ignored 표시를 유지한다 (숨기지 않고 흐리게, FM-02)", () => {
    const rows = flattenTree({ expanded: new Set(), entries, git: buildGitIndex([]) });
    expect(rows.find((row) => row.path === "node_modules")?.ignored).toBe(true);
  });
});

describe("expandableDirs·hasPendingDirs (전체 펼치기)", () => {
  const entries = new Map<ProjectPath, readonly TreeEntry[]>([
    [p(""), [dir("src"), dir("node_modules", true), file("a.ts")]],
    [p("src"), [dir("src/api"), file("src/b.ts")]],
  ]);

  it("불러온 목록 중 접힌 폴더만, 무시 폴더 제외", () =>
    expect(expandableDirs(entries, new Set([p("src")]))).toEqual([p("src/api")]));

  it("펼쳤지만 목록이 없는 폴더가 있으면 대기 중", () => {
    expect(hasPendingDirs(entries, new Set([p("src"), p("src/api")]))).toBe(true);
    expect(hasPendingDirs(entries, new Set([p("src")]))).toBe(false);
  });
});

describe("parentDirsOf", () => {
  it("루트를 뺀 조상 폴더를 얕은 순서로", () =>
    expect(parentDirsOf(p("src/api/a.ts"))).toEqual([p("src"), p("src/api")]));

  it("루트 바로 아래 파일은 빈 목록", () => expect(parentDirsOf(p("a.ts"))).toEqual([]));
});

describe("Git 배지 색·뜻 (DS 3.6)", () => {
  it("모든 배지에 색 토큰과 뜻이 있음 (탐색기·Git 패널·턴 요약이 같은 값)", () => {
    const badges = ["M", "A", "U", "D", "R", "!"] as const;
    badges.forEach((badge) => {
      expect(GIT_BADGE_TEXT[badge]).toMatch(/^text-git-/);
      expect(GIT_BADGE_LABEL[badge]).not.toBe("");
    });
    expect(GIT_BADGE_LABEL.U).toBe("새 파일");
  });

  it("추가·수정·삭제·이름 변경·충돌은 모양이 서로 다름 (색 없이 구별)", () =>
    expect(new Set((["A", "M", "D", "R", "!"] as const).map((badge) => GIT_BADGE_ICON[badge])).size).toBe(5));
});
