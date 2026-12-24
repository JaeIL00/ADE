import { describe, expect, it } from "vitest";
import type { TrustReport } from "#shared/domain/trust.mts";
import {
  formatRelativeTime,
  projectNameOf,
  shortenHome,
  trustDecision,
  droppedPathOf,
  nextRecentFocus,
  recentShortcutIndex,
} from "./start-model.mts";

const report = (needsConfirmation: boolean, hash = "h1"): TrustReport => ({
  hooks: [],
  mcpServers: [],
  permissions: [],
  unreadable: [],
  sources: [],
  hash,
  needsConfirmation,
});

describe("trustDecision (WS-03)", () => {
  it("확인할 항목이 없으면 바로 열고 신뢰를 기록한다", () => {
    expect(trustDecision(report(false), undefined)).toBe("autoTrust");
  });

  it("처음 여는 프로젝트에 hooks 등이 있으면 확인한다", () => {
    expect(trustDecision(report(true), undefined)).toBe("confirm");
  });

  it("신뢰했고 해시가 같으면 묻지 않는다", () => {
    expect(trustDecision(report(true, "h1"), { trusted: true, trustHash: "h1" })).toBe("open");
  });

  it("신뢰한 뒤 설정이 바뀌면(해시 다름) 다시 확인한다", () => {
    expect(trustDecision(report(true, "h2"), { trusted: true, trustHash: "h1" })).toBe("confirm");
  });

  it("확인 항목이 없어도 저장된 해시가 다르면 새 해시로 다시 기록한다", () => {
    expect(trustDecision(report(false, "h2"), { trusted: true, trustHash: "h1" })).toBe("autoTrust");
    expect(trustDecision(report(false, "h1"), { trusted: true, trustHash: "h1" })).toBe("open");
  });
});

describe("formatRelativeTime", () => {
  const now = new Date("2026-09-28T12:00:00").getTime();
  it.each([
    [now - 10_000, "방금"],
    [now - 42 * 60_000, "42분 전"],
    // 앱 공통 표기 (DS 13.3): 오늘은 시각, 어제, 그 전은 날짜
    [now - 3 * 3_600_000, "09:00"],
    [now - 26 * 3_600_000, "어제"],
    [now - 5 * 86_400_000, "9월 23일"],
    [new Date("2026-07-01T09:00:00").getTime(), "7월 1일"],
    [new Date("2025-12-31T09:00:00").getTime(), "2025년 12월 31일"],
  ])("%d → %s", (time, expected) => expect(formatRelativeTime(time, now)).toBe(expected));
});

describe("projectNameOf", () => {
  it("경로의 마지막 폴더 이름", () => {
    expect(projectNameOf("/Users/me/project/my-app")).toBe("my-app");
    expect(projectNameOf("/Users/me/project/my-app/")).toBe("my-app");
  });
});

describe("shortenHome", () => {
  it("홈 폴더만 ~로 줄임", () => {
    expect(shortenHome("/Users/jay/Desktop/app")).toBe("~/Desktop/app");
    expect(shortenHome("/Users/jay")).toBe("~");
    expect(shortenHome("/private/var/folders/x")).toBe("/private/var/folders/x");
  });
});

describe("droppedPathOf (목업 01-01)", () => {
  it("파일 경로가 있으면 첫 번째, 없으면 uri-list의 file:// 주소 (주석·다른 주소는 건너뜀)", () => {
    expect(droppedPathOf(["", "/Users/a/app"], "")).toBe("/Users/a/app");
    expect(droppedPathOf([""], "# 주석\nhttps://x.dev\nfile:///Users/a/my%20app")).toBe("/Users/a/my app");
    expect(droppedPathOf([], "")).toBeNull();
  });
});

describe("최근 목록 키보드 (목업 01-02)", () => {
  const key = (
    value: string,
    mods: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }>,
  ) => ({
    key: value,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  });

  it("⌘1~9·⌃1~9만 순번, 다른 조합은 아님", () => {
    expect(recentShortcutIndex(key("1", { metaKey: true }))).toBe(0);
    expect(recentShortcutIndex(key("9", { ctrlKey: true }))).toBe(8);
    expect(recentShortcutIndex(key("0", { metaKey: true }))).toBeNull();
    expect(recentShortcutIndex(key("2", {}))).toBeNull();
    expect(recentShortcutIndex(key("2", { metaKey: true, shiftKey: true }))).toBeNull();
    expect(recentShortcutIndex(key("2", { metaKey: true, altKey: true }))).toBeNull();
  });

  it("↑↓는 열 수 있는 행만 오가고 끝에서 멈춤, Home·End는 처음·마지막", () => {
    const enabled = [true, false, true, false];
    expect(nextRecentFocus("ArrowDown", 0, enabled)).toBe(2);
    expect(nextRecentFocus("ArrowDown", 2, enabled)).toBeNull();
    expect(nextRecentFocus("ArrowUp", 2, enabled)).toBe(0);
    expect(nextRecentFocus("ArrowUp", 0, enabled)).toBeNull();
    expect(nextRecentFocus("End", 0, enabled)).toBe(2);
    expect(nextRecentFocus("Home", 2, enabled)).toBe(0);
    // 목록 밖에서 ↓는 첫 행
    expect(nextRecentFocus("ArrowDown", -1, enabled)).toBe(0);
    expect(nextRecentFocus("Enter", 0, enabled)).toBeNull();
  });
});
