import { Button } from "../../components/ui/Button.tsx";
import { useChatStore } from "../../stores/chat.mts";
import { Icon } from "../../theme/icons.tsx";

type ExternalUpdateBannerProps = {
  // 이 대화를 기록에서 다시 불러옴 (이어가기와 같은 길)
  readonly onReload: (sessionId: string) => void;
};

/**
 * 바깥에서 이어진 대화 배너 (목업 10-12, DS 11.5 info): 같은 JSONL을 터미널 claude --resume과 공유하므로
 * 자동으로 다시 그리지 않고 알리기만 함 (읽던 위치를 지킴). 다음 전송은 먼저 다시 불러온 뒤 이어감
 */
export const ExternalUpdateBanner: React.FC<ExternalUpdateBannerProps> = ({ onReload }) => {
  const sessionId = useChatStore((state) =>
    state.externalUpdate ? (state.session?.id ?? state.resumed?.sessionId ?? null) : null,
  );
  return (
    sessionId && (
      <div
        data-component="ExternalUpdateBanner"
        role="status"
        className="flex min-h-bar-md shrink-0 items-center gap-2 bg-info-subtle px-inset-panel py-1 text-callout text-fg"
      >
        <Icon concept="info" className="text-info" />
        {/* 버튼은 문장 바로 뒤 (넓은 창에서 오른쪽 끝으로 밀면 문장과 동작 사이가 수백 px) */}
        <span className="min-w-0">이 대화가 앱 밖(터미널 등)에서 이어졌습니다. 다시 불러오면 새 메시지가 보입니다.</span>
        <Button variant="secondary" size="sm" onClick={() => onReload(sessionId)}>
          다시 불러오기
        </Button>
      </div>
    )
  );
};
