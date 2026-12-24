import type { MergeCheck } from "#shared/domain/review-record.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Icon } from "../../theme/icons.tsx";

type MergeCheckCardProps = {
  readonly check: MergeCheck;
  // 코드 리뷰 요청 (PR 카드의 [코드 리뷰]와 같음)
  readonly onReview?: (() => void) | undefined;
  // 로컬 검증 실행 (Host가 직접, CI 없는 PR)
  readonly onLocalCheck?: (() => void) | undefined;
  // 검사를 돌리는 중 (버튼을 막음)
  readonly localCheckRunning?: boolean;
  // ADE 병합 시트 열기 (계획표 PR·병합 행과 같은 시트, 목업 24-12)
  readonly onMerge?: (() => void) | undefined;
};

/**
 * 병합 전 점검 (CR-06, 목업 20-10~14): 열린·초안 PR 아래, 막지 않고 경고만 (결정 D2). [병합…]은 사실 기반 차단이 있는 병합 시트로
 */
export const MergeCheckCard: React.FC<MergeCheckCardProps> = ({
  check,
  onReview,
  onLocalCheck,
  localCheckRunning = false,
  onMerge,
}) => (
  <div
    data-component="MergeCheckCard"
    data-warnings={check.warnings}
    className={`mt-stack-xs flex flex-col gap-1 rounded-lg p-inset-card text-caption ${
      check.warnings > 0 ? "bg-warning-subtle" : "border border-separator"
    }`}
  >
    <div className="flex items-center gap-2 text-callout text-fg">
      <Icon
        concept={check.warnings > 0 ? "warning" : "resultSuccess"}
        size={12}
        className={`shrink-0 ${check.warnings > 0 ? "text-warning" : "text-success"}`}
      />
      <span className="min-w-0 flex-1 truncate numeric">{check.title}</span>
      {check.link && onReview && (
        <button type="button" onClick={onReview} className="shrink-0 text-accent hover:underline">
          {check.link === "review" ? "코드 리뷰" : "다시 리뷰"}
        </button>
      )}
    </div>
    {check.rows.map((row) => (
      <p
        key={row.text}
        data-warn={row.warn || undefined}
        className={`flex items-center gap-2 pl-5 numeric ${row.warn ? "text-warning" : "text-fg-secondary"}`}
      >
        <Icon concept={row.warn ? "warning" : "resultSuccess"} size={12} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">{row.text}</span>
        {row.action === "localCheck" && onLocalCheck && (
          <button
            type="button"
            disabled={localCheckRunning}
            onClick={onLocalCheck}
            className="shrink-0 text-accent hover:underline disabled:text-fg-tertiary disabled:no-underline"
          >
            {localCheckRunning ? "실행 중" : "로컬 검증"}
          </button>
        )}
      </p>
    ))}
    {onMerge && (
      <div className="flex justify-end">
        <Button size="sm" variant="secondary" onClick={onMerge}>
          병합…
        </Button>
      </div>
    )}
  </div>
);
