import { describe, expect, it } from "vitest";
import {
  EMPTY_LEDGER,
  type LedgerEntry,
  adoptedOf,
  entryIdOf,
  isRevertOf,
  knownKindsOf,
  parseLedger,
  promotionFor,
  revertNeedlesOf,
  revertRequest,
  rulePromotionRequest,
  watchDaysLeft,
  withMerge,
  withProblem,
  withSettled,
} from "./task-ledger.mts";
import type { Finding } from "./task-review.mts";

const finding = (kind: string | null, verdict: Finding["verdict"], severity: Finding["severity"] = "important") =>
  ({
    id: "f",
    severity,
    title: `${kind} 문제`,
    where: "a.mts:1",
    skill: null,
    criterion: null,
    kind,
    verdict,
    reason: null,
  }) as const;

const entry = (branch: string, pr: number | null, findings: LedgerEntry["findings"]): LedgerEntry => ({
  id: entryIdOf(branch, pr),
  goal: branch,
  branch,
  pr,
  base: "main",
  head: "abc123",
  mergedAt: 0,
  findings,
  problem: null,
});

describe("병합 원장 (R3)", () => {
  it("고치기로 채택한 중요·보통 지적만, 유형이 있는 것만 남김", () => {
    expect(
      adoptedOf([
        finding("secret", "fix"),
        finding("secret", "dismiss"),
        finding("naming", "fix", "minor"),
        finding(null, "fix"),
      ]).map((item) => item.kind),
    ).toEqual(["secret"]);
  });

  it("같은 유형이 서로 다른 병합에서 두 번 채택되면 규칙 승격 제안, 정리하면 다시 안 냄", () => {
    const adopted = adoptedOf([finding("secret", "fix")]);
    const once = withMerge(EMPTY_LEDGER, entry("feat/a", 38, adopted));
    expect(promotionFor(once, "feat/a#38")).toBeNull();
    const twice = withMerge(withMerge(once, entry("feat/b", 42, adopted)), entry("feat/b", 42, []));
    expect(twice.entries).toHaveLength(2);
    const promotion = promotionFor(twice, "feat/b#42");
    expect(promotion?.entries.map((item) => item.pr)).toEqual([38, 42]);
    expect(promotion && rulePromotionRequest(promotion)).toContain("PR #38 (커밋 abc123)");
    expect(promotionFor(withSettled(twice, "secret"), "feat/b#42")).toBeNull();
    expect(knownKindsOf(twice)).toEqual(["secret"]);
  });

  it("감시는 7일, 문제는 한 번만 기록", () => {
    const day = 24 * 60 * 60 * 1000;
    expect(watchDaysLeft({ mergedAt: 0 }, day)).toBe(6);
    expect(watchDaysLeft({ mergedAt: 0 }, 8 * day)).toBe(0);
    const ledger = withMerge(EMPTY_LEDGER, entry("feat/a", 38, []));
    const first = withProblem(ledger, "feat/a#38", "로그인 깨짐", 1);
    expect(withProblem(first, "feat/a#38", "다른 메모", 2).entries[0]?.problem).toEqual({ at: 1, note: "로그인 깨짐" });
  });

  it("병합 없이 닫은 계획(mergedAt null)도 남고, 감시는 하지 않음", () => {
    const closed = { ...entry("main", null, []), mergedAt: null };
    expect(parseLedger({ entries: [closed] }).entries).toHaveLength(1);
    expect(watchDaysLeft(closed, Date.now())).toBe(0);
  });

  it("되돌림 커밋은 squash 제목의 (#번호)나 로컬 병합 브랜치 이름으로 찾음", () => {
    const pr = revertNeedlesOf({ branch: "feat/a", pr: 42 });
    expect(isRevertOf('Revert "로그인 폼 (#42)"', pr)).toBe(true);
    expect(isRevertOf('Revert "로그인 폼 (#421)"', pr)).toBe(false);
    expect(isRevertOf("로그인 폼 (#42)", pr)).toBe(false);
    expect(isRevertOf(`Revert "Merge branch 'feat/a'"`, revertNeedlesOf({ branch: "feat/a", pr: null }))).toBe(true);
    expect(revertRequest(entry("feat/a", 42, []))).toContain("gh pr view 42");
  });

  it("깨진 저장값은 빈 원장", () => {
    expect(parseLedger({ entries: "x" })).toEqual(EMPTY_LEDGER);
  });
});
