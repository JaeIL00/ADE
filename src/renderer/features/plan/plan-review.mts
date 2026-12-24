import { create } from "zustand";
import { type Plan, type StepId, isOpenPlan } from "#shared/domain/plan.mts";
import { buildReviewRequests } from "#shared/domain/review-request.mts";
import { adoptedOf, incidentLines, knownKindsOf } from "#shared/domain/task-ledger.mts";
import { riskOf } from "#shared/domain/task-risk.mts";
import {
  type Finding,
  type ReviewSkill,
  SEVERITIES,
  SEVERITY_TEXT,
  type TaskReview,
  dismissCommentOf,
  findingsRequest,
  fixesOf,
  openImportantOf,
  reviewFixMessage,
  reviewPlanOf,
  FINDINGS_TITLE,
} from "#shared/domain/task-review.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { useChatCommands } from "../../stores/chat-actions.mts";
import { ledgerKeyOf, readLedger } from "../../stores/ledger.mts";
import { readPlan, updatePlan } from "../../stores/plans.mts";
import { useRepoSettings } from "../../stores/repo-settings.mts";
import { type WorkspaceScope, chatScopeFor } from "../../stores/scope.mts";
import type { ChatTurn } from "../../stores/chat.mts";
import { sentTextsOf, turnText } from "../chat/turn-text.mts";
import { activateChatTab } from "../chat-tabs/chat-tabs.mts";
import { openPlanChat } from "./plan-chat.mts";
import { sendCheckFix } from "./plan-checks.mts";

// 계획 리뷰 (목업 24-11, 스펙 §7): 새 컨텍스트 리뷰 채팅 → 스킬마다 한 턴 → 지적 목록 → 계획표 리뷰 행에서 판정

type GitFacts = {
  readonly tree: string | null;
  readonly head: string | null;
  readonly uncommitted: boolean;
  readonly changed: readonly string[];
  readonly scriptsChanged: boolean;
  readonly mergeBase: string | null;
};

// 리뷰 대상: PR이면 푸시된 HEAD (리뷰어는 PR을 봄, 덜 올렸으면 모름), 없으면 작업 트리 지문
export const reviewTargetOf = (
  hasPr: boolean,
  facts: Pick<GitFacts, "tree" | "head" | "uncommitted"> | null,
  unpushed: number,
): string | null =>
  hasPr ? (facts && !facts.uncommitted && unpushed === 0 ? facts.head : null) : (facts?.tree ?? null);

// 리뷰 스킬 계획: 저장소 설정 + 보안 영향 파일이면 보안 리뷰 + 이 계획에 더한 스킬
export const reviewSkillPlanOf = (
  configured: readonly string[],
  extra: readonly string[],
  facts: Pick<GitFacts, "changed" | "scriptsChanged"> | null,
): readonly ReviewSkill[] =>
  reviewPlanOf({
    configured,
    extra,
    security: riskOf(facts?.changed ?? [], facts?.scriptsChanged ?? false).security,
    changed: facts?.changed ?? [],
  });

// "중요 1 · 보통 1 · 사소 1" (없는 등급은 뺌)
export const severityCountText = (findings: readonly Finding[]): string =>
  SEVERITIES.map((severity) => ({ severity, count: findings.filter((f) => f.severity === severity).length }))
    .filter(({ count }) => count > 0)
    .map(({ severity, count }) => `${SEVERITY_TEXT[severity]} ${count}`)
    .join(" · ");

export type ReviewRowState =
  "starting" | "none" | "skipped" | "running" | "stalled" | "unreadable" | "clean" | "judging" | "sent";

export type ReviewRow = {
  readonly state: ReviewRowState;
  readonly summary: string;
  readonly tone: "muted" | "info" | "warning" | "danger" | "success";
  // 행의 강조 버튼: 코드 리뷰 · 다시 리뷰 받기(대상이 바뀜) · 판정 다시 보기 (없으면 null)
  readonly action: "start" | "rerun" | "rejudge" | null;
};

/**
 * 계획표 리뷰 행 표시
 * @param target - 지금 리뷰 대상 (모르면 null: 다시 리뷰를 권하지 않음)
 * @param chatOpen - 리뷰 채팅 탭이 열려 있는지 (닫혔으면 도는 리뷰가 멈춤)
 * @param starting - 리뷰 채팅을 여는 중 (버튼을 다시 누르지 못하게)
 */
export const reviewRowOf = (
  review: TaskReview | null,
  target: string | null,
  chatOpen: boolean,
  starting = false,
): ReviewRow => {
  const changed = review !== null && target !== null && review.target !== target;
  const round = review && review.round > 1 ? ` (${review.round}번째)` : "";
  const count = review?.skills.length ?? 0;
  return starting
    ? { state: "starting", summary: "리뷰 준비 중", tone: "info", action: null }
    : !review
      ? { state: "none", summary: "아직", tone: "muted", action: "start" }
      : review.state === "skipped"
        ? { state: "skipped", summary: "이번엔 건너뜀", tone: "muted", action: "start" }
        : review.state === "running"
          ? chatOpen
            ? {
                state: "running",
                summary: count > 0 ? `리뷰 중 · 스킬 ${count}개` : "리뷰 중",
                tone: "info",
                action: null,
              }
            : { state: "stalled", summary: "리뷰 채팅이 닫혀 멈췄어요", tone: "warning", action: "rerun" }
          : review.state === "unreadable"
            ? { state: "unreadable", summary: "리뷰 결과를 읽지 못했어요", tone: "warning", action: "rerun" }
            : review.findings.length === 0
              ? { state: "clean", summary: `지적 없음${round}`, tone: "success", action: changed ? "rerun" : null }
              : review.sentAt === null
                ? {
                    state: "judging",
                    summary: `지적 ${review.findings.length}개${round} — ${severityCountText(review.findings)}`,
                    tone: openImportantOf(review).length > 0 ? "danger" : "warning",
                    action: changed ? "rerun" : null,
                  }
                : {
                    state: "sent",
                    summary: `고칠 것 ${fixesOf(review).length}개 보냄${round}`,
                    tone: "muted",
                    action: changed ? "rerun" : "rejudge",
                  };
};

const findingsTexts = (pr: number | null, base: string, mergeBase: string | null, root: string): string => {
  const ledger = readLedger(ledgerKeyOf(useRepoSettings.getState().repo ?? root));
  // 계획에는 완료 기준이 없음 (리뷰 채팅은 목표·확정 사항만 받음)
  return findingsRequest(pr !== null ? { pr } : { base, mergeBase }, [], knownKindsOf(ledger), incidentLines(ledger));
};

export type PlanReviewDeps = {
  readonly scope: WorkspaceScope;
  readonly key: string;
  readonly root: string;
  readonly client: WorkspaceClient;
  // 기준 브랜치 (원격이 없을 때 이것 대비로 리뷰)
  readonly base: string | null;
  // 열린 PR 번호 (없으면 작업 트리를 직접 리뷰)
  readonly pr: number | null;
  readonly unpushed: number;
  // 모델 제안 리뷰 스킬: 바뀐 파일·고른 스킬 → 더 볼 만한 0~2개 (실패하면 빈 목록)
  readonly suggest: (
    changed: readonly string[],
    chosen: readonly string[],
  ) => Promise<readonly { readonly name: string; readonly reason: string }[]>;
  readonly showError: (message: string) => void;
};

// 리뷰를 준비 중인 계획 키 (채팅을 열고 모델 제안을 받는 동안: 두 번 눌러 리뷰가 둘 생기지 않게)
export const useReviewStarting = create<{ readonly keys: readonly string[] }>()(() => ({ keys: [] }));
const setStarting = (key: string, on: boolean): void =>
  useReviewStarting.setState((state) => ({
    keys: on ? [...state.keys.filter((k) => k !== key), key] : state.keys.filter((k) => k !== key),
  }));

// 새 리뷰를 시작하면 안 되는 때: 준비 중이거나, 리뷰 채팅이 열린 채 도는 중
export const reviewBusyOf = (review: TaskReview | null, openTabs: readonly string[], starting: boolean): boolean =>
  starting || (review?.state === "running" && review.chat !== null && openTabs.includes(review.chat));

/**
 * 준비 중 표시를 켠 채 run, 끝나거나 실패해도 끔 (실패하면 알림 — 표시가 남아 리뷰가 막히지 않게)
 * @returns 실패하면 null
 */
export const whileStarting = async <T,>(
  key: string,
  run: () => Promise<T>,
  showError: (message: string) => void,
): Promise<T | null> => {
  setStarting(key, true);
  try {
    return await run();
  } catch {
    showError("리뷰를 시작하지 못했어요. 잠시 뒤 다시 시도하세요.");
    return null;
  } finally {
    setStarting(key, false);
  }
};

// 리뷰 채팅을 열고 "리뷰 중"을 기록한 뒤 보낼 글 (채팅을 못 열면 null)
const prepareReview = async (
  deps: PlanReviewDeps,
  plan: Plan,
): Promise<{ readonly send: (text: string) => Promise<void>; readonly texts: readonly string[] } | null> => {
  const { scope, key, pr } = deps;
  const facts = await deps.client.request("git.taskState", { base: deps.base }).catch(() => null);
  const git = facts?.ok ? facts.value : null;
  const target = reviewTargetOf(pr !== null, git, deps.unpushed);
  const planned = reviewSkillPlanOf(useRepoSettings.getState().settings.reviewSkills, plan.extraSkills, git);
  const ruled = pr !== null ? planned : [];
  // 리뷰 채팅은 뒤에서 돌고 보던 채팅에 머묾
  const active = scope.tabs.getState().active;
  const opened = await openPlanChat(scope, key, "review", "review");
  opened && activateChatTab(scope, active);
  // 채팅이 열리면 바로 "리뷰 중"으로 (모델 제안을 기다리는 동안에도 행이 보이게)
  opened &&
    updatePlan(
      key,
      (current) =>
        current && {
          ...current,
          review: {
            state: "running",
            round: current.review?.round ?? 0,
            chat: opened.id,
            target,
            skills: ruled,
            findings: [],
            sentAt: null,
            pending: 1,
          },
        },
    );
  !opened && deps.showError("리뷰 채팅을 열지 못했어요. 잠시 뒤 다시 시도하세요.");
  // 모델 제안은 규칙 스킬에 더하기만
  const suggested =
    opened && pr !== null
      ? await deps
          .suggest(
            git?.changed ?? [],
            planned.map((skill) => skill.name),
          )
          .catch(() => [])
      : [];
  const skills = [...ruled, ...suggested.map((skill) => ({ name: skill.name, reason: `모델 제안 · ${skill.reason}` }))];
  // 기다리는 동안 다른 리뷰로 바뀌지 않았을 때만 스킬을 고침
  suggested.length > 0 &&
    updatePlan(key, (current) =>
      current?.review && current.review.chat === opened?.id
        ? { ...current, review: { ...current.review, skills } }
        : current,
    );
  const previous = plan.review;
  const history =
    previous && previous.round > 0 && previous.target
      ? {
          rounds: previous.round,
          reviewedSha: previous.target,
          openImportant: openImportantOf(previous).map((finding) => finding.title),
        }
      : undefined;
  return opened
    ? {
        send: opened.commands.send,
        texts: [
          ...(pr !== null
            ? buildReviewRequests(
                { number: pr },
                skills.map((skill) => skill.name),
                history,
              )
            : []),
          findingsTexts(pr, deps.base ?? "main", git?.mergeBase ?? null, deps.root),
        ],
      }
    : null;
};

/**
 * 리뷰 시작 (계획표 [코드 리뷰]·Git 패널 [코드 리뷰]·⌥⌘R): 뒤에서 리뷰 채팅을 열고 스킬마다 한 턴, 마지막에 지적 목록
 * 원격이 없으면 기준 대비 변경을 직접 리뷰하는 한 턴
 */
export const startPlanReview = async (deps: PlanReviewDeps): Promise<void> => {
  const plan = readPlan(deps.key);
  const busy = reviewBusyOf(
    plan?.review ?? null,
    deps.scope.tabs.getState().ids,
    useReviewStarting.getState().keys.includes(deps.key),
  );
  busy && deps.showError("리뷰가 이미 준비 중이거나 도는 중이에요.");
  const prepared =
    isOpenPlan(plan) && !busy ? await whileStarting(deps.key, () => prepareReview(deps, plan), deps.showError) : null;
  // 차례로 보냄 (응답 중이면 대기열에 쌓임)
  prepared &&
    (await prepared.texts.reduce<Promise<void>>(
      (wait, text) => wait.then(() => prepared.send(text)),
      Promise.resolve(),
    ));
};

/**
 * 리뷰 스킬 더하기: 다음 리뷰부터 계획에, 리뷰가 도는 중이면 그 채팅에서 바로 한 번 더
 */
export const addReviewSkill = (
  scope: WorkspaceScope,
  key: string,
  root: string,
  pr: number | null,
  name: string,
): void => {
  // 저장 형식 상한(20개)을 넘지 않게 최근 것만
  updatePlan(
    key,
    (current) => current && { ...current, extraSkills: [...new Set([...current.extraSkills, name])].slice(-20) },
  );
  const review = readPlan(key)?.review ?? null;
  const chat = review?.state === "running" ? review.chat : null;
  const commands = chat && pr !== null ? useChatCommands.of(chatScopeFor(scope, chat)).getState().commands : null;
  commands &&
    updatePlan(key, (current) =>
      current?.review
        ? {
            ...current,
            review: {
              ...current.review,
              skills: [...current.review.skills, { name, reason: "직접 더함" }],
              pending: current.review.pending + 1,
            },
          }
        : current,
    );
  commands &&
    pr !== null &&
    void [...buildReviewRequests({ number: pr }, [name]), findingsTexts(pr, "main", null, root)].reduce<Promise<void>>(
      (wait, text) => wait.then(() => commands.send(text)),
      Promise.resolve(),
    );
};

// 고칠 것 보낼 곳: 새 채팅(단계에 붙임) 또는 이미 붙은 채팅 탭
export type FixTarget = { readonly step: StepId } | { readonly tab: string };

// 판정 기록: 보낸 때 · 채택한 지적 (같은 유형·문장은 한 번)
export const withFixesSent = (plan: Plan, now: number): Plan => {
  const adopted = adoptedOf(plan.review?.findings ?? []).filter(
    (item) => !plan.adopted.some((known) => known.kind === item.kind && known.title === item.title),
  );
  return plan.review
    ? { ...plan, review: { ...plan.review, sentAt: now }, adopted: [...plan.adopted, ...adopted].slice(-100) }
    : plan;
};

/**
 * [고칠 것 n개 보내기]: 기각 사유는 PR 댓글로, 고칠 것은 고른 채팅으로 (리뷰 채팅에는 보내지 않음)
 * @param target - 고칠 것이 없으면 null (판정만 마침)
 * @returns 보내지 못하면 false (연결 안 됨), 이미 보낸 판정이면 아무것도 하지 않고 true
 */
export const sendReviewFixes = async (
  scope: WorkspaceScope,
  key: string,
  client: WorkspaceClient,
  pr: number | null,
  target: FixTarget | null,
  showError: (message: string) => void,
): Promise<boolean> => {
  const review = readPlan(key)?.review ?? null;
  const fixes = fixesOf(review);
  // 먼저 보낸 것으로 기록 (판정이 잠겨 두 번 눌러도 채팅·PR 댓글이 하나), 못 보내면 판정으로 되돌림
  const first = review?.state === "done" && review.sentAt === null;
  first && updatePlan(key, (current) => current && withFixesSent(current, Date.now()));
  const sent = !first
    ? false
    : target && fixes.length > 0
      ? await sendCheckFix(scope, key, target, reviewFixMessage(fixes)).catch(() => false)
      : true;
  first &&
    !sent &&
    updatePlan(key, (current) =>
      current?.review ? { ...current, review: { ...current.review, sentAt: null } } : current,
    );
  const comment = sent && pr !== null ? dismissCommentOf(review?.findings ?? []) : null;
  comment &&
    void client
      .request("pr.comment", { number: pr ?? 0, body: comment })
      .then((result) => result.ok || showError(result.error.message));
  return sent || !first;
};

/**
 * 턴에 든 지적 목록 요청 수와 마지막 요청 뒤의 답 (응답 중에 보낸 요청은 앞 스킬 턴에 끼어들 수 있음)
 * @returns 요청이 없는 턴이면 null
 */
export const findingsAnswerOf = (
  turn: Pick<ChatTurn, "userText" | "items" | "blocks">,
): { readonly requests: number; readonly text: string } | null => {
  const requests = sentTextsOf(turn).filter((text) => text.startsWith(FINDINGS_TITLE)).length;
  const last = turn.items.findLastIndex((item) => item.kind === "message" && item.text.startsWith(FINDINGS_TITLE));
  return requests === 0 ? null : { requests, text: turnText({ ...turn, items: turn.items.slice(last + 1) }) };
};
