import type { PrTool } from "#shared/domain/pr-request.mts";
import { type TerminalTab, runningProcessOf } from "../../stores/terminal.mts";
import type { GitHostKind, PrLookup, PullRequestInfo } from "#shared/domain/pr.mts";

export const HOST_LABEL: Readonly<Record<GitHostKind, string>> = { github: "GitHub", gitea: "Gitea" };

export const PR_STATE_LABEL: Readonly<Record<PullRequestInfo["state"], string>> = {
  open: "열림",
  draft: "초안",
  merged: "병합됨",
  closed: "닫힘",
};

export const REVIEW_LABEL: Readonly<Record<NonNullable<PullRequestInfo["review"]>, string>> = {
  approved: "승인됨",
  changesRequested: "변경 요청",
  required: "리뷰 필요",
};

type PrChecks = NonNullable<PullRequestInfo["checks"]>;

// 체크 상태 (목업 16-05): 실패가 하나라도 있으면 실패, 아직 도는 게 있으면 진행 중, 아니면 통과
export const checksStatus = (checks: PrChecks): "failed" | "pending" | "passed" =>
  checks.failed > 0 ? "failed" : checks.pending > 0 ? "pending" : "passed";

// CI 체크가 하나라도 있는 PR (없으면 병합 전 점검에 로컬 검증 행)
export const hasChecks = (pr: Pick<PullRequestInfo, "checks">): boolean =>
  pr.checks !== null && pr.checks.passed + pr.checks.failed + pr.checks.pending > 0;

// 체크 요약: "체크 3/3 통과" · "체크 1/3 진행 중"(도는 중에 "통과"·초록 표시면 끝난 것처럼 보임) · 실패는 수를 함께
export const checksLabel = (checks: PrChecks): string => {
  const total = checks.passed + checks.failed + checks.pending;
  const status = checksStatus(checks);
  return status === "pending"
    ? `체크 ${checks.passed}/${total} 진행 중`
    : `체크 ${checks.passed}/${total} 통과${status === "failed" ? ` · 실패 ${checks.failed}` : ""}`;
};

// PR 영역 안내 (목업 16-09): 문구 · 터미널에 입력해 둘 명령(실행은 사용자가) · 색 (인증·설치는 오류가 아니라 info)
export type PrNotice = { readonly text: string; readonly command: string | null; readonly tone: "info" | "warning" };

/**
 * 조회 결과 → 안내 (PR-06: 원인 + 터미널에서 할 일)
 * @returns 안내가 없는 상태는 null
 */
export const prNotice = (lookup: PrLookup): PrNotice | null =>
  lookup.status === "unauthenticated"
    ? lookup.cli === "gh"
      ? {
          text: "gh 로그인이 필요합니다. 터미널에서 `gh auth login`을 실행하세요.",
          command: "gh auth login",
          tone: "info",
        }
      : {
          text: "tea 로그인이 필요합니다. 터미널에서 `tea login add`를 실행하세요.",
          command: "tea login add",
          tone: "info",
        }
    : lookup.status === "cliMissing"
      ? lookup.cli === "gh"
        ? {
            text: "GitHub CLI(gh)가 없어 PR을 조회할 수 없습니다. `brew install gh` 후 `gh auth login`을 실행하세요.",
            command: "brew install gh",
            tone: "info",
          }
        : lookup.giteaMcp
          ? {
              text: "Gitea CLI(tea)가 없어 PR을 조회할 수 없습니다. PR 만들기는 설정된 Gitea MCP로 진행합니다.",
              command: null,
              tone: "info",
            }
          : {
              text: "Gitea CLI(tea)가 없어 PR을 조회할 수 없습니다. `brew install tea` 후 `tea login add`를 실행하세요.",
              command: "brew install tea",
              tone: "info",
            }
      : lookup.status === "failed"
        ? { text: `PR을 조회하지 못했습니다. ${lookup.message}`, command: null, tone: "warning" }
        : null;

// PR 작업에 쓸 도구 (PR-03): GitHub는 gh, Gitea는 tea, tea가 없고 Gitea MCP가 있으면 MCP. 쓸 수 없으면 null
export const prToolOf = (lookup: PrLookup | undefined): PrTool | null =>
  !lookup || !("host" in lookup)
    ? null
    : lookup.status === "found" || lookup.status === "none"
      ? lookup.host.kind === "github"
        ? "gh"
        : lookup.host.kind === "gitea"
          ? "tea"
          : null
      : lookup.status === "cliMissing" && lookup.host.kind === "gitea" && lookup.giteaMcp
        ? "giteaMcp"
        : null;

// 마지막으로 PR을 확인한 결과와 시각 (어느 브랜치인지는 조회 계층이 거름)
export type PrLastGood = { readonly lookup: Extract<PrLookup, { status: "found" }>; readonly at: number };

/**
 * 조회 실패 시 이전 값 유지 (목업 16-08, P5): 일시적 실패로 PR 카드가 안내 문구로 바뀌지 않게
 * @returns shown - 보여 줄 조회 결과, stale - 새로 고치지 못한 이유와 마지막 확인 시각 (실패가 아니면 null)
 */
export const prView = (
  lookup: PrLookup,
  lastGood: PrLastGood | null,
): { readonly shown: PrLookup; readonly stale: { readonly message: string; readonly at: number } | null } =>
  lookup.status === "failed" && lastGood
    ? { shown: lastGood.lookup, stale: { message: lookup.message, at: lastGood.at } }
    : { shown: lookup, stale: null };

/**
 * 물어볼 모르는 호스트 (목업 16-10): 원격 주소는 읽었지만 GitHub도 등록된 Gitea도 아니고, 묻지 않기로 한 호스트도 아님
 * @param ignored - 설정 gitea.ignored
 * @returns 호스트 이름 또는 null
 */
export const unknownHostOf = (lookup: PrLookup | undefined, ignored: readonly string[]): string | null =>
  lookup?.status === "unsupported" &&
  lookup.host.owner !== "" &&
  lookup.host.hostname !== "github.com" &&
  !ignored.includes(lookup.host.hostname)
    ? lookup.host.hostname
    : null;

// 커밋 · 푸시 · PR 한 번에 (목업 16-12): PR이 없으면 만들기, 열린·초안 PR이면 수정, 그 밖(병합·닫힘·조회 실패)은 없음
export const prFollowUpOf = (lookup: PrLookup | undefined): "create" | "edit" | null =>
  lookup?.status === "none"
    ? "create"
    : lookup?.status === "found"
      ? lookup.pr.state === "open" || lookup.pr.state === "draft"
        ? "edit"
        : // 병합·닫힘 PR의 브랜치에서 이어서 작업하면 새 PR (목업 16-06 [새 PR 만들기]) — 전엔 팔레트가 "다룰 수 없습니다"
          "create"
      : null;

// 실패한 체크 이름 한 줄 (목업 16-06): 3개까지, 나머지는 수
export const failedChecksText = (checks: PullRequestInfo["checks"]): string | null => {
  const names = checks?.failedNames ?? [];
  const rest = names.length - 3;
  return names.length === 0 ? null : `실패: ${names.slice(0, 3).join(", ")}${rest > 0 ? ` 외 ${rest}개` : ""}`;
};

// GitHub PR의 체크 페이지 (Gitea는 체크가 없음)
export const checksPageOf = (url: string): string | null =>
  /\/pull\/\d+\/?$/.test(url) ? `${url.replace(/\/$/, "")}/checks` : null;

/**
 * 팔레트 "PR 만들기·수정"을 할 수 없는 이유 (토스트 설명): 막연히 "확인하세요" 대신 무엇이 문제이고 무엇을 하면 되는지
 * @param detached - 분리된 HEAD
 */
export const prUnavailableReason = (lookup: PrLookup | undefined, detached: boolean): string =>
  detached
    ? "분리된 HEAD에서는 PR을 만들 수 없습니다. 브랜치로 전환하세요."
    : lookup?.status === "noRemote"
      ? "원격 저장소가 없습니다. 원격을 추가하고 푸시한 뒤 다시 시도하세요."
      : lookup?.status === "unsupported"
        ? lookup.host.owner
          ? `이 원격(${lookup.host.hostname})은 PR 호스트로 등록되지 않았습니다. Git 패널 위에서 Gitea로 등록할 수 있습니다.`
          : "원격 주소에서 저장소를 알아보지 못했습니다."
        : ((lookup ? prNotice(lookup)?.text : null) ??
          "지금은 PR을 다룰 수 없습니다. Git 패널의 PR 영역을 확인하세요.");

// 터미널에서 돌던 명령이 끝났는지 (전경 프로세스가 셸이 아닌 것에서 바뀜 — 로그인·설치를 마친 순간)
export const terminalCommandEnded = (tabs: readonly TerminalTab[], previous: readonly TerminalTab[]): boolean =>
  previous.some((before) => {
    const running = runningProcessOf(before);
    const after = tabs.find((tab) => tab.terminalId === before.terminalId);
    return running !== null && (after === undefined || runningProcessOf(after) !== running);
  });

// PR 시트의 푸시 안내와 주 버튼 (목업 16-03): 앱이 먼저 푸시하면 버튼도 그렇게 말함
export type PrSheetCopy = { readonly pushNote: string | null; readonly primary: string };

/**
 * @param unpushed - 푸시 안 된 커밋 수, upstream이 없으면 null
 */
export const prSheetCopy = (mode: "create" | "edit", unpushed: number | null): PrSheetCopy => {
  const push = unpushed === null || unpushed > 0;
  const request = mode === "create" ? "PR 만들기 요청" : "PR 수정 요청";
  return {
    pushNote:
      unpushed === null
        ? "브랜치가 원격에 없습니다. upstream을 설정하고 푸시합니다."
        : unpushed > 0
          ? `커밋 ${unpushed}개가 아직 푸시되지 않았습니다. 먼저 푸시합니다.`
          : null,
    // 요청은 새 대화로 (코드 리뷰와 같은 길)
    primary: push ? `푸시 후 ${request}` : `새 대화에서 ${request}`,
  };
};

/**
 * 시트 커밋 목록(최신 먼저)에서 아직 푸시 안 된 것: 앞의 unpushed개, upstream이 없으면 모두
 */
export const isUnpushedCommit = (index: number, unpushed: number | null): boolean =>
  unpushed === null || index < unpushed;
