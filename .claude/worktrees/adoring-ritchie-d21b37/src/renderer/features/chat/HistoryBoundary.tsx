import { Button } from "../../components/ui/Button.tsx";
import { LOAD_STEP } from "./history-window.mts";

// 경계 행 Props: before는 창 앞(이전 대화), after는 과거 보기 중 창 뒤(최신 대화)
type HistoryBoundaryProps = {
  readonly side: "before" | "after";
  readonly count: number;
  readonly loading: boolean;
  // before: 이전 턴 불러오기, after: 최신 창으로
  readonly onLoad: () => void;
  readonly onOpenList: () => void;
};

/**
 * 숨긴 턴 경계 (긴 대화 숨김): 숨긴 턴 수와 불러오기·프롬프트 목록
 * 막다른 길이 되지 않게 숨긴 기록에 닿는 경로를 항상 둠
 */
export const HistoryBoundary: React.FC<HistoryBoundaryProps> = ({ side, count, loading, onLoad, onOpenList }) => (
  <div
    data-component="HistoryBoundary"
    data-side={side}
    className="flex flex-col items-center gap-stack-sm py-stack-md text-caption text-fg-tertiary"
  >
    <div className="flex w-full items-center gap-2">
      <span className="h-px flex-1 bg-separator" />
      {side === "before"
        ? `이전 대화 ${count}턴 더 있음`
        : count > 0
          ? `이후 대화 ${count}턴 더 있음`
          : "지난 대화를 보는 중"}
      <span className="h-px flex-1 bg-separator" />
    </div>
    <div className="flex items-center gap-stack-sm">
      <Button size="sm" loading={loading} onClick={onLoad}>
        {side === "before" ? `이전 ${Math.min(count, LOAD_STEP)}턴 보기` : "최신 대화로"}
      </Button>
      <Button size="sm" variant="plain" onClick={onOpenList}>
        프롬프트 목록
      </Button>
    </div>
  </div>
);
