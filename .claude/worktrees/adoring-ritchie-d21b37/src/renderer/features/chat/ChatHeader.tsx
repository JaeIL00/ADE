import { RunStatus } from "./RunStatus.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { cn } from "../../lib/cn.mts";
import { useChatStore } from "../../stores/chat.mts";
import { useChatConfigStore } from "../../stores/chat-config.mts";
import { Icon } from "../../theme/icons.tsx";

type ChatHeaderProps = {
  // 대화 목록의 제목 (이름 변경 포함). 없으면 첫 프롬프트
  readonly title: string | null;
  readonly onNewChat?: (() => void) | undefined;
  readonly onShowSessions?: (() => void) | undefined;
};

/**
 * 대화 헤더 (DS 10.1, 디자인 개선 P1-4): 지금 어떤 대화인지 + 실행 상태 + 새 대화·대화 기록
 * 높이 32(--bar-md), 글자 시작선은 대화 패널 정렬선 A(--inset-panel)
 */
export const ChatHeader: React.FC<ChatHeaderProps> = ({ title, onNewChat, onShowSessions }) => {
  const firstPrompt = useChatStore(
    (state) => state.history?.firstPrompt ?? state.turns.find((turn) => turn.userText)?.userText ?? null,
  );
  const running = useChatStore((state) => state.running);
  const bypass = useChatConfigStore((state) => state.settings.permissionMode === "bypassPermissions");
  // 여러 줄 프롬프트는 첫 줄만
  const shown = title ?? firstPrompt?.split("\n")[0]?.trim() ?? null;
  return (
    <header data-component="ChatHeader" className="flex h-bar-md shrink-0 items-center gap-2 pr-4 pl-inset-panel">
      {running && <RunStatus />}
      <h2 className={cn("min-w-0 flex-1 truncate text-headline", shown ? "text-fg" : "text-fg-tertiary")}>
        {shown || "새 대화"}
      </h2>
      {/* 전체 허용 모드는 대화 내내 보이게 (CF-05) */}
      {bypass && (
        <span className="flex h-control-mini shrink-0 items-center gap-1 rounded-full bg-danger-subtle px-4 text-caption font-semibold text-danger">
          <Icon concept="bypassPermissions" size={12} />
          전체 허용 모드
        </span>
      )}
      {onShowSessions && (
        <IconButton icon="sessions" label="대화 기록" shortcut="view.sessions" onClick={onShowSessions} />
      )}
      {onNewChat && <IconButton icon="newChat" label="새 대화" shortcut="chat.new" onClick={onNewChat} />}
    </header>
  );
};
