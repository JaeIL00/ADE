import { describe, expect, it } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { GitFileStatus } from "#shared/domain/git.mts";
import {
  SUBJECT_LIMIT,
  limitRows,
  commitTimeLabel,
  changedFileCount,
  firstLineOverflow,
  withCoAuthor,
  CO_AUTHOR_TRAILER,
  gitTreeRows,
  splitGitFiles,
  syncActionOf,
  publishPlanOf,
  GITIGNORE_DEFAULT,
  suggestsGitignore,
} from "./git-model.mts";

const f = (
  path: string,
  index: GitFileStatus["index"],
  worktree: GitFileStatus["worktree"],
  conflict = false,
): GitFileStatus => ({
  path: path as ProjectPath,
  index,
  worktree,
  conflict,
});

describe("splitGitFiles (GT-02)", () => {
  it("staged·changes 분리, 둘 다 바뀐 파일은 양쪽에, 배지·이름·폴더", () => {
    const { staged, changes } = splitGitFiles([
      f("src/a.ts", "modified", "unmodified"),
      f("src/b.ts", "modified", "modified"),
      f("new.ts", "unmodified", "untracked"),
      f("gone.ts", "unmodified", "deleted"),
    ]);
    expect(staged.map((row) => [row.path, row.badge])).toEqual([
      ["src/a.ts", "M"],
      ["src/b.ts", "M"],
    ]);
    expect(changes.map((row) => [row.path, row.badge])).toEqual([
      ["src/b.ts", "M"],
      ["new.ts", "U"],
      ["gone.ts", "D"],
    ]);
    expect(staged[0]).toMatchObject({ name: "a.ts", dir: "src" });
  });

  it("충돌 파일은 conflicts에만 ! 배지 (staged·changes에는 없음), ignored는 제외", () => {
    const { conflicts, staged, changes } = splitGitFiles([
      f("c.ts", "modified", "modified", true),
      f("dist", "unmodified", "ignored"),
    ]);
    expect(conflicts.map((row) => [row.path, row.badge])).toEqual([["c.ts", "!"]]);
    expect(staged).toEqual([]);
    expect(changes).toEqual([]);
  });

  it("rename은 새 이름에 R", () => {
    const { staged } = splitGitFiles([{ ...f("new.ts", "renamed", "unmodified"), origPath: "old.ts" as ProjectPath }]);
    expect(staged[0]).toMatchObject({ badge: "R", origPath: "old.ts" });
  });
});

describe("firstLineOverflow", () => {
  it("첫 줄이 72자를 넘으면 초과 시작 위치, 아니면 null", () => {
    expect(SUBJECT_LIMIT).toBe(72);
    expect(firstLineOverflow("짧은 제목\n본문은 길어도 됨".padEnd(200, "x"))).toBeNull();
    expect(firstLineOverflow("a".repeat(80))).toBe(72);
  });
});

describe("changedFileCount", () => {
  it("staged·unstaged 양쪽 파일은 한 번만, 무시 파일은 제외", () =>
    expect(
      changedFileCount([
        f("a.ts", "modified", "modified"),
        f("b.ts", "unmodified", "untracked"),
        f("c.log", "unmodified", "ignored"),
      ]),
    ).toBe(2));
});

describe("syncActionOf", () => {
  const branch = { head: "main", upstream: "origin/main", ahead: 0, behind: 0, detached: false };

  it("받을 커밋이 있으면 풀 먼저, 없으면 푸시, 맞춰져 있으면 없음", () => {
    expect(syncActionOf({ ...branch, ahead: 2, behind: 3 })).toEqual({ kind: "pull", count: 3 });
    expect(syncActionOf({ ...branch, ahead: 2 })).toEqual({ kind: "push", count: 2 });
    expect(syncActionOf(branch)).toBeNull();
  });

  it("upstream이 없으면 게시, detached·상태 없음은 없음", () => {
    expect(syncActionOf({ head: "feat/x", ahead: 0, behind: 0, detached: false })).toEqual({ kind: "publish" });
    expect(syncActionOf({ ...branch, ahead: 1, detached: true })).toBeNull();
    expect(syncActionOf(undefined)).toBeNull();
  });
  it("upstream이 없어도 원격이 하나도 없으면 게시 버튼 없음 (반드시 실패)", () => {
    expect(syncActionOf({ head: "main", ahead: 0, behind: 0, detached: false }, true)).toBeNull();
    expect(syncActionOf({ head: "main", ahead: 0, behind: 0, detached: false })).toEqual({ kind: "publish" });
  });
});

describe("gitTreeRows (백로그 1)", () => {
  const rows = splitGitFiles([
    f("src/a.ts", "modified", "unmodified"),
    f("src/lib/b.ts", "added", "unmodified"),
    f("README.md", "modified", "unmodified"),
  ]).staged;
  const shape = (collapsed: readonly string[] = []) =>
    gitTreeRows(rows, new Set(collapsed), "s").map((row) =>
      row.kind === "dir" ? `${row.depth} dir ${row.name} ${row.paths.join(",")}` : `${row.depth} file ${row.row.name}`,
    );

  it("폴더 먼저·이름 순, 폴더 행은 하위 경로 전체", () => {
    expect(shape()).toEqual([
      "0 dir src src/lib/b.ts,src/a.ts",
      "1 dir lib src/lib/b.ts",
      "2 file b.ts",
      "1 file a.ts",
      "0 file README.md",
    ]);
  });

  it("접은 폴더는 자식을 뺌 (섹션 접두 key)", () => {
    expect(shape(["s:src"])).toEqual(["0 dir src src/lib/b.ts,src/a.ts", "0 file README.md"]);
  });
});

describe("commitTimeLabel (목업 08 커밋 행 시각)", () => {
  const now = new Date(2026, 9, 17, 15, 30);
  const at = (date: Date): number => date.getTime() / 1000;
  it("방금 · N분 전 · 오늘은 시각 · 어제 · 올해는 월 일 · 그 전은 연도까지 (앱 공통 DS 13.3)", () => {
    expect(commitTimeLabel(at(new Date(2026, 9, 17, 15, 29, 40)), now)).toBe("방금");
    expect(commitTimeLabel(at(new Date(2026, 9, 17, 15, 18)), now)).toBe("12분 전");
    expect(commitTimeLabel(at(new Date(2026, 9, 17, 9, 5)), now)).toBe("09:05");
    expect(commitTimeLabel(at(new Date(2026, 8, 21, 11, 0)), now)).toBe("9월 21일");
    expect(commitTimeLabel(at(new Date(2026, 9, 16, 20, 0)), now)).toBe("어제");
    expect(commitTimeLabel(at(new Date(2025, 8, 21, 11, 0)), now)).toBe("2025년 9월 21일");
  });
});

describe("withCoAuthor (CM-07)", () => {
  it("켜면 빈 줄 뒤 트레일러, 끄면 그대로, 이미 있으면 두 번 붙이지 않음", () => {
    expect(withCoAuthor("[feat] 제목\n", true)).toBe(`[feat] 제목\n\n${CO_AUTHOR_TRAILER}`);
    expect(withCoAuthor("[feat] 제목", false)).toBe("[feat] 제목");
    const already = `[feat] 제목\n\n${CO_AUTHOR_TRAILER}`;
    expect(withCoAuthor(already, true)).toBe(already);
  });
});

describe("publishPlanOf (목업 08-10)", () => {
  it("Host가 고른 원격 이름 그대로 안내와 명령", () => {
    expect(publishPlanOf({ remote: "github", branch: "feat/login" })).toEqual({
      description: "feat/login 브랜치가 아직 원격에 없습니다. github/feat/login에 upstream을 설정하고 푸시합니다.",
      command: "git push --set-upstream github feat/login",
    });
  });
});

describe("suggestsGitignore (목업 08-13)", () => {
  const untracked = [f("node_modules/a.js", "unmodified", "untracked")];
  it("추적 안 하는 파일이 있고 .gitignore가 없을 때만, 있는지 모르면 묻지 않음", () => {
    expect(suggestsGitignore(untracked, false)).toBe(true);
    expect(suggestsGitignore(untracked, true)).toBe(false);
    expect(suggestsGitignore(untracked, null)).toBe(false);
    expect(suggestsGitignore([f("a.ts", "unmodified", "modified")], false)).toBe(false);
  });
  it("기본값은 의존성·빌드 결과·환경 파일을 줄마다", () => {
    expect(GITIGNORE_DEFAULT.split("\n")).toEqual(
      expect.arrayContaining(["node_modules/", "dist/", ".env", ".DS_Store"]),
    );
    expect(GITIGNORE_DEFAULT.endsWith("\n")).toBe(true);
  });
});

describe("limitRows", () => {
  it("상한까지만 그리고 나머지 수를 알려 줌 (변경 5,000개면 DOM 노드가 7만 개였음)", () => {
    const items = [...Array(1_200).keys()];
    expect(limitRows(items, 500)).toEqual({ shown: items.slice(0, 500), hidden: 700 });
    expect(limitRows(items.slice(0, 10), 500)).toEqual({ shown: items.slice(0, 10), hidden: 0 });
  });
});
