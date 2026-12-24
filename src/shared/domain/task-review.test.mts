import { describe, expect, it } from "vitest";
import {
  dismissCommentOf,
  findingsRequest,
  needsReason,
  parseFindings,
  reviewFixMessage,
  reviewPlanOf,
  sortedFindings,
} from "./task-review.mts";

const block = (body: string): string => `리뷰를 마쳤습니다.\n\n\`\`\`ade-findings\n${body}\n\`\`\``;

describe("지적 목록 (23-G-07)", () => {
  it("블록을 읽어 판정 기본값을 채움: 중요·보통은 고치기, 사소는 나중", () => {
    const findings = parseFindings(
      block(
        JSON.stringify([
          { severity: "minor", title: "새 객체 반환", where: "a.mts:9", skill: "성능 리뷰", criterion: null },
          { severity: "중요", title: "JWT 시크릿", where: "auth.mts:14", skill: "보안 리뷰", criterion: 4 },
          { severity: "normal", title: "오류 코드 노출" },
          { title: "등급 없음은 버림" },
        ]),
      ),
    );
    expect(findings?.map((finding) => [finding.severity, finding.verdict])).toEqual([
      ["minor", "later"],
      ["important", "fix"],
      ["normal", "fix"],
    ]);
    expect(sortedFindings(findings ?? []).map((finding) => finding.title)).toEqual([
      "JWT 시크릿",
      "오류 코드 노출",
      "새 객체 반환",
    ]);
  });

  it("빈 배열은 지적 없음, 블록이 없거나 깨지면 null", () => {
    expect(parseFindings(block("[]"))).toEqual([]);
    expect(parseFindings("지적 없음")).toBeNull();
    expect(parseFindings(block("[{"))).toBeNull();
  });

  it("중요 지적 기각만 사유가 필요, 사유는 PR 댓글로", () => {
    const findings = parseFindings(block(JSON.stringify([{ severity: "important", title: "시크릿" }]))) ?? [];
    const dismissed = findings.map((finding) => ({ ...finding, verdict: "dismiss" as const }))[0];
    if (!dismissed) throw new Error("지적을 읽지 못함");
    expect(needsReason(dismissed)).toBe(true);
    expect(needsReason({ ...dismissed, reason: "더미 값" })).toBe(false);
    expect(dismissCommentOf([{ ...dismissed, reason: "더미 값" }])).toContain("[중요] 시크릿 — 더미 값");
    expect(dismissCommentOf([dismissed])).toBeNull();
  });

  it("고칠 것 요청과 지적 목록 요청의 첫 줄이 표식", () => {
    expect(reviewFixMessage([]).split("\n")[0]).toBe("리뷰 지적을 고쳐 주세요.");
    expect(findingsRequest({ pr: 42 }, ["테스트 통과"])).toContain("PR #42");
    expect(findingsRequest({ base: "main", mergeBase: "abc" }, [])).toContain("git diff abc");
  });
});

describe("리뷰 스킬 계획 (Q-3)", () => {
  it("설정 스킬 + 보안 영향이면 보안 리뷰 + 직접 더한 스킬, 중복 없음", () => {
    expect(
      reviewPlanOf({ configured: ["/code-review"], extra: ["code-review", "perf"], security: true, changed: [] }).map(
        (skill) => `${skill.name}:${skill.reason}`,
      ),
    ).toEqual(["code-review:저장소 설정", "security-review:보안 규칙 · 보안 영향이 있는 파일이 바뀜", "perf:직접 더함"]);
    expect(reviewPlanOf({ configured: [], extra: [], security: false, changed: [".github/workflows/ci.yml"] })).toHaveLength(
      1,
    );
  });
});
