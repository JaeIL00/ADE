import { describe, expect, it } from "vitest";
import { failureMessage, noticeParts } from "./error-text.mts";

describe("failureMessage", () => {
  it("무엇이 안 됐는지 + 원인 + 코드별 다음 행동", () => {
    expect(
      failureMessage("터미널을 열지 못했습니다.", {
        code: "HOST_UNAVAILABLE",
        message: "터미널 프로세스가 실행 중이 아닙니다",
      }),
    ).toBe(
      "터미널을 열지 못했습니다. 터미널 프로세스가 실행 중이 아닙니다. 상태 바에서 다시 시작한 뒤 다시 시도하세요.",
    );
  });

  it("원인을 모르면 다시 시도 + 로그 위치", () => {
    expect(failureMessage("첨부하지 못했습니다.", { code: "HANDLER_FAILED", message: "EIO" })).toContain(
      "도움말 › 로그 폴더 열기",
    );
  });

  it("원인 문구가 이미 할 일을 말하면 덧붙이지 않음", () => {
    const message = "원격 저장소 인증에 실패했습니다. 터미널에서 git 자격 증명을 확인한 뒤 다시 푸시하세요.";
    expect(failureMessage("푸시하지 못했습니다.", { code: "GIT_AUTH_FAILED", message })).toBe(
      `푸시하지 못했습니다. ${message}`,
    );
  });
});

// 새 실패 안내도 다음 행동을 붙이도록: 원문 오류만 끼워 넣는 호출을 막음
const SOURCES = import.meta.glob<string>("../**/*.{mts,tsx}", { query: "?raw", import: "default", eager: true });

describe("실패 안내 문구", () => {
  it("onError·showError에 오류 원문만 끼우지 않고 failureMessage를 씀", () => {
    const raw = Object.entries(SOURCES)
      .filter(([file]) => !file.endsWith(".test.mts"))
      .flatMap(([file, source]) =>
        [...source.matchAll(/(?:onError|showError)\(\s*`[^`]*\$\{[\w.?]+\.error\.message\}`/g)].map(() => file),
      );
    expect(Object.keys(SOURCES).length).toBeGreaterThan(50);
    expect(raw).toEqual([]);
  });
});

describe("noticeParts (토스트 제목·설명)", () => {
  it("첫 문장은 제목(마침표 없이), 나머지는 설명 — 마침표·쌍점 둘 다", () => {
    expect(noticeParts("5시간 한도의 80%를 사용했습니다. 14:30에 초기화됩니다.")).toEqual({
      title: "5시간 한도의 80%를 사용했습니다",
      description: "14:30에 초기화됩니다.",
    });
    expect(noticeParts("파일 감시를 다시 시작하지 못했습니다: ADE_WATCH_POLLING=1")).toEqual({
      title: "파일 감시를 다시 시작하지 못했습니다",
      description: "ADE_WATCH_POLLING=1",
    });
    expect(noticeParts("터미널을 열지 못했습니다. 셸이 없습니다. 다시 시도하세요.")).toEqual({
      title: "터미널을 열지 못했습니다",
      description: "셸이 없습니다. 다시 시도하세요.",
    });
  });

  it("한 문장이면 설명 없음, 시각의 쌍점(14:30)에서는 나누지 않음", () => {
    expect(noticeParts("저장하지 못했습니다.")).toEqual({ title: "저장하지 못했습니다", description: null });
    expect(noticeParts("14:30에 초기화됩니다.")).toEqual({ title: "14:30에 초기화됩니다", description: null });
  });
});
