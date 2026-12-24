import { describe, expect, it } from "vitest";
import {
  MAX_RECENT_COMMANDS,
  PALETTE_COMMANDS,
  filterByLabel,
  paletteScopeOf,
  lineTargetOf,
  recentFilesFor,
  touchedFilesFor,
  recentFirst,
  sectionLimit,
  touchRecentCommand,
} from "./palette.mts";

describe("paletteScopeOf", () => {
  it.each([
    ["login", { scope: "all", query: "login" }],
    ["@src/a", { scope: "file", query: "src/a" }],
    ["> 커밋", { scope: "command", query: "커밋" }],
    ["#로그인", { scope: "conversation", query: "로그인" }],
    ["", { scope: "all", query: "" }],
  ])("%j", (input, expected) => expect(paletteScopeOf(input)).toEqual(expected));
});

describe("팔레트 명령·검색", () => {
  it("메뉴의 전역 명령 + 팔레트 전용 명령, 팔레트 자신은 제외", () => {
    expect(PALETTE_COMMANDS).toContain("app.settings");
    expect(PALETTE_COMMANDS).not.toContain("palette.open");
    // 팔레트 전용 명령도 목록에 (예전엔 팔레트 전용으로 등록하고도 빠졌음 — 목업 02-14 TS 서버 재시작)
    expect(PALETTE_COMMANDS).toEqual(
      expect.arrayContaining([
        "ts.restart",
        "chat.permissionRules",
        "usage.dashboard",
        "chat.addMemory",
        "git.push",
        "git.generateMessage",
      ]),
    );
    // 메뉴에 없는 편집기 명령도 팔레트로 찾음
    expect(PALETTE_COMMANDS).toEqual(
      expect.arrayContaining(["editor.gotoLine", "editor.nextProblem", "editor.toggleTabFocus"]),
    );
    expect(PALETTE_COMMANDS).not.toContain("file.save");
  });

  it("라벨 포함 검색, 앞부분 일치 먼저", () => {
    expect(filterByLabel(["하단 패널 토글", "터미널 토글", "토글 테스트"], (x) => x, "토글")).toEqual([
      "토글 테스트",
      "하단 패널 토글",
      "터미널 토글",
    ]);
  });

  it("섹션 개수: 전체 5, 좁힌 범위 50, 다른 범위 0", () => {
    expect([sectionLimit("all", "file"), sectionLimit("file", "file"), sectionLimit("file", "command")]).toEqual([
      5, 50, 0,
    ]);
  });
});

describe("팔레트 최근 명령", () => {
  it("실행한 명령을 맨 앞으로, 중복 없이 최대 개수까지", () => {
    expect(touchRecentCommand(["app.settings", "chat.new"], "chat.new")).toEqual(["chat.new", "app.settings"]);
    const full = ["a", "b", "c", "d", "e"];
    expect(touchRecentCommand(full, "app.settings")).toHaveLength(MAX_RECENT_COMMANDS);
    expect(touchRecentCommand(full, "app.settings")[0]).toBe("app.settings");
  });

  it("최근 명령 먼저(최근 순), 나머지는 원래 순서, 없어진 id는 버림", () => {
    const { recent, rest } = recentFirst(["window.new", "chat.new", "app.settings"], ["app.settings", "gone.command"]);
    expect(recent).toEqual(["app.settings"]);
    expect(rest).toEqual(["window.new", "chat.new"]);
  });
});

describe("recentFilesFor (⌘P 최근 연 파일)", () => {
  const recent = ["src/a.ts", "src/login.tsx", "README.md", "src/logger.mts"];

  it("빈 검색: 지금 보고 있는 파일을 뺀 최근 파일", () => {
    expect(recentFilesFor(recent, "src/a.ts", "", 50)).toEqual(["src/login.tsx", "README.md", "src/logger.mts"]);
  });

  it("검색어가 있으면 맞는 최근 파일 최대 3개", () => {
    expect(recentFilesFor(recent, null, "log", 50)).toEqual(["src/login.tsx", "src/logger.mts"]);
    expect(recentFilesFor(["x1", "x2", "x3", "x4"], null, "x", 50)).toHaveLength(3);
  });
});

describe("touchedFilesFor (⌘P Claude가 수정한 파일)", () => {
  it("최근 턴 먼저, 중복 없이, 이미 보이는 파일은 빼고, 최대 개수까지", () => {
    const turns = [
      ["src/a.ts", "src/b.ts"],
      ["src/c.ts", "src/a.ts"],
    ];
    expect(touchedFilesFor(turns, [], 5)).toEqual(["src/c.ts", "src/a.ts", "src/b.ts"]);
    expect(touchedFilesFor(turns, ["src/a.ts"], 5)).toEqual(["src/c.ts", "src/b.ts"]);
    expect(touchedFilesFor(turns, [], 1)).toEqual(["src/c.ts"]);
  });
});

describe("lineTargetOf (⌘P :12 줄 이동)", () => {
  it("끝의 :숫자를 줄 번호로, 앞은 파일 검색어", () => {
    expect(lineTargetOf("greet:12")).toEqual({ query: "greet", line: 12 });
    expect(lineTargetOf(":7")).toEqual({ query: "", line: 7 });
    expect(lineTargetOf("src/a.ts:3")).toEqual({ query: "src/a.ts", line: 3 });
  });

  it("숫자가 아니거나 0이면 줄 이동이 아님", () => {
    expect(lineTargetOf("greet")).toEqual({ query: "greet", line: null });
    expect(lineTargetOf("a:b")).toEqual({ query: "a:b", line: null });
    expect(lineTargetOf("a:0")).toEqual({ query: "a:0", line: null });
  });
});
