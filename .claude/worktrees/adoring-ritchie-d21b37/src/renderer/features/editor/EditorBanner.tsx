import { Button } from "../../components/ui/Button.tsx";
import type { EditorConflict } from "../../stores/editor.mts";
import { Icon } from "../../theme/icons.tsx";

type EditorBannerProps = {
  readonly conflict: EditorConflict;
  readonly onReload: () => void;
  readonly onKeep: () => void;
  // 고르기 전에 무엇이 다른지 보기 (삭제면 비교할 내용 없음)
  readonly onCompare: () => void;
  // 바꾼 쪽이 Claude인지 (ADE에서 "다른 곳"은 대개 Claude)
  readonly byClaude: boolean;
};

/**
 * 외부 변경 충돌 배너 (DS 11.5, ED-03): bar-md 이상, warning-subtle, 동작 2개
 */
export const EditorBanner: React.FC<EditorBannerProps> = ({ conflict, onReload, onKeep, onCompare, byClaude }) => {
  const deleted = "deleted" in conflict;
  const happened = deleted
    ? byClaude
      ? "Claude가 이 파일을 삭제했습니다."
      : "다른 곳에서 이 파일이 삭제되었습니다."
    : byClaude
      ? "Claude가 이 파일을 수정했습니다."
      : "다른 곳에서 이 파일이 수정되었습니다.";
  return (
    <div
      data-component="EditorBanner"
      role="alert"
      className="flex min-h-bar-md shrink-0 items-center gap-2 bg-warning-subtle px-inset-panel py-1 text-callout text-fg"
    >
      <Icon concept="warning" className="text-warning" />
      <span className="flex-1">
        {/* 누가 바꿨는지 + 각 선택의 결과 (어느 쪽을 골라도 한쪽 변경이 사라짐) */}
        {happened}{" "}
        {deleted
          ? "내 변경을 유지하면 저장할 때 다시 만듭니다."
          : `다시 불러오면 저장하지 않은 내 변경이 사라지고, 내 변경을 유지하면 저장할 때 ${byClaude ? "Claude의" : "바뀐"} 내용을 덮어씁니다.`}
      </span>
      {!deleted && (
        <Button variant="plain" size="sm" onClick={onCompare}>
          비교
        </Button>
      )}
      <Button variant="plain" size="sm" onClick={onReload}>
        {deleted ? "탭 닫기" : "다시 불러오기"}
      </Button>
      <Button variant="plain" size="sm" onClick={onKeep}>
        내 변경 유지
      </Button>
    </div>
  );
};

/**
 * 저장 실패 배너 (목업 04 "배너 / 저장 실패", DS 11.5): 그 파일 위에 원인 + 다시 시도. 변경은 그대로 남음
 */
export const SaveErrorBanner: React.FC<{ readonly message: string; readonly onRetry: () => void }> = ({
  message,
  onRetry,
}) => (
  <div
    data-component="SaveErrorBanner"
    role="alert"
    className="flex min-h-bar-md shrink-0 items-center gap-2 bg-danger-subtle px-inset-panel py-1 text-callout text-fg"
  >
    {/* 실패는 octagon-alert (DS 9.4 "오류·차단") — 경고 삼각형에 빨간색만 칠하면 경고와 섞임 */}
    <Icon concept="blocked" className="text-danger" />
    <span className="flex-1">{message}</span>
    <Button variant="plain" size="sm" onClick={onRetry}>
      다시 시도
    </Button>
  </div>
);

/**
 * 승인 대기 배너 (목업 06-01): 열린 파일을 Claude가 바꾸려고 승인을 기다리면 에디터 위에 알림 + 승인 카드로 이동
 * 디스크에는 아직 쓰지 않았으므로 지금 고치면 승인 뒤 덮일 수 있음을 편집 전에 알 수 있게
 */
export const PendingApprovalBanner: React.FC<{ readonly message: string; readonly onShow: () => void }> = ({
  message,
  onShow,
}) => (
  <div
    data-component="PendingApprovalBanner"
    role="status"
    className="flex min-h-bar-md shrink-0 items-center gap-2 bg-warning-subtle px-inset-panel py-1 text-callout text-fg"
  >
    <Icon concept="approvalNeeded" className="text-warning" />
    <span className="flex-1">{message}</span>
    <Button variant="plain" size="sm" onClick={onShow}>
      채팅에서 보기
    </Button>
  </div>
);
