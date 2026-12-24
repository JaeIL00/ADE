import { Button } from "../../components/ui/Button.tsx";
import { Icon } from "../../theme/icons.tsx";

/**
 * 보관한 대화를 연 동안 입력창 자리 (목업 10-06b): 읽기 전용 — 이어가면 보관함에 숨은 채 진행돼 목록 어디에도 없게 되므로
 * 보관 해제를 먼저 (원본 기록은 그대로, 해제하면 원래 날짜 묶음으로)
 */
export const ArchivedSessionBar: React.FC<{ readonly onUnarchive: () => void }> = ({ onUnarchive }) => (
  <div
    data-component="ArchivedSessionBar"
    role="status"
    className="flex flex-wrap items-center gap-3 rounded-composer border border-separator bg-surface-raised px-inset-card py-3 text-callout text-fg-secondary"
  >
    <Icon concept="archive" size={16} className="shrink-0 text-fg-tertiary" />
    <span className="min-w-0 flex-1">보관한 대화입니다. 이어가려면 보관을 해제하세요.</span>
    <Button variant="primary" onClick={onUnarchive}>
      보관 해제하고 이어가기
    </Button>
  </div>
);
