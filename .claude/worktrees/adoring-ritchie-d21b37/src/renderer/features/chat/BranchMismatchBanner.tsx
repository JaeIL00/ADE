import { useState } from "react";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { useChatStore } from "../../stores/chat.mts";
import { Icon } from "../../theme/icons.tsx";
import { branchMismatchNotice } from "../sessions/session-list-model.mts";

/**
 * 다른 브랜치에서 시작한 대화 배너 (목업 10-02, DS 11.5 warning): 이어서 연 대화가 지금 체크아웃과 다른 브랜치에서
 * 시작했으면 대화 위에 알림 — 자동 체크아웃하지 않고 사실만. 닫으면 이 대화에서는 다시 띄우지 않음
 */
export const BranchMismatchBanner: React.FC<{
  readonly startBranch: string | null | undefined;
  readonly currentBranch: string | null;
}> = ({ startBranch, currentBranch }) => {
  // 이어서 연(기록이 있는) 대화만: 새 대화는 지금 브랜치에서 시작함
  const sessionId = useChatStore((state) =>
    state.turns.length > 0 ? (state.session?.id ?? state.resumed?.sessionId ?? null) : null,
  );
  const [dismissed, setDismissed] = useState<string | null>(null);
  const notice = sessionId && dismissed !== sessionId ? branchMismatchNotice(startBranch, currentBranch) : null;
  return (
    notice && (
      <div
        data-component="BranchMismatchBanner"
        role="status"
        className="flex min-h-bar-md shrink-0 items-center gap-2 bg-warning-subtle px-inset-panel py-1 text-callout text-fg"
      >
        <Icon concept="git" className="shrink-0 text-warning" />
        <span className="min-w-0 flex-1">{notice}</span>
        <IconButton icon="close" label="브랜치 안내 닫기" onClick={() => setDismissed(sessionId)} />
      </div>
    )
  );
};
