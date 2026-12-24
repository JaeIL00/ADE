import { useQueryClient } from "@tanstack/react-query";
import { createElement, useMemo, useState } from "react";
import type { Plan } from "#shared/domain/plan.mts";
import type { PullRequestInfo } from "#shared/domain/pr.mts";
import { type WorkspaceClient, useTaskGitState } from "../../queries/fs.mts";
import { queryKeys } from "../../queries/workspace-events.mts";
import { planKeyOf, updatePlan } from "../../stores/plans.mts";
import { useRepoSettings } from "../../stores/repo-settings.mts";
import { reviewRecordKeyOf, useReviewRecord } from "../../stores/review-records.mts";
import { MergeSheet } from "../task/MergeSheet.tsx";
import { merge as mergeWorkspace } from "../workspaces/workspace-actions.mts";
import { mergeGateFor } from "./merge-input.mts";
import { recordMerge } from "./plan-close.mts";

type Viewed = { readonly tree: string; readonly paths: string[] };

/**
 * 병합 시트 (목업 24-12): 계획표 PR·병합 행과 Git 패널 병합 전 점검 카드가 같은 시트를 엶
 * @param plan - 열린 계획 (없으면 PR 기록·PR 체크로 판정)
 * @param pr - 지금 브랜치의 열린 PR (없으면 작업 공간 병합)
 * @param workspaceId - 워크트리 작업 공간 id (저장소 폴더면 null: 작업 공간 병합 없음, 계획은 손으로만 닫음)
 * @param onOpenDiff - 고위험 파일 변경 보기 (mergeBase가 있으면 기준 대비)
 * @returns available: 병합할 길이 있는지 (PR 또는 작업 공간 병합)
 */
export const useMergeSheet = (input: {
  readonly client: WorkspaceClient;
  readonly root: string;
  readonly branch: string | null;
  readonly base: string | null;
  readonly plan: Plan | null;
  readonly pr: PullRequestInfo | null;
  readonly unpushed: number;
  readonly workspaceId: string | null;
  readonly onOpenDiff: (path: string, mergeBase: string | null) => void;
  readonly showError: (message: string) => void;
}): { readonly available: boolean; readonly open: () => void; readonly sheet: React.ReactNode } => {
  const { client, root, branch, base, plan, pr, unpushed, workspaceId, onOpenDiff, showError } = input;
  const queryClient = useQueryClient();
  const [opened, setOpened] = useState(false);
  // 계획이 없을 때 이 창에서 연 고위험 파일 (계획이 있으면 계획에 남김)
  const [viewed, setViewed] = useState<Viewed | null>(null);
  const record = useReviewRecord(pr ? reviewRecordKeyOf(root, pr.number) : null);
  const mergeMode = useRepoSettings((state) => state.settings.mergeMode);
  // 시트를 열 때만 작업 트리를 읽음 (파일이 바뀔 때마다 git을 부르므로)
  const { facts } = useTaskGitState(client, base, opened);
  const available = branch !== null && (pr !== null || workspaceId !== null);
  const gate = useMemo(
    () => (facts ? mergeGateFor({ plan, record, pr, facts, unpushed, viewed }) : null),
    [facts, plan, record, pr, unpushed, viewed],
  );

  const openDiff = (path: string): void => {
    const tree = facts?.tree ?? null;
    onOpenDiff(path, facts?.mergeBase ?? null);
    const add = (known: Viewed | null): Viewed | null =>
      tree ? { tree, paths: [...new Set([...(known?.tree === tree ? known.paths : []), path])] } : known;
    plan && branch
      ? updatePlan(planKeyOf(root, branch), (current) => current && { ...current, viewed: add(current.viewed) })
      : setViewed(add);
  };

  // PR은 지금 HEAD가 PR 끝일 때만 병합, 사유는 PR 댓글로. PR이 없으면 작업 공간 병합
  const merge = async (reason: string | null): Promise<boolean> => {
    const commented =
      pr && reason
        ? await client.request("pr.comment", { number: pr.number, body: `ADE 병합 우회 사유: ${reason}` })
        : null;
    commented && !commented.ok && showError(commented.error.message);
    const merged = pr ? await client.request("pr.merge", { number: pr.number, method: mergeMode }) : null;
    merged && !merged.ok && showError(merged.error.message);
    // PR도 작업 공간 병합도 없음 (원격 없는 저장소 폴더): 할 수 있는 길을 알림
    !pr &&
      workspaceId === null &&
      showError("여기서는 병합할 수 없어요. 원격에 올려 PR을 만들거나 Git으로 병합하세요.");
    const done = pr ? merged?.ok === true : workspaceId !== null ? await mergeWorkspace(workspaceId) : false;
    done &&
      branch &&
      recordMerge({
        root,
        branch,
        pr,
        base,
        head: facts?.head ?? null,
        bypass: reason,
        worktree: workspaceId !== null,
      });
    done && void queryClient.invalidateQueries({ queryKey: queryKeys.prLookup });
    return done;
  };

  const sheet =
    gate && available
      ? createElement(MergeSheet, {
          open: opened,
          onOpenChange: setOpened,
          title: pr ? `PR #${pr.number} 병합` : "작업 공간 병합",
          target: `${branch ?? ""} → ${base ?? "기준 브랜치 모름"}`,
          gate,
          onOpenDiff: openDiff,
          onMerge: merge,
        })
      : null;
  return { available, open: () => setOpened(true), sheet };
};
