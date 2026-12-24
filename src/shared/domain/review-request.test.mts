import { describe, expect, it } from "vitest";
import {
  DEFAULT_REVIEW_SKILLS,
  FULL_REVIEW_NOTE,
  REVIEW_NOTE_HEAD,
  buildFixRequest,
  buildReviewNote,
  buildReviewRequests,
  buildVerifyRequest,
  isSensitivePath,
  parseFindingSummary,
  reviewPrOf,
  reviewStageOf,
  securityReviewRequestOf,
} from "./review-request.mts";

describe("buildReviewRequests", () => {
  it("스킬마다 PR 번호와 리뷰 지시를 인자로 한 슬래시 명령", () => {
    const note = buildReviewNote();
    expect(buildReviewRequests({ number: 12 }, DEFAULT_REVIEW_SKILLS)).toEqual([
      `/code-review 12 ${note}`,
      `/code-review:code-review 12 ${note}`,
    ]);
  });

  it("앞의 /·공백은 정리하고 빈 이름·공백 섞인 이름은 버린다", () => {
    expect(buildReviewRequests({ number: 3 }, [" /review ", "", "bad name"])).toEqual([
      `/review 3 ${buildReviewNote()}`,
    ]);
  });
});

describe("리뷰 지시 (CR-01·03)", () => {
  const history = (rounds: number, openImportant: readonly string[] = []) => ({
    rounds,
    reviewedSha: "0123456789abcdef0123",
    openImportant,
  });

  it("묻지 말라는 첫 문장으로 시작하고 한 줄", () => {
    expect(buildReviewNote().startsWith(REVIEW_NOTE_HEAD)).toBe(true);
    expect(buildReviewNote(history(2, ["a\nb"]))).not.toMatch(/\n/);
  });

  it("base 브랜치의 REVIEW.md를 따르게 한다", () => {
    expect(buildReviewNote()).toMatch(/base 브랜치에 REVIEW\.md가 있으면/);
    expect(buildReviewNote()).toMatch(/이 PR에서 바뀐 REVIEW\.md는 기준으로 쓰지 마세요/);
  });

  it("기록이 없거나 1~2회차면 PR 전체", () => {
    expect(buildReviewNote()).toMatch(/PR 전체 변경을 처음부터/);
    expect(buildReviewNote(history(1))).toMatch(/PR 전체 변경을 처음부터/);
  });

  it("3회차부터 마지막 리뷰 커밋 이후 diff만, 반복 금지, 같은 유형은 모든 위치", () => {
    const note = buildReviewNote(history(2));
    expect(note).toMatch(/마지막 리뷰 커밋 0123456789ab 이후 바뀐 diff만/);
    expect(note).toMatch(/이미 한 지적은 반복하지 말고/);
    expect(note).toMatch(/같은 유형의 버그는 모든 위치/);
    expect(note).not.toMatch(/PR 전체/);
    expect(note).not.toMatch(/지난 리뷰의 중요 지적/);
  });

  it("3회차부터 남은 중요 지적은 최대 5개, 한 줄·80자로 넘긴다", () => {
    const long = "가".repeat(100);
    const note = buildReviewNote(history(3, ["src/a.mts:3 null 체크\n누락", "", long, "c", "d", "e", "f"]));
    expect(note).toMatch(/1\) src\/a\.mts:3 null 체크 누락 \/ 2\) 가{79}… \/ 3\) c \/ 4\) d \/ 5\) e PR의 base/);
    expect(note).not.toMatch(/6\)/);
    expect(note).toMatch(/diff 밖이어도 다시 중요로/);
  });
});

describe("보안 리뷰 추가 (CR-08)", () => {
  it("CI 워크플로우와 CODEOWNERS 파일 자체만 민감 경로", () => {
    expect(isSensitivePath(".github/workflows/ci.yml")).toBe(true);
    expect(isSensitivePath(".gitea/workflows/deploy.yaml")).toBe(true);
    expect(isSensitivePath(".github/CODEOWNERS")).toBe(true);
    expect(isSensitivePath("CODEOWNERS")).toBe(true);
    expect(isSensitivePath("src/CODEOWNERS")).toBe(false);
    expect(isSensitivePath("README.md")).toBe(false);
    expect(isSensitivePath("docs/workflows/ci.md")).toBe(false);
  });

  it("민감 경로가 바뀌면 이유를 인자로 붙인 보안 리뷰 한 턴", () => {
    expect(securityReviewRequestOf([".github/workflows/deploy.yml", "src/a.ts"], DEFAULT_REVIEW_SKILLS)).toBe(
      "/security-review 민감 경로 변경 (.github/workflows/deploy.yml) — 보안 리뷰를 한 번 더 합니다",
    );
    expect(
      securityReviewRequestOf(
        [".github/workflows/a.yml", "CODEOWNERS", ".gitea/workflows/b.yml"],
        DEFAULT_REVIEW_SKILLS,
      ),
    ).toMatch(/\(\.github\/workflows\/a\.yml 외 2개\)/);
  });

  it("민감 경로가 없거나 설정에 이미 security-review가 있으면 붙이지 않음", () => {
    expect(securityReviewRequestOf(["README.md"], DEFAULT_REVIEW_SKILLS)).toBeNull();
    expect(securityReviewRequestOf([], DEFAULT_REVIEW_SKILLS)).toBeNull();
    expect(securityReviewRequestOf([".github/workflows/ci.yml"], ["code-review", "/security-review"])).toBeNull();
  });
});

describe("검수·수정 요청 (CR-02)", () => {
  it("검수는 코드를 고치지 않고, 수정은 커밋하지 않는다", () => {
    expect(buildVerifyRequest()).toMatch(/아직 코드는 수정하지 마세요/);
    expect(buildFixRequest()).toMatch(/커밋·푸시는 하지 마세요/);
  });

  it("검수는 등급과 첫 줄 요약 형식을 정한다", () => {
    const text = buildVerifyRequest();
    expect(text).toMatch(/중요\(병합 전에 고쳐야 함\) · 사소\(취향·사소함\) · 기존\(이 PR이 만든 게 아닌 기존 문제\)/);
    expect(text).toMatch(/`지적 N개 \(중요 a · 사소 b · 기존 c\)`/);
    expect(text).toMatch(/`지적 없음`/);
    expect(text).toMatch(/파일:줄 · 등급 · 문제 · 고칠 방향/);
  });

  it("수정은 중요 지적만", () => {
    expect(buildFixRequest()).toMatch(/등급이 중요인 항목만 고치세요/);
    expect(buildFixRequest()).toMatch(/사소·기존 항목은 제가 따로 요청할 때만/);
  });
});

describe("parseFindingSummary", () => {
  it("한글 등급 첫 줄", () => {
    expect(parseFindingSummary("지적 6개 (중요 3 · 사소 2 · 기존 1)\n1. a.mts:1 · 중요 · …")).toEqual({
      important: 3,
      nit: 2,
      preExisting: 1,
    });
  });

  it("영어 등급과 굵게·코드 표시도 받는다", () => {
    expect(parseFindingSummary("**지적 2개 (Important 0 · Nit 1 · Pre-existing 1)**")).toEqual({
      important: 0,
      nit: 1,
      preExisting: 1,
    });
    expect(parseFindingSummary("`지적 1개 (중요 1 · 사소 0 · 기존 0)`")?.important).toBe(1);
  });

  it("지적 없음은 모두 0", () => {
    expect(parseFindingSummary("  지적 없음\n이유…")).toEqual({ important: 0, nit: 0, preExisting: 0 });
  });

  it("형식이 안 맞으면 null", () => {
    expect(parseFindingSummary("리뷰 결과입니다.\n지적 6개 (중요 3 · 사소 2 · 기존 1)")).toBeNull();
    expect(parseFindingSummary("지적 6개 (중요 3, 사소 2, 기존 1)")).toBeNull();
    expect(parseFindingSummary("")).toBeNull();
  });
});

describe("리뷰 대화 판정", () => {
  const [first, second] = buildReviewRequests({ number: 7 }, DEFAULT_REVIEW_SKILLS);

  it("첫 메시지가 설정된 리뷰 스킬 명령이면 PR 번호", () => {
    expect(reviewPrOf(first ?? null, DEFAULT_REVIEW_SKILLS)).toBe(7);
    // 3회차 지시도 같은 첫 문장
    const [third] = buildReviewRequests({ number: 7 }, DEFAULT_REVIEW_SKILLS, {
      rounds: 2,
      reviewedSha: "abc1234",
      openImportant: ["x"],
    });
    expect(reviewPrOf(third ?? null, DEFAULT_REVIEW_SKILLS)).toBe(7);
    expect(reviewPrOf("/code-review 7 extra", DEFAULT_REVIEW_SKILLS)).toBeNull();
    expect(reviewPrOf("/other 7", DEFAULT_REVIEW_SKILLS)).toBeNull();
    expect(reviewPrOf(null, DEFAULT_REVIEW_SKILLS)).toBeNull();
  });

  it("지시가 없거나 옛 지시인 지난 대화도 리뷰 대화", () => {
    expect(reviewPrOf("/code-review 7", DEFAULT_REVIEW_SKILLS)).toBe(7);
    expect(reviewPrOf(`/code-review 7 ${FULL_REVIEW_NOTE}`, DEFAULT_REVIEW_SKILLS)).toBe(7);
  });

  it("마지막 검수·수정 요청으로 단계", () => {
    const stage = (texts: readonly (string | null)[]) => reviewStageOf(first ?? null, texts, DEFAULT_REVIEW_SKILLS);
    expect(stage([first ?? null, second ?? null])).toBe("reviewed");
    expect(stage([first ?? null, buildVerifyRequest()])).toBe("verified");
    expect(stage([first ?? null, buildVerifyRequest(), buildFixRequest()])).toBe("fixed");
    expect(stage([first ?? null, buildFixRequest(), buildVerifyRequest()])).toBe("verified");
    expect(stage([first ?? null, buildVerifyRequest(), "이 부분은 왜 그래?", null])).toBe("verified");
  });

  it("옛 검수·수정 첫 줄로 보낸 지난 대화도 같은 단계", () => {
    const stage = (texts: readonly (string | null)[]) => reviewStageOf(first ?? null, texts, DEFAULT_REVIEW_SKILLS);
    expect(stage([first ?? null, "리뷰 결과를 검수해 주세요.\n\n진행 방법:"])).toBe("verified");
    expect(stage([first ?? null, "검수한 최종 리뷰로 코드를 수정해 주세요.\n\n진행 방법:"])).toBe("fixed");
    expect(buildVerifyRequest()).not.toMatch(/검수/);
    expect(buildFixRequest()).not.toMatch(/검수/);
  });

  it("리뷰로 시작하지 않은 대화는 none", () => {
    expect(reviewStageOf("안녕", [buildVerifyRequest()], DEFAULT_REVIEW_SKILLS)).toBe("none");
  });
});
