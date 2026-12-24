import { Button } from "../../components/ui/Button.tsx";
import { useDiagnosticsStore } from "../../stores/diagnostics.mts";
import { Icon } from "../../theme/icons.tsx";
import { crashedNoteOf } from "./ts-model.mts";

/**
 * TS 서버 멈춤 배너 (목업 15-11): 에디터 위 danger — 원인 + 결과 + [다시 시작]
 * 문제 패널을 열지 않으면 밑줄이 더 이상 갱신되지 않는다는 걸 알 수 없었음. 닫기 없음: 다시 시작해야 풀리는 상태
 */
export const TsCrashedBanner: React.FC<{ readonly onRestart: () => void }> = ({ onRestart }) => {
  const status = useDiagnosticsStore((state) => state.status);
  return status.state === "crashed" ? (
    <div
      data-component="TsCrashedBanner"
      role="alert"
      className="flex min-h-bar-md shrink-0 items-center gap-2 bg-danger-subtle px-inset-panel py-1 text-callout text-fg"
    >
      <Icon concept="blocked" className="shrink-0 text-danger" />
      <span className="min-w-0 flex-1">{crashedNoteOf(status.message, "editor", null)}</span>
      <Button size="sm" variant="secondary" onClick={onRestart}>
        <Icon concept="restart" size={12} />
        다시 시작
      </Button>
    </div>
  ) : null;
};
