import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { applyWorkspaceEvent, dirsToInvalidate, parentDirOf, queryKeys } from "./workspace-events.mts";

const p = (path: string): ProjectPath => path as ProjectPath;

describe("dirsToInvalidate", () => {
  it("변경 경로의 부모 폴더를 중복 없이", () => {
    expect(
      dirsToInvalidate([
        { type: "create", path: p("src/a.ts") },
        { type: "update", path: p("src/b.ts") },
        { type: "delete", path: p("README.md") },
      ]),
    ).toEqual(["src", ""]);
    expect(parentDirOf(p("a/b/c.ts"))).toBe("a/b");
  });
});

describe("applyWorkspaceEvent", () => {
  it("fs.changed는 부모 폴더 목록·Git 상태와, 바뀐 파일의 hunk만 무효화한다 (열린 다른 파일 diff는 다시 실행 안 함)", () => {
    const client = new QueryClient();
    const spy = vi.spyOn(client, "invalidateQueries");
    applyWorkspaceEvent(client, {
      type: "fs.changed",
      changes: [
        { type: "create", path: p("src/new.ts") },
        { type: "update", path: p("src/a.ts") },
      ],
    });
    expect(spy.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      queryKeys.fsList(p("src")),
      queryKeys.gitStatus,
      queryKeys.taskState,
      queryKeys.gitHunks(p("src/new.ts")),
      queryKeys.gitBlame(p("src/new.ts")),
      queryKeys.gitHunks(p("src/a.ts")),
      queryKeys.gitBlame(p("src/a.ts")),
    ]);
  });

  it("hunk 무효화는 정확히 그 경로만 (같은 접두사의 다른 파일은 그대로)", async () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.gitHunks(p("a.ts")), []);
    client.setQueryData(queryKeys.gitHunks(p("a.tsx")), []);
    applyWorkspaceEvent(client, { type: "fs.changed", changes: [{ type: "update", path: p("a.ts") }] });
    expect(client.getQueryState(queryKeys.gitHunks(p("a.ts")))?.isInvalidated).toBe(true);
    expect(client.getQueryState(queryKeys.gitHunks(p("a.tsx")))?.isInvalidated).toBe(false);
  });

  const keysOf = (event: Parameters<typeof applyWorkspaceEvent>[1]): readonly unknown[] => {
    const client = new QueryClient();
    const spy = vi.spyOn(client, "invalidateQueries");
    applyWorkspaceEvent(client, event);
    return spy.mock.calls.map(([filters]) => filters?.queryKey);
  };

  // stage·unstage: hunk(작업 트리 ↔ 인덱스)만 달라짐. 작성자·PR은 그대로라 다시 조회하지 않음
  it("git.changed 인덱스만: Git 상태와 hunk", () => {
    expect(keysOf({ type: "git.changed", head: false, index: true })).toEqual([
      queryKeys.gitStatus,
      queryKeys.gitHunksAll,
    ]);
  });

  // 브랜치 전환·fetch·push: 작성자와 PR이 달라질 수 있음. hunk는 인덱스가 그대로면 같음
  it("git.changed HEAD·refs만: Git 상태와 작성자·PR·최근 커밋·기준 대비", () => {
    expect(keysOf({ type: "git.changed", head: true, index: false })).toEqual([
      queryKeys.gitStatus,
      queryKeys.gitBlameAll,
      queryKeys.prLookup,
      queryKeys.gitLog,
      queryKeys.shipInfo,
      queryKeys.taskState,
    ]);
  });

  it("git.changed 둘 다(커밋 등): 모두", () => {
    expect(keysOf({ type: "git.changed", head: true, index: true })).toEqual([
      queryKeys.gitStatus,
      queryKeys.gitHunksAll,
      queryKeys.gitBlameAll,
      queryKeys.prLookup,
      queryKeys.gitLog,
      queryKeys.shipInfo,
      queryKeys.taskState,
    ]);
  });

  it("watcher.mode는 아무것도 무효화하지 않는다", () => {
    expect(keysOf({ type: "watcher.mode", mode: "polling" })).toEqual([]);
  });

  it("fs.rescan(이벤트 유실)은 모든 폴더 목록과 Git 상태·hunk를 무효화한다", () => {
    const client = new QueryClient();
    const spy = vi.spyOn(client, "invalidateQueries");
    applyWorkspaceEvent(client, { type: "fs.rescan" });
    expect(spy.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      queryKeys.fsListAll,
      queryKeys.gitStatus,
      queryKeys.gitHunksAll,
      queryKeys.gitBlameAll,
      queryKeys.gitLog,
      queryKeys.shipInfo,
      queryKeys.taskState,
    ]);
  });

  it("watcher.mode는 감시 상태 캐시를 바로 바꾼다 (다시 조회하지 않음)", () => {
    const client = new QueryClient();
    applyWorkspaceEvent(client, { type: "watcher.mode", mode: "polling", reason: "EMFILE" });
    expect(client.getQueryData(queryKeys.watcherStatus)).toEqual({ mode: "polling", reason: "EMFILE" });
    applyWorkspaceEvent(client, { type: "watcher.mode", mode: "native" });
    expect(client.getQueryData(queryKeys.watcherStatus)).toEqual({ mode: "native" });
  });
});
