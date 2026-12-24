import { Button } from "../../components/ui/Button.tsx";
import { InlineBanner } from "../../components/ui/InlineBanner.tsx";
import { useDiagnosticsStore } from "../../stores/diagnostics.mts";
import { Icon } from "../../theme/icons.tsx";
import { crashedNoteOf } from "./ts-model.mts";

type TsCrashedBannerProps = {
  readonly onRestart: () => void;
  // 멈추기 직전 서버 기록 (왜 멈췄는지)
  readonly onShowLog?: (() => void) | undefined;
};

/**
 * TS 서버 멈춤 배너 (목업 15-11): 에디터 위 danger — 원인 + 결과 + [로그 보기] [다시 시작]
 * 문제 패널을 열지 않으면 밑줄이 더 이상 갱신되지 않는다는 걸 알 수 없었음. 닫기 없음: 다시 시작해야 풀리는 상태
 */
export const TsCrashedBanner: React.FC<TsCrashedBannerProps> = ({ onRestart, onShowLog }) => {
  const status = useDiagnosticsStore((state) => state.status);
  return status.state === "crashed" ? (
    <InlineBanner data-component="TsCrashedBanner" role="alert" tone="danger" icon="blocked">
      <span className="min-w-0 flex-1">{crashedNoteOf(status.message, "editor", null)}</span>
      {onShowLog && (
        <Button size="sm" variant="plain" onClick={onShowLog}>
          로그 보기
        </Button>
      )}
      <Button size="sm" variant="secondary" onClick={onRestart}>
        <Icon concept="restart" size={12} />
        다시 시작
      </Button>
    </InlineBanner>
  ) : null;
};
