import { Button } from "../../components/ui/Button.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { useEditorStore } from "../../stores/editor.mts";
import { endTurnReview, stepTurnReview, useTurnReview } from "../../stores/turn-review.mts";
import { Icon } from "../../theme/icons.tsx";

/**
 * 턴 변경 차례 검토 막대 (목업 14-04): 요약 카드에서 연 파일 위에 "이 턴의 변경 2 / 3" + 이전·다음
 * 50개를 바꾼 턴도 요약 카드로 돌아가 행을 하나씩 누르지 않고 이어 봄. 넘기면 보던 검토 탭은 닫아 탭이 쌓이지 않게(고친 탭은 둠)
 */
export const TurnReviewBar: React.FC<{ readonly path: string }> = ({ path }) => {
  const review = useTurnReview((state) => state.review);
  const editorApi = useEditorStore.useApi();
  const current = review?.paths[review.index];
  const step = (direction: 1 | -1): void => {
    const editor = editorApi.getState();
    const leaving = editor.tabs.find((tab) => tab.key === editor.active);
    const next = stepTurnReview(direction);
    next && leaving && !leaving.dirty && editor.dispatch({ type: "close", key: leaving.key });
  };
  return review && current === path ? (
    <div
      data-component="TurnReviewBar"
      role="toolbar"
      aria-label="이 턴의 변경 차례로 보기"
      className="flex h-bar-sm shrink-0 items-center gap-2 bg-surface-sunken px-inset-panel text-caption text-fg-secondary"
    >
      <Icon concept="diff" size={12} className="shrink-0" />
      <span className="min-w-0 flex-1 truncate numeric">
        이 턴의 변경 {review.index + 1} / {review.paths.length}
      </span>
      {/* 글자 버튼: 바로 아래 diff 도구 막대의 ↑↓(이전·다음 변경)와 같은 화살표로 겹쳐 보이지 않게 — 여기는 파일 단위 */}
      <Button size="sm" variant="plain" disabled={review.index === 0} onClick={() => step(-1)}>
        이전 파일
      </Button>
      <Button size="sm" variant="plain" disabled={review.index === review.paths.length - 1} onClick={() => step(1)}>
        다음 파일
      </Button>
      <IconButton icon="close" label="차례 보기 끝내기" onClick={endTurnReview} />
    </div>
  ) : null;
};
