import { describe, expect, it } from "vitest";
import type { GitLogEntry } from "#shared/domain/git.mts";
import { baselineKeyOf, prRefreshHint, pushedSince } from "./pr-baseline.mts";

const log = ["c3", "c2", "c1", "c0"].map((hash): GitLogEntry => ({
  hash,
  shortHash: hash,
  subject: hash,
  author: "a",
  time: 0,
}));

describe("PR 본문 갱신 힌트 (목업 16-09)", () => {
  it("기준 커밋 뒤 커밋 수에서 아직 푸시 안 한 것은 뺌", () => {
    expect(pushedSince(log, { sha: "c1" }, 0)).toBe(2);
    expect(pushedSince(log, { sha: "c1" }, 1)).toBe(1);
    expect(pushedSince(log, { sha: "c1" }, 5)).toBe(0);
    expect(pushedSince(log, { sha: "c3" }, 0)).toBe(0);
  });

  it("기준 커밋이 최근 목록에 없으면 알 수 없음", () => {
    expect(pushedSince(log, { sha: "zz" }, 0)).toBeNull();
  });

  it("문구는 새 커밋이 있을 때만", () => {
    expect([prRefreshHint(2), prRefreshHint(0), prRefreshHint(null)]).toEqual([
      "새 커밋 2개 · 본문 갱신 필요",
      null,
      null,
    ]);
  });

  it("키는 원격 저장소 + 브랜치", () => {
    expect(baselineKeyOf({ kind: "github", hostname: "github.com", owner: "o", repo: "r" }, "feat/a")).toBe(
      "ade.prBaseline:github.com/o/r#feat/a",
    );
  });
});
