import { Button } from "../../components/ui/Button.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { Segmented } from "../../components/ui/Segmented.tsx";
import { Icon } from "../../theme/icons.tsx";
import { type ChangePosition, changePositionLabel, changePositionText } from "./diff-state.mts";

export type DiffLayout = "split" | "inline";

type DiffToolbarProps = {
  readonly label: string;
  // 머리가 줄임말일 때 전체 문장 (충돌 비교)
  readonly labelTitle?: string | undefined;
  readonly layout: DiffLayout;
  readonly onLayoutChange: (layout: DiffLayout) => void;
  // 삭제된 파일은 열 수 없어 버튼을 숨김
  readonly onOpenFile: (() => void) | null;
  // 이전·다음 변경으로 이동
  readonly onNavigate: (target: "previous" | "next") => void;
  // 커서가 든 변경 순번·전체 수 (목업 04-10 변경 이동 캡슐). 계산 전·변경 없음이면 total 0
  readonly position: ChangePosition;
  // 파일 단위 stage (목업 08): 작업 트리 비교면 "파일 stage", stage 비교면 "stage 취소". 커밋·충돌 비교는 null
  readonly stage: { readonly staged: boolean; readonly busy: boolean; readonly onClick: () => void } | null;
  // 비교할 내용 없음 (stage에도 작업 트리에도 없는 파일, MK)
  readonly empty?: boolean;
  // 외부 수정 충돌 비교 (목업 04-05): 비교한 그 자리에서 결정 — 파일 탭 배너로 돌아가지 않게
  readonly resolve?: { readonly onReload: () => void; readonly onKeep: () => void } | null;
};

const LAYOUT_OPTIONS = [
  { value: "split", label: "좌우" },
  { value: "inline", label: "인라인" },
] as const;

// diff 탭 상단 도구 막대 (GT-03·목업 08): 비교 대상 · 좌우/인라인 · 이전/다음 변경 · 파일 열기 · 파일 stage
// 검토 → stage가 이 탭 안에서 끝나게 (Git 패널로 옮겨 가 같은 파일을 다시 찾지 않음)
export const DiffToolbar: React.FC<DiffToolbarProps> = ({
  label,
  labelTitle,
  layout,
  onLayoutChange,
  onOpenFile,
  onNavigate,
  position,
  stage,
  empty = false,
  resolve = null,
}) => (
  <div
    data-component="DiffToolbar"
    // 활성 탭에서 이어지는 콘텐츠의 일부: 아래 선 없음 (DS 6.2)
    className="flex h-bar-md shrink-0 items-center gap-2 px-inset-panel text-caption text-fg-secondary"
  >
    <span title={labelTitle ?? label} className="min-w-0 flex-1 truncate">
      {label}
    </span>
    {/* 비교할 내용이 없으면 보기 방식·변경 이동도 없음 (누를 것이 없는 버튼을 남기지 않음) */}
    {!empty && (
      <>
        <Segmented label="diff 보기 방식" value={layout} onValueChange={onLayoutChange} options={LAYOUT_OPTIONS} />
        {/* 변경 이동 캡슐 (목업 04-10): ↑ · "2 / 4" · ↓ — 몇 개 중 어디인지 알아야 끝에서 처음으로 돌아간 것도 보임 */}
        <div data-component="DiffNavigator" role="group" aria-label="변경 이동" className="flex items-center">
          <IconButton
            icon="findPrevious"
            label="이전 변경"
            disabled={position.total === 0}
            onClick={() => onNavigate("previous")}
          />
          {position.total > 0 && (
            <span
              role="status"
              aria-label={changePositionLabel(position)}
              className="min-w-(--diff-count-w) text-center text-caption text-fg-secondary numeric"
            >
              {changePositionText(position)}
            </span>
          )}
          <IconButton
            icon="findNext"
            label="다음 변경"
            disabled={position.total === 0}
            onClick={() => onNavigate("next")}
          />
        </div>
      </>
    )}
    {onOpenFile && (
      <Button size="sm" variant="plain" onClick={onOpenFile}>
        파일 열기
      </Button>
    )}
    {resolve && (
      <>
        <Button
          size="sm"
          variant="plain"
          title="저장하지 않은 내 변경을 버리고 바뀐 내용(디스크)으로"
          onClick={resolve.onReload}
        >
          디스크 버전 사용
        </Button>
        <Button
          size="sm"
          variant="primary"
          title="내 변경을 남기고, 저장하면 디스크 내용을 덮어씀"
          onClick={resolve.onKeep}
        >
          내 변경 유지
        </Button>
      </>
    )}
    {stage && (
      <Button
        size="sm"
        variant={stage.staged ? "secondary" : "primary"}
        loading={stage.busy}
        disabled={stage.busy}
        onClick={stage.onClick}
      >
        {!stage.busy && <Icon concept={stage.staged ? "unstage" : "stage"} size={12} />}
        {stage.staged ? "stage 취소" : "파일 stage"}
      </Button>
    )}
  </div>
);
