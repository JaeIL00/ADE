import { describe, expect, it } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { GitFileStatus } from "#shared/domain/git.mts";
import {
  STATUS_CONFLICT,
  STATUS_DETACHED,
  STATUS_INITIAL,
  STATUS_MIXED,
  STATUS_UPSTREAM,
} from "./__fixtures__/status-v2.mts";
import { limitStatusFiles, parseStatusV2 } from "./status-parser.mts";

describe("parseStatusV2", () => {
  it("일반 수정·스테이지+워크트리 동시 수정·rename·untracked", () => {
    const status = parseStatusV2(STATUS_MIXED);
    expect(status.branch).toEqual({ head: "main", ahead: 0, behind: 0, detached: false });
    expect(status.files).toEqual([
      { path: "both.ts", index: "modified", worktree: "modified", conflict: false },
      { path: "mod.ts", index: "unmodified", worktree: "modified", conflict: false },
      { path: "new.ts", origPath: "old.ts", index: "renamed", worktree: "unmodified", conflict: false },
      { path: 'a"b.ts', index: "unmodified", worktree: "untracked", conflict: false },
      { path: "new\nline.ts", index: "unmodified", worktree: "untracked", conflict: false },
      { path: "untracked.ts", index: "unmodified", worktree: "untracked", conflict: false },
      { path: "한글 파일.ts", index: "unmodified", worktree: "untracked", conflict: false },
    ]);
  });

  it("detached HEAD", () => {
    expect(parseStatusV2(STATUS_DETACHED).branch).toMatchObject({ detached: true, head: "7b9a8d6" });
  });

  it("충돌(u 레코드)", () => {
    expect(parseStatusV2(STATUS_CONFLICT).files).toEqual([
      { path: "conflict.ts", index: "modified", worktree: "modified", conflict: true },
    ]);
  });

  it("커밋 없는 새 저장소와 upstream 없음", () => {
    expect(parseStatusV2(STATUS_INITIAL)).toEqual({
      branch: { head: "main", ahead: 0, behind: 0, detached: false },
      files: [],
    });
  });

  it("upstream·ahead/behind·추가·삭제·ignored", () => {
    const status = parseStatusV2(STATUS_UPSTREAM);
    expect(status.branch).toEqual({ head: "main", upstream: "origin/main", ahead: 2, behind: 1, detached: false });
    expect(status.files).toEqual([
      { path: "added.ts", index: "added", worktree: "unmodified", conflict: false },
      { path: "gone.ts", index: "deleted", worktree: "unmodified", conflict: false },
      { path: "dist", index: "unmodified", worktree: "ignored", conflict: false },
    ]);
  });
});

// .gitignore 없는 폴더는 untracked가 수만 개: 레코드 수에 선형이어야 함 (레코드마다 목록을 복사하면 5만 건에 3초대, 감사 5번)
describe("parseStatusV2 큰 출력", () => {
  it("untracked 5만 건과 rename이 섞여도 빠르게", () => {
    const count = 50_000;
    const untracked = Array.from({ length: count }, (_, index) => `? node_modules/pkg/file${index}.js`);
    const rename = ["2 R. N... 100644 100644 100644 abc def R100 new name.ts", "old name.ts"];
    const stdout = ["# branch.oid abc", "# branch.head main", ...rename, ...untracked, ""].join("\0");
    const started = performance.now();
    const status = parseStatusV2(stdout);
    expect(performance.now() - started).toBeLessThan(500);
    expect(status.files).toHaveLength(count + 1);
    expect(status.files[0]).toMatchObject({ path: "new name.ts", origPath: "old name.ts", index: "renamed" });
    expect(status.files.at(-1)).toMatchObject({ path: `node_modules/pkg/file${count - 1}.js`, worktree: "untracked" });
  });
});

// 수만 건을 매번 Renderer로 보내고 그리지 않게 상한을 둠 (감사 5번)
describe("limitStatusFiles", () => {
  const branch = { head: "main", ahead: 0, behind: 0, detached: false };
  const file = (path: string, worktree: GitFileStatus["worktree"]): GitFileStatus => ({
    path: path as ProjectPath,
    index: "unmodified",
    worktree,
    conflict: false,
  });
  const untrackedFile = (index: number): GitFileStatus => file(`gen/${index}.js`, "untracked");
  const modified = file("src/a.ts", "modified");

  it("상한 이하면 그대로 (omitted 없음)", () => {
    const status = { branch, files: [untrackedFile(0), modified] };
    expect(limitStatusFiles(status, 2)).toBe(status);
  });

  it("상한을 넘으면 추적 중인 변경을 먼저 남기고, 뺀 수를 알림", () => {
    const status = { branch, files: [untrackedFile(0), untrackedFile(1), untrackedFile(2), modified] };
    expect(limitStatusFiles(status, 2)).toEqual({ branch, files: [untrackedFile(0), modified], omitted: 2 });
  });
});
