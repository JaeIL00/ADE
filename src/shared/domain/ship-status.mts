import type { PullRequestInfo } from "./pr.mts";

// 작업 진행 줄 (설계 4.9, 목업 17-15): 커밋 › 푸시 › PR 세 단계와 다음 할 일 하나

// 단계 상태: 대기(아직 차례 아님)·진행(지금 할 일)·완료·경고(PR 뒤 새 변경)·실패(검사 실패)
export type ShipStepState = "idle" | "active" | "done" | "warn" | "fail";

export type ShipStepKind = "commit" | "push" | "pr";

export type ShipStep = {
  readonly kind: ShipStepKind;
  readonly state: ShipStepState;
  readonly label: string;
};

// 다음 할 일: 모두 기존 화면·동작으로 감 (작업 공간 전용 복제 없음)
export type ShipAction =
  | { readonly kind: "commit" }
  | { readonly kind: "push"; readonly count: number }
  | { readonly kind: "createPr" }
  | { readonly kind: "viewPr" }
  | { readonly kind: "fixChecks"; readonly failedNames: readonly string[] }
  | { readonly kind: "archive" }
  | { readonly kind: "switchToBase"; readonly base: string };

// 출시 상태 입력 (기존 git.status·git.shipInfo·pr.lookup 결과)
export type ShipInput = {
  readonly branch: string;
  // 기준 브랜치 (알 수 없으면 null)
  readonly base: string | null;
  // 커밋 안 한 파일 수 (staged·unstaged·untracked)
  readonly uncommitted: number;
  // 기준 대비 커밋 수
  readonly commitsAhead: number;
  // 기준 브랜치가 앞서 간 커밋 수
  readonly behindBase: number;
  // upstream이 있는지 (없으면 아직 게시 안 한 브랜치)
  readonly hasUpstream: boolean;
  // upstream 대비 안 올린 커밋 수
  readonly unpushed: number;
  // 원격 저장소가 하나도 없음
  readonly noRemote: boolean;
  readonly pr: PullRequestInfo | null;
  // PR 조회가 답했는지 (아직이면 "PR 없음"이라 하지 않음)
  readonly prKnown?: boolean;
  // 작업 공간(worktree)인지: 병합된 뒤 보관 제안 vs 기준 브랜치로 전환 제안
  readonly isWorkspace: boolean;
};

export type ShipStatus = {
  readonly steps: readonly [ShipStep, ShipStep, ShipStep];
  readonly next: ShipAction | null;
};

const step = (kind: ShipStepKind, state: ShipStepState, label: string): ShipStep => ({ kind, state, label });

// 지금 브랜치가 기준 브랜치 자신인지
const onBase = (input: ShipInput): boolean => input.base !== null && input.branch === input.base;

// PR이 살아 있는지 (열림·초안)
const prLive = (pr: PullRequestInfo | null): pr is PullRequestInfo =>
  pr !== null && (pr.state === "open" || pr.state === "draft");

// 안 올린 커밋 수: upstream이 없으면 기준 대비 커밋 전부
const unpushedOf = (input: ShipInput): number => (input.hasUpstream ? input.unpushed : input.commitsAhead);

// 커밋 단계
const commitStep = (input: ShipInput): ShipStep =>
  input.uncommitted > 0 && input.pr !== null && input.pr.state !== "closed"
    ? step("commit", "warn", `새 변경 ${input.uncommitted} · PR에 없음`)
    : input.uncommitted > 0
      ? step("commit", "active", `커밋 안 한 파일 ${input.uncommitted}`)
      : input.commitsAhead > 0
        ? step("commit", "done", `커밋 ${input.commitsAhead}`)
        : step("commit", "idle", "커밋");

// 푸시 단계
const pushStep = (input: ShipInput): ShipStep => {
  const count = unpushedOf(input);
  return input.noRemote
    ? step("push", "idle", "푸시")
    : count > 0
      ? step("push", "active", `안 올린 커밋 ${count}`)
      : input.hasUpstream && input.commitsAhead > 0
        ? step("push", "done", "푸시됨")
        : step("push", "idle", "푸시");
};

// 검사 요약 문구 (통과 수/전체)
const checksLabel = (pr: PullRequestInfo): string | null => {
  const checks = pr.checks;
  const total = checks ? checks.passed + checks.failed + checks.pending : 0;
  return !checks || total === 0
    ? null
    : checks.failed > 0
      ? `검사 실패 ${checks.failed}`
      : checks.pending > 0
        ? `검사 ${checks.passed}/${total}`
        : "검사 통과";
};

// PR 단계 (pushed: 푸시 단계가 완료인지)
const prStep = (input: ShipInput, pushed: boolean): ShipStep => {
  const pr = input.pr;
  const checks = pr ? checksLabel(pr) : null;
  return pr === null
    ? pushed && !onBase(input) && input.prKnown !== false
      ? step("pr", "active", "PR 없음")
      : step("pr", "idle", "PR")
    : pr.state === "merged"
      ? step("pr", "done", `PR #${pr.number} 병합됨`)
      : pr.state === "closed"
        ? step("pr", "idle", `PR #${pr.number} 닫힘`)
        : pr.checks && pr.checks.failed > 0
          ? step("pr", "fail", `PR #${pr.number} · ${checks}`)
          : pr.checks && pr.checks.pending > 0
            ? step("pr", "active", `PR #${pr.number} · ${checks}`)
            : step("pr", "done", checks ? `PR #${pr.number} · ${checks}` : `PR #${pr.number} 열림`);
};

// 다음 할 일: 병합됨 → 커밋 → 푸시 → 검사 실패 → PR 만들기 → PR 보기
const nextOf = (input: ShipInput, steps: readonly [ShipStep, ShipStep, ShipStep]): ShipAction | null => {
  const [commit, push, pr] = steps;
  const merged = input.pr?.state === "merged";
  return merged && input.uncommitted === 0
    ? input.isWorkspace
      ? { kind: "archive" }
      : input.base && !onBase(input)
        ? { kind: "switchToBase", base: input.base }
        : null
    : commit.state === "active" || commit.state === "warn"
      ? { kind: "commit" }
      : push.state === "active"
        ? { kind: "push", count: unpushedOf(input) }
        : pr.state === "fail"
          ? { kind: "fixChecks", failedNames: input.pr?.checks?.failedNames ?? [] }
          : pr.state === "active" && input.pr === null
            ? { kind: "createPr" }
            : prLive(input.pr)
              ? { kind: "viewPr" }
              : null;
};

/**
 * 작업 진행 줄 상태
 * @returns 보일 것이 없으면(깨끗한 기준 브랜치) null
 */
export const shipStatusOf = (input: ShipInput): ShipStatus | null => {
  const clean = input.uncommitted === 0 && unpushedOf(input) === 0;
  const hidden = clean && (onBase(input) || (input.commitsAhead === 0 && input.pr === null));
  const commit = commitStep(input);
  const push = pushStep(input);
  const steps = [commit, push, prStep(input, push.state === "done")] as const;
  return hidden ? null : { steps, next: nextOf(input, steps) };
};

/**
 * 검사 실패를 Claude에게 맡기는 요청 (설계 4.9 "Claude에게 고쳐 달라고 하기")
 * @param pr - 실패한 PR (번호·주소)
 */
export const buildFixChecksRequest = (
  pr: Pick<PullRequestInfo, "number" | "url">,
  failedNames: readonly string[],
): string =>
  [
    `PR #${pr.number}의 검사가 실패했습니다${failedNames.length > 0 ? `: ${failedNames.join(", ")}` : "."}`,
    `PR: ${pr.url}`,
    "실패한 검사의 로그를 확인해 원인을 찾아 고치고, 커밋한 뒤 푸시해 주세요.",
  ].join("\n");
