import { describe, expect, it } from "vitest";
import type { GitHost } from "#shared/domain/pr.mts";
import {
  hasChecks,
  checksLabel,
  checksStatus,
  prFollowUpOf,
  failedChecksText,
  checksPageOf,
  prNotice,
  prToolOf,
  prUnavailableReason,
  prView,
  terminalCommandEnded,
  unknownHostOf,
  isUnpushedCommit,
  prSheetCopy,
} from "./pr-model.mts";
import type { TerminalTab } from "../../stores/terminal.mts";

const host: GitHost = { kind: "github", hostname: "github.com", owner: "o", repo: "r" };

describe("prNotice", () => {
  it.each([
    [{ status: "unauthenticated", host, cli: "gh" } as const, /gh auth login/],
    [{ status: "unauthenticated", host, cli: "tea" } as const, /tea login add/],
    [{ status: "cliMissing", host, cli: "gh", giteaMcp: false } as const, /brew install gh/],
    [{ status: "cliMissing", host, cli: "tea", giteaMcp: true } as const, /Gitea MCP/],
    [{ status: "failed", host, message: "HTTP 502" } as const, /HTTP 502/],
  ])("%o", (lookup, pattern) => {
    expect(prNotice(lookup)?.text).toMatch(pattern);
  });

  // 목업 16-09: 터미널에 입력해 둘 명령 (실행은 사용자가), 인증·설치는 오류가 아니라 info
  it("터미널 명령과 색", () => {
    expect(prNotice({ status: "unauthenticated", host, cli: "gh" })).toMatchObject({
      command: "gh auth login",
      tone: "info",
    });
    expect(prNotice({ status: "unauthenticated", host, cli: "tea" })?.command).toBe("tea login add");
    expect(prNotice({ status: "cliMissing", host, cli: "gh", giteaMcp: false })?.command).toBe("brew install gh");
    expect(prNotice({ status: "cliMissing", host, cli: "tea", giteaMcp: false })?.command).toBe("brew install tea");
    // MCP로 진행할 수 있으면 할 일 없음
    expect(prNotice({ status: "cliMissing", host, cli: "tea", giteaMcp: true })?.command).toBeNull();
    expect(prNotice({ status: "failed", host, message: "HTTP 502" })).toMatchObject({ command: null, tone: "warning" });
  });

  it.each([{ status: "none", host } as const, { status: "noRemote" } as const])("안내 없음 %o", (lookup) => {
    expect(prNotice(lookup)).toBeNull();
  });
});

describe("checksLabel", () => {
  it("통과/전체와 실패 수", () => {
    expect(checksLabel({ passed: 3, failed: 0, pending: 0 })).toBe("체크 3/3 통과");
    expect(checksLabel({ passed: 2, failed: 1, pending: 1 })).toBe("체크 2/4 통과 · 실패 1");
    // 도는 중이면 "통과" 대신 진행 중 (목업 16-05)
    expect(checksLabel({ passed: 1, failed: 0, pending: 2 })).toBe("체크 1/3 진행 중");
  });

  it("상태: 실패 > 진행 중 > 통과", () => {
    expect(
      [
        { passed: 2, failed: 1, pending: 1 },
        { passed: 1, failed: 0, pending: 2 },
        { passed: 3, failed: 0, pending: 0 },
      ].map(checksStatus),
    ).toEqual(["failed", "pending", "passed"]);
  });
});

describe("prToolOf", () => {
  const github = { kind: "github" as const, hostname: "github.com", owner: "o", repo: "r" };
  const gitea = { kind: "gitea" as const, hostname: "git.x", owner: "o", repo: "r" };
  it("GitHub는 gh, Gitea는 tea, tea 없고 MCP 있으면 MCP, 인증 없음·원격 없음은 null", () => {
    expect(prToolOf({ status: "none", host: github })).toBe("gh");
    expect(prToolOf({ status: "none", host: gitea })).toBe("tea");
    expect(prToolOf({ status: "cliMissing", host: gitea, cli: "tea", giteaMcp: true })).toBe("giteaMcp");
    expect(prToolOf({ status: "unauthenticated", host: github, cli: "gh" })).toBeNull();
    expect(prToolOf({ status: "noRemote" })).toBeNull();
  });
});

describe("prView (목업 16-08)", () => {
  const found = {
    status: "found" as const,
    host,
    pr: { number: 42, title: "t", state: "open" as const, url: "u", checks: null, review: null },
  };
  const failed = { status: "failed" as const, host, message: "network" };

  it("실패해도 마지막으로 확인한 PR을 유지하고 이유·시각을 함께", () => {
    expect(prView(failed, { lookup: found, at: 5 })).toEqual({ shown: found, stale: { message: "network", at: 5 } });
  });

  it("확인한 적 없으면 실패 그대로, 실패가 아니면 지금 결과", () => {
    expect(prView(failed, null)).toEqual({ shown: failed, stale: null });
    const none = { status: "none" as const, host };
    expect(prView(none, { lookup: found, at: 5 })).toEqual({ shown: none, stale: null });
  });
});

describe("unknownHostOf (목업 16-10)", () => {
  const unknown = { kind: null, hostname: "git.company.com", owner: "team", repo: "app" };

  it("읽은 원격이 모르는 호스트면 그 이름", () => {
    expect(unknownHostOf({ status: "unsupported", host: unknown }, [])).toBe("git.company.com");
  });

  it("묻지 않기로 했거나, 주소를 못 읽었거나, 다른 상태면 없음", () => {
    expect(unknownHostOf({ status: "unsupported", host: unknown }, ["git.company.com"])).toBeNull();
    expect(
      unknownHostOf({ status: "unsupported", host: { ...unknown, hostname: "weird-url", owner: "" } }, []),
    ).toBeNull();
    expect(unknownHostOf({ status: "none", host }, [])).toBeNull();
    expect(unknownHostOf(undefined, [])).toBeNull();
  });
});

describe("prFollowUpOf (목업 16-12)", () => {
  const pr = (state: "open" | "draft" | "merged" | "closed") =>
    ({ status: "found", host, pr: { number: 1, title: "t", state, url: "u", checks: null, review: null } }) as const;

  it("PR이 없거나 병합·닫힘이면 새로 만들기, 열린·초안이면 수정, 조회 전은 없음", () => {
    expect(prFollowUpOf({ status: "none", host })).toBe("create");
    expect(prFollowUpOf(pr("open"))).toBe("edit");
    expect(prFollowUpOf(pr("draft"))).toBe("edit");
    expect(prFollowUpOf(pr("merged"))).toBe("create");
    expect(prFollowUpOf(pr("closed"))).toBe("create");
    expect(prFollowUpOf(undefined)).toBeNull();
  });
});

describe("failedChecksText · checksPageOf (목업 16-06)", () => {
  it("실패한 체크 이름 3개까지, 없으면 null", () => {
    const checks = (failedNames: readonly string[]) => ({
      passed: 0,
      failed: failedNames.length,
      pending: 0,
      failedNames,
    });
    expect(failedChecksText(checks(["test", "lint"]))).toBe("실패: test, lint");
    expect(failedChecksText(checks(["a", "b", "c", "d", "e"]))).toBe("실패: a, b, c 외 2개");
    expect(failedChecksText(checks([]))).toBeNull();
    expect(failedChecksText(null)).toBeNull();
  });

  it("GitHub PR 주소면 체크 페이지, 아니면 null", () => {
    expect(checksPageOf("https://github.com/o/r/pull/42")).toBe("https://github.com/o/r/pull/42/checks");
    expect(checksPageOf("https://git.corp/o/r/pulls/7")).toBeNull();
  });
});

describe("prUnavailableReason", () => {
  it("무엇이 문제이고 무엇을 하면 되는지", () => {
    expect(prUnavailableReason(undefined, true)).toContain("브랜치로 전환하세요");
    expect(prUnavailableReason({ status: "noRemote" }, false)).toContain("원격 저장소가 없습니다");
    expect(
      prUnavailableReason(
        { status: "unsupported", host: { kind: null, hostname: "git.company.com", owner: "t", repo: "a" } },
        false,
      ),
    ).toBe("이 원격(git.company.com)은 PR 호스트로 등록되지 않았습니다. Git 패널 위에서 Gitea로 등록할 수 있습니다.");
    expect(prUnavailableReason({ status: "unauthenticated", host, cli: "gh" }, false)).toContain("gh auth login");
  });
});

describe("terminalCommandEnded (목업 16-09)", () => {
  const tab = (process: string, exitCode: number | null = null): TerminalTab =>
    ({ terminalId: "t1", shell: "zsh", process, exitCode }) as TerminalTab;

  it("셸이 아닌 명령이 앞에서 돌다 바뀌면 끝남, 셸 → 명령 시작은 아님", () => {
    expect(terminalCommandEnded([tab("zsh")], [tab("gh")])).toBe(true);
    expect(terminalCommandEnded([tab("gh")], [tab("zsh")])).toBe(false);
    expect(terminalCommandEnded([tab("-zsh")], [tab("zsh")])).toBe(false);
    // 탭을 닫아도 끝남
    expect(terminalCommandEnded([], [tab("brew")])).toBe(true);
    expect(terminalCommandEnded([tab("gh")], [tab("gh")])).toBe(false);
  });
});

describe("prSheetCopy", () => {
  it("푸시가 필요하면 안내와 주 버튼이 '푸시 후 …' (목업 16-03)", () => {
    expect(prSheetCopy("create", 2)).toEqual({
      pushNote: "커밋 2개가 아직 푸시되지 않았습니다. 먼저 푸시합니다.",
      primary: "푸시 후 PR 만들기 요청",
    });
    expect(prSheetCopy("edit", null)).toEqual({
      pushNote: "브랜치가 원격에 없습니다. upstream을 설정하고 푸시합니다.",
      primary: "푸시 후 PR 수정 요청",
    });
  });

  it("다 푸시됐으면 안내 없이 '새 대화에서 …' (요청은 새 대화로)", () => {
    expect(prSheetCopy("create", 0)).toEqual({ pushNote: null, primary: "새 대화에서 PR 만들기 요청" });
    expect(prSheetCopy("edit", 0).primary).toBe("새 대화에서 PR 수정 요청");
  });
});

describe("isUnpushedCommit", () => {
  it("최신부터 푸시 안 된 수만큼, upstream이 없으면 모두", () => {
    expect([0, 1, 2].map((index) => isUnpushedCommit(index, 2))).toEqual([true, true, false]);
    expect(isUnpushedCommit(5, null)).toBe(true);
    expect(isUnpushedCommit(0, 0)).toBe(false);
  });
});

describe("hasChecks", () => {
  it("체크가 하나라도 있어야 CI 있음", () => {
    expect(hasChecks({ checks: null })).toBe(false);
    expect(hasChecks({ checks: { passed: 0, failed: 0, pending: 0 } })).toBe(false);
    expect(hasChecks({ checks: { passed: 1, failed: 0, pending: 0 } })).toBe(true);
  });
});
