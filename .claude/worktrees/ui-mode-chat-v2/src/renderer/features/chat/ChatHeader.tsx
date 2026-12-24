import { RunStatus } from "./RunStatus.tsx";
import { Badge } from "../../components/ui/Badge.tsx";
import { Button, buttonVariants } from "../../components/ui/Button.tsx";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "../../components/ui/Menu.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { cn } from "../../lib/cn.mts";
import { useChatStore } from "../../stores/chat.mts";
import { useChatConfigStore } from "../../stores/chat-config.mts";
import { Icon } from "../../theme/icons.tsx";
import { RsshChatBadge } from "../rssh/RsshLoginCard.tsx";

type ChatHeaderProps = {
  // 대화 목록의 제목 (이름 변경 포함). 없으면 첫 프롬프트
  readonly title: string | null;
  readonly onNewChat?: (() => void) | undefined;
  readonly onShowSessions?: (() => void) | undefined;
  // 지금 대화 전체로 새 작업 공간 분기 (설계 6.6, 대화가 있을 때만)
  readonly onFork?: (() => void) | undefined;
  // 대화 개요 열 (대화 오른쪽) 열기·닫기
  readonly overviewOpen?: boolean;
  // 개요 열의 id (aria-controls): 작업 공간마다 따로 그려져 있어 고정 id면 겹침
  readonly overviewId?: string;
  readonly onToggleOverview?: (() => void) | undefined;
  // 계획이 없을 때만 (목업 24-01): goal null = 빈 새 계획, 문자열 = 이 대화의 첫 요청으로 ("이 대화를 계획으로")
  readonly onCreatePlan?: ((goal: string | null) => void) | undefined;
};

/**
 * 대화 헤더 (DS 10.1, 디자인 개선 P1-4): 지금 어떤 대화인지 + 실행 상태 + 새 대화·대화 기록·대화 개요
 * 높이 32(--bar-md), 글자 시작선은 대화 패널 정렬선 A(--inset-panel)
 */
export const ChatHeader: React.FC<ChatHeaderProps> = ({
  title,
  onNewChat,
  onShowSessions,
  onFork,
  overviewOpen = false,
  overviewId,
  onToggleOverview,
  onCreatePlan,
}) => {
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
      {/* 리버스 SSH 대화의 대상 서버·연결 상태 (목업 19) */}
      <RsshChatBadge />
      {/* 전체 허용 모드는 대화 내내 보이게 (CF-05) */}
      {bypass && (
        <Badge tone="danger">
          <Icon concept="bypassPermissions" size={12} />
          전체 허용 모드
        </Badge>
      )}
      {onCreatePlan &&
        (firstPrompt ? (
          <Menu>
            <MenuTrigger className={cn(buttonVariants({ variant: "plain", size: "sm" }), "text-caption text-accent")}>
              <Icon concept="plan" size={12} />
              계획 만들기
            </MenuTrigger>
            <MenuContent align="end">
              <MenuItem onClick={() => onCreatePlan(firstPrompt)}>이 대화를 계획으로</MenuItem>
              <MenuItem onClick={() => onCreatePlan(null)}>새 목표로 만들기</MenuItem>
            </MenuContent>
          </Menu>
        ) : (
          <Button size="sm" variant="plain" className="text-caption text-accent" onClick={() => onCreatePlan(null)}>
            <Icon concept="plan" size={12} />
            계획 만들기
          </Button>
        ))}
      {onFork && firstPrompt && <IconButton icon="fork" label="새 작업 공간으로 분기" onClick={onFork} />}
      {onShowSessions && (
        <IconButton icon="sessions" label="대화 기록" shortcut="view.sessions" onClick={onShowSessions} />
      )}
      {onNewChat && <IconButton icon="newChat" label="새 대화" shortcut="chat.new" onClick={onNewChat} />}
      {/* 이 대화의 개요 (액티비티 바가 아니라 대화 곁: 범위가 대화 하나) — 맨 오른쪽, 열리는 열과 같은 쪽 */}
      {onToggleOverview && (
        <IconButton
          icon="overview"
          label="대화 개요"
          shortcut="view.overview"
          pressed={overviewOpen}
          {...(overviewId && overviewOpen ? { controls: overviewId } : {})}
          onClick={onToggleOverview}
        />
      )}
    </header>
  );
};
