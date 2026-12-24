import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { type GitMarkBy, commitMarkBy, newCommitsOf } from "#shared/domain/git-marks.mts";
import type { GitLogEntry } from "#shared/domain/git.mts";
import type { PrLookup } from "#shared/domain/pr.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { type WorkspaceClient, useCachedGitStatus, useGitLog } from "../../queries/fs.mts";
import { queryKeys } from "../../queries/workspace-events.mts";
import { useChatStore } from "../../stores/chat.mts";
import { type WorkspaceScope, chatOf, rootOf, useScope } from "../../stores/scope.mts";
import { loadGitMarks, observeBranch, observePr, recordGitMark, useGitMarksStore } from "../../stores/git-marks.mts";
import { detectPr, detectPush, pushMarkBy } from "./git-mark-detect.mts";

/**
 * 표식을 받을 대화 탭: 응답 중인 탭(숨겼어도) 우선, 없으면 보이는 탭 — Claude가 커밋한 탭에 남게
 * shortcut: 응답이 끝난 뒤 알게 된 PR은 보이는 탭으로 감, 숨긴 탭에서 만든 PR이 엉뚱한 탭에 붙는 일이 잦으면 탭별 마지막 응답 시각을 기록
 */
export const actingChat = (scope: WorkspaceScope): WorkspaceScope =>
  [...rootOf(scope).chats.values()].find((chat) => useChatStore.of(chat).getState().running) ?? chatOf(scope);

// 그 대화 탭의 마지막 턴 번호 (숨긴 앞 턴 포함, 턴 전이면 -1)
const lastTurnIndex = (chat: WorkspaceScope): number => {
  const { turns, history } = useChatStore.of(chat).getState();
  return (history?.before ?? 0) + turns.length - 1;
};

// 그 대화 탭의 세션 id (대화 전이면 null)
const sessionIdOf = (chat: WorkspaceScope): string | null => {
  const { session, history } = useChatStore.of(chat).getState();
  return session?.id ?? history?.sessionId ?? null;
};

// 응답이 끝난 뒤 이 시간 안에 알게 된 PR은 Claude가 만든 것으로
const PR_BY_CLAUDE_MS = 120_000;

const running = (chat: WorkspaceScope): boolean => useChatStore.of(chat).getState().running;

// 커밋 하나 → 표식 (변경 파일 수는 조회해서)
const recordCommit = async (
  client: WorkspaceClient,
  commit: GitLogEntry,
  by: GitMarkBy,
  scope: WorkspaceScope,
  chat: WorkspaceScope,
): Promise<void> => {
  const files = await client.request("git.commitFiles", { hash: commit.hash });
  recordGitMark(
    {
      kind: "commit",
      ref: commit.hash,
      title: commit.subject,
      detail: files.ok ? `파일 ${files.value.length}` : null,
      by,
      at: Date.now(),
      afterTurn: lastTurnIndex(chat),
    },
    scope,
    sessionIdOf(chat),
  );
};

/**
 * 대화 타임라인 Git 표식 기록 (설계 4.9): 누가 했든 HEAD·upstream·PR 상태 변화로 감지
 * 앱 Git 패널(나) · 응답 중 Bash(Claude) · 그 밖(터미널)을 같은 길로
 */
export const useGitMarkRecorder = (client: WorkspaceClient): void => {
  const scope = useScope();
  const gitMarksApi = useGitMarksStore.useApi();
  const sessionId = useChatStore((state) => state.session?.id ?? state.history?.sessionId ?? null);
  // 대화를 바꾸면 저장된 표식을 불러옴
  useEffect(() => {
    loadGitMarks(sessionId, [], scope);
    sessionId &&
      hasAdeBridge() &&
      void window.ade.invoke("sessions.meta", {}).then((result) => {
        const marks = result.ok ? (result.value[sessionId]?.gitMarks ?? []) : [];
        gitMarksApi.getState().sessionId === sessionId && marks.length > 0 && loadGitMarks(sessionId, marks, scope);
      });
  }, [sessionId, scope, gitMarksApi]);

  // 새 커밋: 이전 HEAD가 최근 목록에 있을 때만 (브랜치 전환·리셋·amend는 새 커밋이 아님)
  const log = useGitLog(client, true);
  const previousHead = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const head = log[0]?.hash ?? null;
    const previous = previousHead.current;
    previousHead.current = head;
    const appCommits = gitMarksApi.getState().appCommits;
    const chat = actingChat(scope);
    previous !== undefined &&
      previous !== null &&
      head !== previous &&
      log.some((entry) => entry.hash === previous) &&
      newCommitsOf(previous, log).forEach(
        (commit) =>
          void recordCommit(
            client,
            commit,
            commitMarkBy(
              appCommits.some((hash) => commit.hash.startsWith(hash)),
              running(chat),
            ),
            scope,
            chat,
          ),
      );
  }, [client, log, scope, gitMarksApi]);

  // 푸시: 안 올린 커밋이 0이 되거나 브랜치를 게시함
  const branch = useCachedGitStatus().data?.branch ?? null;
  useEffect(() => {
    const previous = observeBranch(branch, scope);
    const pushed = branch ? detectPush(previous, branch) : null;
    const chat = actingChat(scope);
    pushed &&
      recordGitMark(
        {
          kind: "push",
          ref: pushed.target,
          title: "",
          detail: pushed.commits > 0 ? `커밋 ${pushed.commits}` : null,
          by: pushMarkBy(gitMarksApi.getState().appPushAt, Date.now(), running(chat)),
          at: Date.now(),
          afterTurn: lastTurnIndex(chat),
        },
        scope,
        sessionIdOf(chat),
      );
  }, [branch, scope, gitMarksApi]);

  // PR은 응답이 끝난 뒤 조회로 알게 되는 일이 많아, 최근까지 응답 중이었으면 Claude가 만든 것으로
  const chatRunning = useChatStore((state) => state.running);
  const lastRunningAt = useRef(0);
  useEffect(() => {
    lastRunningAt.current = Date.now();
  }, [chatRunning]);

  // PR 열림·병합: 진행 줄이 조회해 둔 값을 읽기만
  const lookup = useQuery<PrLookup>({ queryKey: queryKeys.prLookup, enabled: false }).data;
  const head = branch?.detached ? null : (branch?.head ?? null);
  useEffect(() => {
    const pr = lookup?.status === "found" ? lookup.pr : lookup?.status === "none" ? null : undefined;
    const next = head !== null && pr !== undefined ? { head, pr } : null;
    const previous = observePr(next, scope);
    const detected = next ? detectPr(previous, next) : null;
    const chat = actingChat(scope);
    detected &&
      pr &&
      recordGitMark(
        {
          kind: detected.kind,
          ref: String(detected.number),
          title: pr.title,
          detail: null,
          by:
            detected.kind === "pr-merged"
              ? "remote"
              : running(chat) || Date.now() - lastRunningAt.current < PR_BY_CLAUDE_MS
                ? "claude"
                : "terminal",
          at: Date.now(),
          afterTurn: lastTurnIndex(chat),
        },
        scope,
        sessionIdOf(chat),
      );
  }, [head, lookup, scope]);
};
