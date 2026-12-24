import { describe, expect, it } from "vitest";
import {
  canRestart,
  clockText,
  crashedNoteOf,
  isTsLike,
  lastDiagnosedAt,
  problemGroupLabel,
  problemsEmptyOf,
  problemsHeaderOf,
  restartNotice,
  showsInStatusBar,
  tsStatusView,
  fixPromptOf,
  restartProgressOf,
  tsMenuSummaryOf,
  tsLogViewOf,
} from "./ts-model.mts";

const server = { kind: "lsp", version: "7.0.2", pid: 42 } as const;

describe("isTsLike", () => {
  it.each([
    ["a.ts", true],
    ["a.tsx", true],
    ["a.mts", true],
    ["b.cjs", true],
    ["x.d.ts", false],
    ["a.json", false],
    ["README.md", false],
  ])("%s → %s", (path, expected) => {
    expect(isTsLike(path)).toBe(expected);
  });
});

describe("tsStatusView", () => {
  it("준비: 버전·개수, 오류 있으면 danger", () => {
    expect(tsStatusView({ state: "ready", server }, { errors: 2, warnings: 1 })).toMatchObject({
      text: "TS 7.0.2 · 오류 2 · 경고 1",
      tone: "danger",
      title: "LSP · PID 42",
    });
    expect(tsStatusView({ state: "ready", server }, { errors: 0, warnings: 0 })?.tone).toBe("normal");
  });

  it("준비: 0인 개수는 숨기고 제목에 '오류·경고 없음'", () => {
    expect(tsStatusView({ state: "ready", server }, { errors: 0, warnings: 0 })).toMatchObject({
      text: "TS 7.0.2",
      title: "LSP · PID 42 · 오류·경고 없음",
    });
    expect(tsStatusView({ state: "ready", server }, { errors: 0, warnings: 3 })?.text).toBe("TS 7.0.2 · 경고 3");
  });

  it("분석 중·재시작 중은 busy, 멈춤은 danger, 꺼짐은 null", () => {
    expect(tsStatusView({ state: "starting" }, { errors: 0, warnings: 0 })?.busy).toBe(true);
    expect(tsStatusView({ state: "restarting", server }, { errors: 0, warnings: 0 })?.busy).toBe(true);
    expect(tsStatusView({ state: "crashed", server, message: "종료" }, { errors: 0, warnings: 0 })?.tone).toBe(
      "danger",
    );
    expect(tsStatusView({ state: "off" }, { errors: 0, warnings: 0 })).toBeNull();
  });

  it("사용 불가 사유별 안내", () => {
    expect(tsStatusView({ state: "unavailable", reason: "nodeMissing" }, { errors: 0, warnings: 0 })).toMatchObject({
      text: "TS 사용 불가",
      tone: "warning",
      title: expect.stringContaining("node"),
    });
    expect(tsStatusView({ state: "unavailable", reason: "noTsconfig" }, { errors: 0, warnings: 0 })?.text).toBe(
      "TS 꺼짐",
    );
  });

  it("설정 변경으로 저절로 다시 시작하면 툴팁에 이유 (TS-05)", () => {
    expect(
      tsStatusView({ state: "restarting", server, reason: "config" }, { errors: 0, warnings: 0 })?.title,
    ).toContain("tsconfig·package.json이 바뀌어");
    // 바뀐 파일을 알면 그 이름만
    expect(
      tsStatusView(
        { state: "restarting", server, reason: "config", file: "packages/web/package.json" },
        { errors: 0, warnings: 0 },
      )?.title,
    ).toContain("package.json이 바뀌어 다시 시작");
    expect(tsStatusView({ state: "restarting", server }, { errors: 0, warnings: 0 })?.title).not.toContain("바뀌어");
  });

  it("상태 바: tsconfig 없는 프로젝트만 숨김 (신뢰하지 않음·사용 불가는 보임)", () => {
    expect(showsInStatusBar({ state: "unavailable", reason: "noTsconfig" })).toBe(false);
    expect(showsInStatusBar({ state: "unavailable", reason: "untrusted" })).toBe(true);
    expect(showsInStatusBar({ state: "unavailable", reason: "nodeMissing" })).toBe(true);
    expect(showsInStatusBar({ state: "starting" })).toBe(true);
  });

  it("재시작 가능 상태", () => {
    expect(canRestart({ state: "ready", server })).toBe(true);
    expect(canRestart({ state: "unavailable", reason: "startFailed" })).toBe(true);
    expect(canRestart({ state: "unavailable", reason: "noTsconfig" })).toBe(false);
    expect(canRestart({ state: "restarting", server })).toBe(false);
  });
});

describe("problemsHeaderOf", () => {
  it("검사하지 않는 상태(tsconfig 없음 등)면 개수·재시작 모두 숨김", () => {
    expect(problemsHeaderOf({ state: "unavailable", reason: "noTsconfig" })).toEqual({ counts: false, restart: false });
    expect(problemsHeaderOf({ state: "off" })).toEqual({ counts: false, restart: false });
  });

  it("시작 실패는 재시작으로 풀 수 있어 버튼만", () => {
    expect(problemsHeaderOf({ state: "unavailable", reason: "startFailed" })).toEqual({ counts: false, restart: true });
  });

  it("준비·멈춤은 개수와 재시작", () => {
    expect(problemsHeaderOf({ state: "ready", server: { kind: "lsp", version: "5.6", pid: 1 } })).toEqual({
      counts: true,
      restart: true,
    });
    expect(problemsHeaderOf({ state: "crashed", server: null, message: "x" })).toEqual({ counts: true, restart: true });
  });
});

describe("problemsEmptyOf (목업 15-05)", () => {
  it("검사했으면 문제 없음 + 버전·파일 수·시각, 검사한 파일이 없으면 문제 없음이라 하지 않음", () => {
    const at = new Date(2026, 9, 20, 14, 8).getTime();
    expect(problemsEmptyOf("5.6.3", 3, at)).toEqual({
      checked: true,
      title: "문제 없음",
      detail: "TS 5.6.3 · 파일 3개 · 14:08 검사",
    });
    expect(problemsEmptyOf("5.6.3", 0, null)).toEqual({
      checked: false,
      title: "검사한 파일 없음",
      detail: "TS·JS 파일을 열면 오류·경고를 여기에 보여 줍니다.",
    });
    expect(problemsEmptyOf("5.6.3", 2, null).checked).toBe(false);
  });
});

describe("restartNotice (목업 15-05·06)", () => {
  it("없어졌으면 전후 수, 남았으면 남은 수 + 오류 보기, 모르거나 처음부터 없으면 수 없이", () => {
    expect(restartNotice(3, 0)).toEqual({ title: "TS 서버를 다시 시작했습니다 · 오류 3 → 0", remaining: false });
    expect(restartNotice(3, 1)).toEqual({
      title: "다시 시작했지만 오류 1개가 남아 있습니다 · 3 → 1",
      remaining: true,
    });
    expect(restartNotice(3, null)).toEqual({ title: "TS 서버를 다시 시작했습니다", remaining: false });
    expect(restartNotice(0, 0)).toEqual({ title: "TS 서버를 다시 시작했습니다", remaining: false });
  });
});

describe("TS 서버 멈춤 안내 (목업 15-11)", () => {
  it("상태 바는 무엇이 멈췄는지, 툴팁은 원인과 할 일", () => {
    expect(
      tsStatusView(
        { state: "crashed", server: null, message: "TS 서버가 종료되었습니다 (종료 코드 134)." },
        { errors: 0, warnings: 0 },
      ),
    ).toMatchObject({
      text: "TS 서버 중지됨",
      title: "TS 서버가 종료되었습니다 (종료 코드 134). 다시 시작하세요.",
    });
  });

  it("에디터는 결과까지, 문제 패널은 진단 기준 시각까지 (받은 적 없으면 다시 검사 안내)", () => {
    const message = "TS 서버가 종료되었습니다 (종료 코드 134).";
    expect(crashedNoteOf(message, "editor", "14:02")).toBe(
      "TS 서버가 종료되었습니다 (종료 코드 134). 오류·경고 표시가 갱신되지 않습니다.",
    );
    expect(crashedNoteOf(message, "problems", "14:02")).toBe(
      "TS 서버가 종료되었습니다 (종료 코드 134). 아래 진단은 14:02 기준이며 갱신되지 않습니다.",
    );
    expect(crashedNoteOf(message, "problems", null)).toContain("다시 시작하면 열린 파일을 다시 검사합니다.");
  });

  it("마지막 진단 시각은 파일별 시각 중 가장 늦은 것", () => {
    expect(lastDiagnosedAt({ "a.ts": 100, "b.ts": 300 })).toBe(300);
    expect(lastDiagnosedAt({})).toBeNull();
    expect(clockText(new Date(2026, 9, 20, 14, 2).getTime())).toBe("14:02");
  });
});

describe("problemGroupLabel (목업 15-10)", () => {
  it("이름 먼저, 폴더는 따로 (긴 앞쪽은 줄임), 루트 파일은 폴더 없음", () => {
    expect(problemGroupLabel("src/components/LoginForm.tsx")).toEqual({ name: "LoginForm.tsx", dir: "src/components" });
    expect(problemGroupLabel("index.ts")).toEqual({ name: "index.ts", dir: "" });
    expect(problemGroupLabel("packages/very-long-package-name/src/features/auth/x.ts").dir).toMatch(/^…\//);
  });
});

describe("fixPromptOf (목업 15-07)", () => {
  it("오류·경고에 맞는 기본 요청, 고친 뒤 타입 검사로 확인까지", () => {
    expect(fixPromptOf("error")).toBe("이 TypeScript 오류를 고쳐줘. 고친 뒤 tsc --noEmit으로 확인해줘.");
    expect(fixPromptOf("warning")).toContain("경고를 고쳐줘");
  });
});

describe("TS 메뉴 머리·재시작 진행 (목업 15-03·15-04)", () => {
  const counts = { errors: 3, warnings: 0 };
  it("어느 TypeScript인지와 오류·경고 수(0도)", () => {
    expect(tsMenuSummaryOf({ state: "ready", server: { kind: "tsserver", version: "5.6.3", pid: 1 } }, counts)).toEqual(
      { title: "TypeScript 5.6.3 · 프로젝트", detail: "오류 3 · 경고 0" },
    );
    expect(
      tsMenuSummaryOf({ state: "ready", server: { kind: "bundled", version: "5.7.2", pid: 1 } }, counts)?.title,
    ).toBe("TypeScript 5.7.2 · 앱 내장 (프로젝트에 typescript 없음)");
    expect(tsMenuSummaryOf({ state: "off" }, counts)).toBeNull();
  });

  it("재시작은 0.1초 단위, 3초가 넘으면 무엇을 하는지", () => {
    expect(restartProgressOf(2140)).toEqual({ text: "재시작 중… 2.1초", detail: null });
    expect(restartProgressOf(3200).detail).toBe("프로젝트 파일 다시 읽는 중");
  });
});

describe("tsLogViewOf (TS 로그 보기)", () => {
  it("줄을 이어 본문, 넘쳐 버린 줄이 있으면 안내", () => {
    expect(tsLogViewOf({ state: "ready", server }, { lines: ["a", "b"], dropped: 0 })).toEqual({
      text: "a\nb",
      note: null,
      empty: null,
    });
    expect(tsLogViewOf({ state: "ready", server }, { lines: ["a"], dropped: 12_345 }).note).toBe(
      "최근 1줄만 보관합니다 · 앞의 12,345줄 생략",
    );
  });

  it("비어 있으면 상태에 맞는 이유", () => {
    const empty = (status: Parameters<typeof tsLogViewOf>[0]) => tsLogViewOf(status, { lines: [], dropped: 0 }).empty;
    expect(empty({ state: "unavailable", reason: "untrusted" })).toEqual({
      title: "로그 없음",
      detail: "신뢰하지 않은 프로젝트는 TS 서버를 실행하지 않습니다. 서버를 실행하지 않아 기록이 없습니다.",
    });
    expect(empty({ state: "off" })?.detail).toContain("아직 시작되지 않았습니다");
    expect(empty({ state: "starting" })?.detail).toContain("시작하는 중");
    expect(empty({ state: "crashed", server: null, message: "x" })?.detail).toBe(
      "TS 서버가 아직 아무것도 기록하지 않았습니다.",
    );
  });
});
