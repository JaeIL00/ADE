import { describe, expect, it } from "vitest";
import type { SessionId } from "#shared/domain/brand.mts";
import type { SessionListItem } from "#shared/domain/session.mts";
import {
  branchBadgeOf,
  flattenGroups,
  groupSessions,
  relativeTime,
  sessionMeta,
  branchMismatchNotice,
  sessionsEmptyOf,
  draftSessionRowOf,
  excerptAround,
  sessionRowKeyAction,
} from "./session-list-model.mts";

// 2026-09-29 15:00 (로컬)
const NOW = new Date(2026, 8, 29, 15, 0).getTime();
const HOUR = 3_600_000;

const item = (id: string, hoursAgo: number, extra: Partial<SessionListItem> = {}): SessionListItem => ({
  sessionId: id as SessionId,
  title: `제목 ${id}`,
  firstPrompt: null,
  branch: null,
  lastModified: NOW - hoursAgo * HOUR,
  createdAt: null,
  archived: false,
  pinned: false,
  ...extra,
});

describe("groupSessions", () => {
  const items = [
    item("pin", 500, { pinned: true }),
    item("today", 2),
    item("yesterday", 20),
    item("week", 72),
    item("old", 24 * 30),
    item("archived", 1, { archived: true }),
  ];

  it("고정 → 오늘 → 어제 → 지난 7일 → 이전, 보관은 숨김", () => {
    const groups = groupSessions(items, { query: "", showArchived: false, now: NOW });
    expect(groups.map((group) => [group.label, group.items.map((i) => i.sessionId)])).toEqual([
      ["고정", ["pin"]],
      ["오늘", ["today"]],
      ["어제", ["yesterday"]],
      ["지난 7일", ["week"]],
      ["이전", ["old"]],
    ]);
  });

  it("보관함 보기·검색 (제목·첫 프롬프트, 대소문자 무시)", () => {
    expect(groupSessions(items, { query: "", showArchived: true, now: NOW })[0]?.items[0]?.sessionId).toBe("archived");
    const found = groupSessions([item("a", 1, { firstPrompt: "Fix LOGIN bug" }), item("b", 1)], {
      query: "login",
      showArchived: false,
      now: NOW,
    });
    expect(found.flatMap((group) => group.items.map((i) => i.sessionId))).toEqual(["a"]);
  });

  // 목업 10-03a: 검색 중에는 날짜 묶음 대신 "결과 N개" 한 묶음, 고정 대화도 섞어 최근 수정 순
  it("검색 중에는 결과 한 묶음 (고정도 최근 순으로 섞음)", () => {
    const groups = groupSessions(items, { query: "제목", showArchived: false, now: NOW });
    expect(groups.map((group) => [group.label, group.items.map((i) => i.sessionId)])).toEqual([
      ["결과 5개", ["today", "yesterday", "week", "pin", "old"]],
    ]);
    expect(groupSessions(items, { query: "없는말", showArchived: false, now: NOW })).toEqual([]);
  });
});

describe("relativeTime", () => {
  it("앱 공통 표기 (DS 13.3): 방금 · 분 · 오늘 시각 · 날짜 (끝없는 'N일 전' 없음)", () => {
    expect([0, 5 * 60_000, 3 * HOUR, 50 * HOUR].map((ago) => relativeTime(NOW - ago, NOW))).toEqual([
      "방금",
      "5분 전",
      "12:00",
      "9월 27일",
    ]);
  });
});

describe("flattenGroups (가상 스크롤 행)", () => {
  it("그룹 제목 다음에 그 그룹의 대화를 이어 붙임", () => {
    const a = { sessionId: "a" } as SessionListItem;
    const b = { sessionId: "b" } as SessionListItem;
    const c = { sessionId: "c" } as SessionListItem;
    expect(
      flattenGroups([
        { label: "고정", items: [a] },
        { label: "오늘", items: [b, c] },
      ]),
    ).toEqual([
      { kind: "header", key: "group:고정", label: "고정" },
      { kind: "item", key: "a", item: a },
      { kind: "header", key: "group:오늘", label: "오늘" },
      { kind: "item", key: "b", item: b },
      { kind: "item", key: "c", item: c },
    ]);
  });
});

describe("sessionMeta", () => {
  it("제목이 첫 프롬프트에서 왔으면 프롬프트를 반복하지 않음", () => {
    expect(sessionMeta(item("a", 3, { title: "README 정리", firstPrompt: "README 정리" }), NOW)).toBe("12:00");
    expect(sessionMeta(item("b", 3, { title: "첫 줄", firstPrompt: "첫 줄\n둘째 줄" }), NOW)).toBe("12:00");
  });

  it("이름을 바꿨거나 요약 제목이면 첫 프롬프트를 함께", () => {
    expect(sessionMeta(item("c", 3, { title: "결제 리팩터링", firstPrompt: "결제 모듈 고쳐줘" }), NOW)).toBe(
      "결제 모듈 고쳐줘 · 12:00",
    );
  });

  it("첫 프롬프트가 없으면 시각만", () => {
    expect(sessionMeta(item("d", 0), NOW)).toBe("방금");
  });
});

describe("branchBadgeOf", () => {
  it("지금 브랜치와 같으면 숨기고 다르면 보임, 지금 브랜치를 모르면 보임", () => {
    expect(branchBadgeOf("main", "main")).toBeNull();
    expect(branchBadgeOf("feat/login", "main")).toBe("feat/login");
    expect(branchBadgeOf("main", null)).toBe("main");
    expect(branchBadgeOf(null, "main")).toBeNull();
  });
});

describe("branchMismatchNotice (목업 10-02)", () => {
  it("시작 브랜치가 지금과 다를 때만, 모르면 없음", () => {
    expect(branchMismatchNotice("main", "feat/login")).toBe(
      "이 대화는 main 브랜치에서 시작했습니다 · 지금은 feat/login입니다. 그때와 파일 내용이 다를 수 있습니다.",
    );
    expect(branchMismatchNotice("main", "main")).toBeNull();
    expect(branchMismatchNotice(null, "main")).toBeNull();
    expect(branchMismatchNotice("main", null)).toBeNull();
  });
});

describe("sessionsEmptyOf (목업 10-03b·10-06)", () => {
  const live = item("a", 1, { title: "로그인 작업" });
  const archived = item("b", 2, { title: "결제 버그", archived: true });

  it("대화가 없으면 처음 안내", () => {
    expect(sessionsEmptyOf([], "", false)).toMatchObject({ title: "아직 대화가 없습니다", elsewhere: null });
  });

  it("모두 보관했으면 아직 없다고 하지 않고 보관함을 가리킴", () => {
    expect(sessionsEmptyOf([archived], "", false)).toMatchObject({
      icon: "archive",
      title: "모든 대화를 보관했습니다",
      elsewhere: null,
    });
  });

  it("검색이 없으면 보관함에 맞는 대화가 있을 때만 넘기기 버튼", () => {
    expect(sessionsEmptyOf([live, archived], "결제", false)).toMatchObject({
      title: "‘결제’에 맞는 대화가 없습니다",
      description: "제목과 첫 프롬프트만 찾습니다. 보관함에 맞는 대화가 있습니다.",
      elsewhere: "보관함에서 검색",
    });
    expect(sessionsEmptyOf([live, archived], "배포", false)).toMatchObject({
      description: "제목과 첫 프롬프트만 찾습니다. 다른 낱말로 찾아 보세요.",
      elsewhere: null,
    });
  });

  it("보관함에서 검색이 없으면 대화 목록 쪽으로", () => {
    expect(sessionsEmptyOf([live, archived], "로그인", true)).toMatchObject({ elsewhere: "대화 목록에서 검색" });
    expect(sessionsEmptyOf([live], "", true)).toMatchObject({ title: "보관함이 비었습니다", elsewhere: null });
  });
});

describe("draftSessionRowOf (목업 10-09)", () => {
  const listed = { sessionId: "s1" as SessionId, archived: false } as SessionListItem;
  const base = { items: [listed], liveId: null, firstPrompt: null, query: "", showArchived: false, loading: false };

  it("보내기 전 새 대화는 '새 대화' 행, 대화가 하나도 없으면 빈 상태에 맡김", () => {
    expect(draftSessionRowOf(base)).toEqual({ kind: "new" });
    expect(draftSessionRowOf({ ...base, items: [] })).toBeNull();
    expect(draftSessionRowOf({ ...base, items: [{ ...listed, archived: true }] })).toBeNull();
  });

  it("보냈지만 목록에 아직 없으면 첫 메시지 첫 줄을 제목으로, 목록에 오면 사라짐", () => {
    expect(draftSessionRowOf({ ...base, items: [], liveId: "s2", firstPrompt: "로그인 폼 만들어줘\n자세히" })).toEqual({
      kind: "unsaved",
      title: "로그인 폼 만들어줘",
    });
    expect(draftSessionRowOf({ ...base, liveId: "s1", firstPrompt: "x" })).toBeNull();
  });

  it("검색·보관함·다른 대화 불러오는 중에는 없음", () => {
    expect(draftSessionRowOf({ ...base, query: "로그인" })).toBeNull();
    expect(draftSessionRowOf({ ...base, showArchived: true })).toBeNull();
    expect(draftSessionRowOf({ ...base, loading: true })).toBeNull();
  });
});

describe("대화 검색 (목업 10-03a)", () => {
  it("뒤쪽 일치는 앞을 …로 줄여 보이게, 앞쪽 일치·일치 없음은 그대로", () => {
    const long = "프로젝트 전체 구조를 먼저 훑어본 다음에 로그인 폼을 고쳐줘";
    expect(excerptAround(long, "로그인")).toBe(`…${long.slice(long.indexOf("로그인") - 8)}`);
    expect(excerptAround(long, "프로젝트")).toBe(long);
    expect(excerptAround(long, "없음")).toBe(long);
    expect(excerptAround(long, "")).toBe(long);
  });
});

describe("sessionRowKeyAction (목업 10-05·10-06)", () => {
  const key = (
    value: string,
    mods: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {},
  ) => ({
    key: value,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  });

  it("F2는 늘 이름 변경, ⏎는 지금 대화 행에서만 (다른 행은 열기)", () => {
    expect(sessionRowKeyAction(key("F2"), false)).toBe("rename");
    expect(sessionRowKeyAction(key("Enter"), true)).toBe("rename");
    expect(sessionRowKeyAction(key("Enter"), false)).toBeNull();
    expect(sessionRowKeyAction(key("Enter", { metaKey: true }), true)).toBeNull();
  });

  it("⌘⌫·⌃⌫는 보관, ⌫ 홀로·⇧ 조합은 아님", () => {
    expect(sessionRowKeyAction(key("Backspace", { metaKey: true }), false)).toBe("archive");
    expect(sessionRowKeyAction(key("Backspace", { ctrlKey: true }), false)).toBe("archive");
    expect(sessionRowKeyAction(key("Backspace"), false)).toBeNull();
    expect(sessionRowKeyAction(key("Backspace", { metaKey: true, shiftKey: true }), false)).toBeNull();
  });
});
