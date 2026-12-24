import type { ShipAction } from "#shared/domain/ship-status.mts";
import { usePlanReports } from "../../stores/plans.mts";
import { onChatEvent } from "../../ipc/main-events.mts";
import { buildFixChecksRequest } from "#shared/domain/ship-status.mts";
import { useEffect, useRef } from "react";
import { hasAdeBridge } from "../../lib/runtime.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { requestCommitFocus } from "../../stores/commit-focus.mts";
import { requestGitCommand } from "../../stores/git-command.mts";
import { useLayoutStore } from "../../stores/layout.mts";
import { type WorkspaceScope, useChatScope, useScope } from "../../stores/scope.mts";
import type { PullRequestInfo } from "#shared/domain/pr.mts";
import { MAX_ARCHIVE_SUMMARY } from "#shared/domain/workspace.mts";
import { useShipStatus } from "./use-ship-status.mts";

// Git 패널 열기 (이미 보이면 그대로 — 같은 액티비티를 다시 고르면 사이드 패널이 접힘)
export const openGitPanel = (scope: WorkspaceScope): void => {
  const { activity, collapsed, dispatch } = useLayoutStore.of(scope).getState();
  (activity !== "git" || collapsed.side) && dispatch({ type: "activity", activity: "git" });
};

type ShipStatusBridgeProps = {
  readonly client: WorkspaceClient;
  // 작업 공간의 기준 브랜치 (단일 작업이면 null)
  readonly base: string | null;
  readonly isWorkspace: boolean;
  // 대화로 요청 보내기 (검사 실패 고치기)
  readonly onSend: (text: string) => void;
  // ⌥⌘R PR 코드 리뷰 요청 (새 대화): 현재 브랜치 PR
  readonly onReviewPr?: (pr: PullRequestInfo) => void;
  // 기준 브랜치로 전환 (병합된 단일 작업): 실패하면 오류 문구
  readonly onSwitchBranch: (name: string) => Promise<string | null>;
  readonly onError: (message: string) => void;
  // 작업 공간 보관 (P2)
  // summary: 보관됨 목록에 남길 한 줄 (병합된 PR 제목)
  readonly onArchive?: (summary: string | undefined) => void;
};

/**
 * 작업 진행 상태 연결 (설계 4.9): 화면 없이 Main 보고·팔레트 "다음 할 일"·PR 리뷰 단축키만
 * 대화창에는 커밋·푸시·PR 줄을 그리지 않음 — 변경 사항 패널에서 다 보임
 */
export const ShipStatusBridge: React.FC<ShipStatusBridgeProps> = ({
  client,
  base,
  isWorkspace,
  onSend,
  onReviewPr,
  onSwitchBranch,
  onError,
  onArchive,
}) => {
  const scope = useScope();
  // 메뉴 명령은 보이는 대화 탭의 것만 (탭마다 이 막대가 있어 한 번만 실행되게)
  const chatScope = useChatScope();
  const { view, report } = useShipStatus(client, base, isWorkspace);
  const plan = usePlanReports((state) => state[scope.id] ?? null);
  // 레일 hover 카드·개요·겹침용으로 Main에 보고 (바뀔 때만, Main이 같은 값은 버림)
  const reportKey = JSON.stringify(report && { ...report, plan });
  useEffect(() => {
    const value = reportKey === "null" ? null : (JSON.parse(reportKey) as typeof report);
    value && hasAdeBridge() && void window.ade.invoke("workspaces.reportShip", { ship: value, workspaceId: scope.id });
  }, [reportKey, scope]);
  const pr = view?.input.pr ?? null;
  const run: { readonly [K in ShipAction["kind"]]: (action: Extract<ShipAction, { kind: K }>) => void } = {
    // 지금 턴 요약의 [커밋…]과 같은 길 + AI 메시지 생성
    commit: () => (openGitPanel(scope), requestCommitFocus(true)),
    push: () => (openGitPanel(scope), requestGitCommand("push")),
    createPr: () => (openGitPanel(scope), requestGitCommand("pr")),
    viewPr: () => openGitPanel(scope),
    fixChecks: (action) => pr && onSend(buildFixChecksRequest(pr, action.failedNames)),
    archive: () => onArchive?.(pr ? `PR #${pr.number} · ${pr.title}`.slice(0, MAX_ARCHIVE_SUMMARY) : undefined),
    switchToBase: (action) => void onSwitchBranch(action.base).then((error) => error && onError(error)),
  };
  const onAction = (action: ShipAction): void => (run[action.kind] as (value: ShipAction) => void)(action);
  // 팔레트 "다음 할 일": 지금 차례 동작 (지금 차례가 없으면 Git 패널), 들어간 작업 공간만
  const next = view?.status.next ?? null;
  const latest = useRef({ next, onAction, pr, onReviewPr, onError });
  useEffect(() => {
    latest.current = { next, onAction, pr, onReviewPr, onError };
  });
  useEffect(
    () =>
      hasAdeBridge()
        ? onChatEvent(chatScope, (event) => {
            const { next: action, onAction: act } = latest.current;
            event.type === "menu.command" &&
              event.command === "ship.next" &&
              (action ? act(action) : openGitPanel(scope));
            // 열린 PR만 (Git 패널 [코드 리뷰]와 같은 조건), 없으면 Git 패널에서 만들 수 있게 열고 알림
            const review = event.type === "menu.command" && event.command === "git.reviewPr";
            const { pr: current, onReviewPr: requestReview, onError: fail } = latest.current;
            const open = current && (current.state === "open" || current.state === "draft") ? current : null;
            review && open && requestReview?.(open);
            review && !open && openGitPanel(scope);
            review && !open && fail("이 브랜치에 열린 PR이 없습니다. PR을 만든 뒤 리뷰를 요청하세요.");
          })
        : undefined,
    [scope, chatScope],
  );
  return null;
};
