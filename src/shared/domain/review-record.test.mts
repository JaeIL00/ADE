import { describe, expect, it } from "vitest";
import {
  type ReviewRecord,
  completeReview,
  historyOf,
  mergeCheckOf,
  parseImportantItems,
  parseReviewRecord,
  recordFix,
  recordLocalCheck,
  recordVerify,
  startReview,
} from "./review-record.mts";

const VERIFY_TEXT = [
  "지적 3개 (중요 2 · 사소 1 · 기존 0)",
  "1. src/a.mts:12 · 중요 · null 체크 누락 · 가드 추가",
  "2. **src/b.tsx:40 · Important · 키 중복** · id로",
  "3. src/c.mts:3 · 사소 · 이름이 모호함 · 바꾸기",
].join("\n");

// 1회차 리뷰를 마친 기록
const reviewed = (): ReviewRecord => completeReview(startReview(null, "sha1"), "s1");

describe("리뷰 기록 갱신 (CR-04)", () => {
  it("요청만으로는 회차가 오르지 않고, 끝나야 오른다", () => {
    const started = startReview(null, "sha1");
    expect(started.rounds).toBe(0);
    expect(started.pendingSha).toBe("sha1");
    const done = completeReview(started, "s1");
    expect(done).toMatchObject({ rounds: 1, reviewedSha: "sha1", pendingSha: null, session: "s1" });
    expect(done.findings).toEqual({ kind: "unchecked" });
  });

  it("요청한 리뷰가 없으면 끝나도 세지 않는다 (지난 대화 다시 열기·중복 호출)", () => {
    const done = reviewed();
    expect(completeReview(done, "s1")).toBe(done);
    expect(completeReview(done, "s2")).toBe(done);
  });

  it("확인 결과 첫 줄로 남은 중요 지적, 중요 항목은 목록으로", () => {
    const verified = recordVerify(reviewed(), "s1", VERIFY_TEXT);
    expect(verified.findings).toEqual({ kind: "counted", important: 2 });
    expect(verified.openImportant).toEqual(["src/a.mts:12 null 체크 누락", "src/b.tsx:40 키 중복"]);
  });

  it("첫 줄을 못 읽으면 unknown, 지난 목록은 남긴다", () => {
    const verified = recordVerify(reviewed(), "s1", VERIFY_TEXT);
    const unknown = recordVerify(verified, "s1", "결과입니다");
    expect(unknown.findings).toEqual({ kind: "unknown" });
    expect(unknown.openImportant).toEqual(verified.openImportant);
  });

  it("다른 대화의 확인·수정은 반영하지 않는다", () => {
    const done = reviewed();
    expect(recordVerify(done, "old", VERIFY_TEXT)).toBe(done);
    expect(recordFix(done, "old")).toBe(done);
  });

  it("수정을 보내면 fixing, 두 번 불러도 같은 값", () => {
    const fixing = recordFix(recordVerify(reviewed(), "s1", VERIFY_TEXT), "s1");
    expect(fixing.findings).toEqual({ kind: "fixing" });
    expect(recordFix(fixing, "s1")).toBe(fixing);
  });

  it("다음 리뷰 요청에 넘길 기록: 끝난 리뷰가 없으면 없음", () => {
    expect(historyOf(null)).toBeUndefined();
    expect(historyOf(startReview(null, "x"))).toBeUndefined();
    const verified = recordVerify(reviewed(), "s1", VERIFY_TEXT);
    expect(historyOf(verified)).toEqual({ rounds: 1, reviewedSha: "sha1", openImportant: verified.openImportant });
  });

  it("저장된 값은 형식이 맞을 때만", () => {
    const done = reviewed();
    expect(parseReviewRecord(JSON.parse(JSON.stringify(done)))).toEqual(done);
    expect(parseReviewRecord({ rounds: "1" })).toBeNull();
    expect(parseReviewRecord(null)).toBeNull();
  });

  it("중요 항목은 최대 5개", () => {
    const text = Array.from({ length: 7 }, (_, i) => `${i + 1}. f.mts:${i} · 중요 · 문제${i} · 방향`).join("\n");
    expect(parseImportantItems(text)).toHaveLength(5);
  });
});

describe("병합 전 점검 (CR-06)", () => {
  it("리뷰 안 함: 경고 1개, 코드 리뷰 링크", () => {
    expect(mergeCheckOf(null, null)).toEqual({
      title: "병합 전 점검 · 경고 1개",
      rows: [{ text: "리뷰 안 함", warn: true }],
      warnings: 1,
      link: "review",
    });
  });

  it("남은 중요 지적이 있으면 경고, 다시 리뷰", () => {
    const check = mergeCheckOf(recordVerify(reviewed(), "s1", VERIFY_TEXT), 0);
    expect(check.rows).toEqual([
      { text: "리뷰 1회 · 리뷰 이후 커밋 0개", warn: false },
      { text: "남은 중요 지적 2개", warn: true },
    ]);
    expect(check).toMatchObject({ title: "병합 전 점검 · 경고 1개", warnings: 1, link: "rereview" });
  });

  it("모르는 상태(확인 안 함·알 수 없음·수정 뒤)와 리뷰 이후 커밋은 모두 경고", () => {
    expect(mergeCheckOf(reviewed(), 0).rows[1]).toEqual({ text: "확인 안 함", warn: true });
    expect(mergeCheckOf(recordVerify(reviewed(), "s1", "?"), 0).rows[1]).toEqual({
      text: "지적 수 알 수 없음",
      warn: true,
    });
    const fixing = recordFix(recordVerify(reviewed(), "s1", VERIFY_TEXT), "s1");
    const check = mergeCheckOf(fixing, 2);
    expect(check.rows).toEqual([
      { text: "리뷰 1회 · 리뷰 이후 커밋 2개", warn: true },
      { text: "수정 뒤 다시 리뷰 필요", warn: true },
    ]);
    expect(check.title).toBe("병합 전 점검 · 경고 2개");
    expect(mergeCheckOf(reviewed(), null).rows[0]).toEqual({
      text: "리뷰 1회 · 리뷰 이후 커밋 수 알 수 없음",
      warn: true,
    });
  });

  it("통과: 경고 없음, 링크 없음", () => {
    const clean = recordVerify(reviewed(), "s1", "지적 없음");
    expect(mergeCheckOf(clean, 0)).toMatchObject({ title: "병합 전 점검 · 통과", warnings: 0, link: null });
  });
});

describe("로컬 검증 (CI 없는 PR)", () => {
  it("Host가 돌린 결과를 그때 HEAD로 남기고, 하나라도 실패면 실패", () => {
    const result = { command: "npm test", passed: true, exitCode: 0, tail: "", ms: 1 };
    expect(recordLocalCheck(null, { results: [result], tree: "t", head: "abc", at: 1 }).localCheck).toEqual({
      sha: "abc",
      passed: true,
    });
    const failed = recordLocalCheck(
      { ...recordLocalCheck(null, { results: [result], tree: "t", head: "abc", at: 1 }), localCheckPendingSha: "x" },
      {
        results: [result, { ...result, command: "npm run lint", passed: false, exitCode: 1 }],
        tree: "t",
        head: "def",
        at: 2,
      },
    );
    expect([failed.localCheck, failed.localCheckPendingSha]).toEqual([{ sha: "def", passed: false }, null]);
  });
  it("커밋하지 않은 변경 위의 검증(head null)은 어느 커밋의 결과로도 남기지 않음", () => {
    const result = { command: "npm test", passed: true, exitCode: 0, tail: "", ms: 1 };
    const before = recordLocalCheck(null, { results: [result], tree: "t", head: "abc", at: 1 });
    const dirty = { results: [result], tree: "t2", head: null, at: 2 };
    expect(recordLocalCheck(before, dirty).localCheck).toEqual({ sha: "abc", passed: true });
    expect(recordLocalCheck(null, dirty).localCheck ?? null).toBeNull();
  });

  it("예전 기록(필드 없음)도 읽음", () => {
    expect(
      parseReviewRecord({
        rounds: 0,
        reviewedSha: "",
        findings: { kind: "unchecked" },
        openImportant: [],
        session: null,
        pendingSha: null,
      }),
    ).not.toBeNull();
  });

  it("병합 전 점검 행: CI 있으면 없음, 안 함·실패·이후 커밋은 경고, 리뷰 링크는 리뷰 경고일 때만", () => {
    expect(mergeCheckOf(null, null).rows.map((row) => row.text)).toEqual(["리뷰 안 함"]);
    expect(mergeCheckOf(null, null, { commitsSinceCheck: null }).rows.at(-1)).toEqual({
      text: "로컬 검증 안 함",
      warn: true,
      action: "localCheck",
    });
    const reviewedClean = recordVerify(reviewed(), "s1", "지적 없음");
    const run = { command: "npm test", passed: true, exitCode: 0, tail: "", ms: 1 };
    const passed = recordLocalCheck(reviewedClean, { results: [run], tree: "t", head: "abc", at: 1 });
    const ok = mergeCheckOf(passed, 0, { commitsSinceCheck: 0 });
    expect([ok.rows.at(-1), ok.warnings, ok.link]).toEqual([{ text: "로컬 검증 통과", warn: false }, 0, null]);
    const stale = mergeCheckOf(passed, 0, { commitsSinceCheck: 2 });
    expect([stale.rows.at(-1)?.text, stale.warnings, stale.link]).toEqual(["로컬 검증 뒤 커밋 2개", 1, null]);
    const failed = recordLocalCheck(reviewedClean, {
      results: [{ ...run, passed: false }],
      tree: "t",
      head: "abc",
      at: 1,
    });
    expect(mergeCheckOf(failed, 0, { commitsSinceCheck: 0 }).rows.at(-1)?.text).toBe("로컬 검증 실패");
  });
});
