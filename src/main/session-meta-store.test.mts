import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { SessionId } from "#shared/domain/brand.mts";
import { type SessionSummary, withSessionMeta } from "#shared/domain/session.mts";
import { createSessionMetaStore } from "./store.mts";

const ctx = { dir: "", file: "" };

beforeEach(async () => {
  ctx.dir = await mkdtemp(join(tmpdir(), "ade-meta-"));
  ctx.file = join(ctx.dir, "sessions.json");
});

describe("createSessionMetaStore", () => {
  it("없으면 빈 목록, 갱신은 병합 후 파일에 저장", async () => {
    const store = await createSessionMetaStore({ file: ctx.file });
    expect(store.all()).toEqual({});
    await store.update("s1", { pinned: true });
    const result = await store.update("s1", { title: "새 제목" });
    expect(result).toEqual({ ok: true, value: { title: "새 제목", archived: false, pinned: true, gitMarks: [] } });
    expect(JSON.parse(await readFile(ctx.file, "utf8"))).toEqual({
      version: 1,
      sessions: { s1: { title: "새 제목", archived: false, pinned: true, gitMarks: [] } },
    });
  });

  it("손상 파일은 백업 후 빈 목록", async () => {
    await writeFile(ctx.file, "{ broken");
    const store = await createSessionMetaStore({ file: ctx.file, now: () => 7 });
    expect(store.all()).toEqual({});
    expect(await readdir(ctx.dir)).toContain("sessions.json.bak-7");
  });

  it("버전 없는 이전 형식은 옮겨 읽음", async () => {
    await writeFile(ctx.file, JSON.stringify({ s1: { archived: true } }));
    const store = await createSessionMetaStore({ file: ctx.file });
    expect(store.all()).toEqual({ s1: { title: null, archived: true, pinned: false, gitMarks: [] } });
  });

  it("알 수 없는 키·빈 제목은 거부하고 저장하지 않음", async () => {
    const store = await createSessionMetaStore({ file: ctx.file });
    expect((await store.update("s1", { color: "red" } as never)).ok).toBe(false);
    expect((await store.update("s1", { title: "" })).ok).toBe(false);
    expect(await readdir(ctx.dir)).toEqual([]);
  });

  it("동시 갱신도 순서대로 모두 반영", async () => {
    const store = await createSessionMetaStore({ file: ctx.file });
    await Promise.all([store.update("a", { pinned: true }), store.update("b", { archived: true })]);
    expect(Object.keys(store.all()).sort()).toEqual(["a", "b"]);
  });
});

describe("withSessionMeta", () => {
  const summary = (id: string, lastModified: number): SessionSummary => ({
    sessionId: id as SessionId,
    title: `sdk-${id}`,
    firstPrompt: null,
    branch: null,
    lastModified,
    createdAt: null,
  });
  it("앱 제목 우선, 고정한 대화 먼저", () => {
    const items = withSessionMeta([summary("a", 3), summary("b", 2), summary("c", 1)], {
      c: { title: "고정", archived: false, pinned: true, gitMarks: [] },
      b: { title: null, archived: true, pinned: false, gitMarks: [] },
    });
    expect(items.map((item) => [item.sessionId, item.title, item.archived])).toEqual([
      ["c", "고정", false],
      ["a", "sdk-a", false],
      ["b", "sdk-b", true],
    ]);
  });
});

describe("addGitMark", () => {
  it("연달아 더해도 모두 남고 같은 커밋은 한 번만", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ade-meta-"));
    const store = await createSessionMetaStore({ file: join(dir, "sessions.json") });
    const mark = {
      kind: "commit" as const,
      ref: "a1c9e02",
      title: "t",
      detail: null,
      by: "me" as const,
      at: 1,
      afterTurn: 0,
    };
    await Promise.all([
      store.addGitMark("s1", mark),
      store.addGitMark("s1", { ...mark, ref: "b2d0f13", at: 2 }),
      store.addGitMark("s1", mark),
    ]);
    expect(store.all()["s1"]?.gitMarks.map((item) => item.ref)).toEqual(["a1c9e02", "b2d0f13"]);
  });
});
