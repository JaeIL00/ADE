import { describe, expect, it } from "vitest";
import {
  type WorkspaceRecord,
  WorkspacesFileSchema,
  branchSwitchedOf,
  defaultWorkspacesFile,
  initialsOf,
  matchesGlob,
  migrateWorkspacesFile,
  nextColorOf,
  nextOrderOf,
  normalizeNote,
  railOrderOf,
  reorderRecords,
  syncBranch,
  workspaceDirOf,
} from "./workspace.mts";

const record = (patch: Partial<WorkspaceRecord> = {}): WorkspaceRecord => ({
  id: "a",
  name: "token-refresh",
  path: "/w/token-refresh",
  branch: "claude/token-refresh",
  originBranch: null,
  base: "main",
  color: 1,
  createdAt: 1,
  archived: false,
  archivedAt: null,
  deleted: false,
  external: false,
  order: 1,
  lastEnteredAt: null,
  firstPrompt: null,
  note: null,
  summary: null,
  ...patch,
});

describe("syncBranch", () => {
  it("다른 브랜치면 브랜치·이름(끝 부분)을 바꾸고 처음 브랜치를 남김", () => {
    const synced = syncBranch(record(), "feat/login-fix");
    expect(synced).toMatchObject({ branch: "feat/login-fix", name: "login-fix", originBranch: "claude/token-refresh" });
    expect(branchSwitchedOf(synced)).toBe(true);
    // 처음 브랜치로 돌아오면 바꾸지 않은 것과 같음
    expect(branchSwitchedOf(syncBranch(synced, "claude/token-refresh"))).toBe(false);
  });

  it("detached거나 같은 브랜치면 같은 기록", () => {
    const original = record();
    expect(syncBranch(original, null)).toBe(original);
    expect(syncBranch(original, "claude/token-refresh")).toBe(original);
    expect(branchSwitchedOf(original)).toBe(false);
  });
});

describe("initialsOf", () => {
  it("앞 두 단어 첫 글자, 한 단어면 앞 두 글자", () => {
    expect(initialsOf("token-refresh")).toBe("TR");
    expect(initialsOf("readme-en")).toBe("RE");
    expect(initialsOf("button")).toBe("BU");
    expect(initialsOf("ws_0120-1405")).toBe("W0");
  });
});

describe("nextColorOf", () => {
  it("살아 있는 작업 공간이 안 쓰는 첫 색", () => {
    expect(nextColorOf([record({ color: 1 }), record({ id: "b", color: 2 })])).toBe(3);
    expect(nextColorOf([record({ color: 1, archived: true })])).toBe(1);
  });

  it("여섯 색을 다 쓰면 생성 순서로 돌려 씀", () => {
    const all = Array.from({ length: 7 }, (_, index) => record({ id: `w${index}`, color: (index % 6) + 1 }));
    expect(nextColorOf(all)).toBe(2);
  });
});

describe("레일 순서", () => {
  it("보관 제외, order 순", () => {
    const records = [
      record({ id: "b", order: 2 }),
      record({ id: "c", order: 1, archived: true }),
      record({ order: 1 }),
    ];
    expect(railOrderOf(records).map((item) => item.id)).toEqual(["a", "b"]);
    expect(nextOrderOf(records)).toBe(3);
  });

  it("끌어 놓은 순서대로", () => {
    const records = [record({ id: "a", order: 1 }), record({ id: "b", order: 2 })];
    expect(railOrderOf(reorderRecords(records, ["b", "a"])).map((item) => item.id)).toEqual(["b", "a"]);
  });
});

describe("저장 형식", () => {
  it("기본값은 검증을 통과", () => {
    expect(WorkspacesFileSchema.safeParse(migrateWorkspacesFile(defaultWorkspacesFile())).success).toBe(true);
  });
});

it("폴더 위치는 저장소 밖", () => {
  expect(workspaceDirOf("/Users/me", "/Users/me/dev/my-app", "3f9a1b2c", "fix-login")).toBe(
    "/Users/me/.claude-ade/worktrees/my-app-3f9a1b/fix-login",
  );
});

it("glob: * · ?", () => {
  expect(matchesGlob(".env*", ".env.local")).toBe(true);
  expect(matchesGlob(".env*", "env")).toBe(false);
  expect(matchesGlob("settings.local.json", "settings.local.json")).toBe(true);
  expect(matchesGlob("a?.ts", "ab.ts")).toBe(true);
});

describe("normalizeNote", () => {
  it("앞뒤 공백을 지우고, 비면 null", () => {
    expect(normalizeNote("  보류: API 대기 \n")).toBe("보류: API 대기");
    expect(normalizeNote(" \n ")).toBeNull();
    expect(normalizeNote("가".repeat(1200))).toHaveLength(1000);
  });
});
