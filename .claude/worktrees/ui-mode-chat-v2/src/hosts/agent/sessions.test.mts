import { cpSync, mkdtempSync, readdirSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { toSessionSummary } from "#shared/domain/session.mts";
import { type SessionsSdk, type SessionsService, createSessionsService } from "./sessions.mts";

const FIXTURES = join(import.meta.dirname, "__fixtures__", "sessions");
const id = (n: number) => `11111111-0000-4000-8000-00000000000${n}`;
// 수정 시각: 1번이 가장 최근, 3번이 가장 오래됨
const MTIMES = { [id(1)]: 3_000, [id(2)]: 2_000, [id(3)]: 1_000 } as Record<string, number>;

// 실제 SDK로 fixture JSONL 디렉터리를 읽음 (CLAUDE_CONFIG_DIR을 임시 폴더로)
describe("createSessionsService (SDK + fixture JSONL)", () => {
  const root = mkdtempSync(join(tmpdir(), "ade-sessions-"));
  const state: { service: SessionsService | null } = { service: null };

  beforeAll(async () => {
    const dir = join(root, "projects", "-p-demo");
    cpSync(FIXTURES, dir, { recursive: true });
    readdirSync(dir).forEach((file) => {
      const seconds = MTIMES[file.replace(".jsonl", "")] ?? 0;
      utimesSync(join(dir, file), seconds, seconds);
    });
    process.env["CLAUDE_CONFIG_DIR"] = root;
    const sdk = await import("@anthropic-ai/claude-agent-sdk");
    state.service = createSessionsService(sdk as unknown as SessionsSdk);
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  // SDK가 첫 프롬프트 줄바꿈을 공백으로 바꿈
  it("최근 수정 순, 제목·첫 프롬프트·브랜치", async () => {
    const list = (await state.service?.list("/p/demo")) ?? [];
    expect(list.map((s) => s.sessionId)).toEqual([id(1), id(2), id(3)]);
    expect(list[0]).toMatchObject({
      title: "로그인 폼 만들어줘 이메일과 비밀번호",
      firstPrompt: "로그인 폼 만들어줘 이메일과 비밀번호",
      branch: "feat/login",
      lastModified: 3_000_000,
    });
    expect(list[1]?.title).toBe("문서 정리 작업");
  });

  it("단건 정보·메시지, 없는 세션은 null", async () => {
    expect((await state.service?.info("/p/demo", id(2)))?.branch).toBe("main");
    expect(await state.service?.info("/p/demo", "99999999-0000-4000-8000-000000000000")).toBeNull();
    const messages = (await state.service?.messages("/p/demo", id(1))) ?? [];
    expect(messages.map((m) => m.type)).toEqual(["user", "assistant"]);
  });

  it("다른 프로젝트는 비어 있음", async () => {
    expect(await state.service?.list("/p/other")).toEqual([]);
  });

  // 목록에 세션을 더하므로 맨 끝에
  it("복제해서 분기: 같은 기록의 새 세션(제목 지정), 원본은 그대로, 없는 세션은 오류 (SS-06)", async () => {
    const forked = await state.service?.fork("/p/demo", id(1), "로그인 폼 (분기)");
    const newId = forked?.ok ? forked.value.sessionId : "";
    expect(newId).not.toBe(id(1));
    expect((await state.service?.info("/p/demo", newId))?.title).toBe("로그인 폼 (분기)");
    expect(((await state.service?.messages("/p/demo", newId)) ?? []).map((m) => m.type)).toEqual(["user", "assistant"]);
    expect((await state.service?.messages("/p/demo", id(1)))?.length).toBe(2);
    expect(await state.service?.fork("/p/demo", "99999999-0000-4000-8000-000000000000", "x")).toMatchObject({
      ok: false,
      error: { code: "HANDLER_FAILED" },
    });
  });
});

describe("toSessionSummary", () => {
  const base = { sessionId: "s", summary: "", lastModified: 1 };
  it("긴 제목은 첫 줄만 80자로 자름, 비면 기본 제목", () => {
    expect(toSessionSummary({ ...base, summary: `${"가".repeat(100)}\n둘째 줄` }).title).toHaveLength(80);
    expect(toSessionSummary(base)).toMatchObject({ title: "제목 없는 대화", firstPrompt: null, branch: null });
  });
});

describe("createSessionsService 기록 파싱 캐시", () => {
  // 가짜 SDK: getSessionMessages 호출 수를 셈
  const fakeSdk = () => {
    const getSessionMessages = vi.fn(async (sessionId: string) => [
      { type: "user" as const, uuid: `${sessionId}-u`, session_id: sessionId, message: {}, parent_tool_use_id: null },
    ]);
    return { sdk: { getSessionMessages } as unknown as SessionsSdk, getSessionMessages };
  };

  it("파일이 그대로면 다시 읽지 않음 (이전 대화 더 불러오기·프롬프트 이동마다 전체 파싱하던 것)", async () => {
    const { sdk, getSessionMessages } = fakeSdk();
    const stamps: Record<string, string | null> = { s1: "100:10" };
    const service = createSessionsService(sdk, { stamp: async (_cwd, sessionId) => stamps[sessionId] ?? null });
    const first = await service.messages("/p", "s1");
    expect(await service.messages("/p", "s1")).toBe(first);
    expect(getSessionMessages).toHaveBeenCalledTimes(1);
    // 기록이 늘면(크기·시각이 바뀜) 다시 읽음
    stamps["s1"] = "200:20";
    expect(await service.messages("/p", "s1")).not.toBe(first);
    expect(getSessionMessages).toHaveBeenCalledTimes(2);
  });

  it("파일 정보를 모르면 캐시하지 않음", async () => {
    const { sdk, getSessionMessages } = fakeSdk();
    const service = createSessionsService(sdk, { stamp: async () => null });
    await service.messages("/p", "s1");
    await service.messages("/p", "s1");
    expect(getSessionMessages).toHaveBeenCalledTimes(2);
  });
});
