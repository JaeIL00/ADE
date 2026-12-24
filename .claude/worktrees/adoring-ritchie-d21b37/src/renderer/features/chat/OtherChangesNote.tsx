import { useState } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { Icon } from "../../theme/icons.tsx";
import { otherChangesOf, useTurnChanges } from "./other-changes.mts";
import { useTurnActions } from "./turn-actions.mts";

const NO_CHANGES: readonly string[] = [];

/**
 * 이 턴 동안 명령 등으로 바뀐 파일 (목업 14-03): 변경 요약 카드 안 한 줄(standalone이면 카드 없이 단독)
 * 펼치면 경로 목록, 누르면 엶. "이 턴 되돌리기"는 편집·작성만 되돌리므로 대상이 아님을 같은 줄에
 */
export const OtherChangesNote: React.FC<{
  readonly turnId: string;
  readonly touched: readonly ProjectPath[];
  readonly standalone?: boolean;
}> = ({ turnId, touched, standalone = false }) => {
  const changed = useTurnChanges((state) => state.byTurn[turnId] ?? NO_CHANGES);
  const actions = useTurnActions();
  const [open, setOpen] = useState(false);
  const other = otherChangesOf(changed, touched);
  return other.length > 0 ? (
    <div
      data-component="OtherChangesNote"
      className={
        standalone ? "flex flex-col gap-1 rounded-lg border border-separator px-inset-card py-2" : "flex flex-col gap-1"
      }
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-control-sm items-center gap-1 self-start rounded-md text-caption text-fg-secondary hover:text-fg"
      >
        <Icon concept="expand" size={12} className={open ? "rotate-90" : ""} />
        {standalone
          ? `이 턴 동안 명령 등으로 바뀐 파일 ${other.length}개`
          : `그 밖에 명령 등으로 바뀐 파일 ${other.length}개`}
        <span className="text-fg-tertiary">· 되돌리기 대상 아님</span>
      </button>
      {open && (
        <ul className="flex flex-col pl-4">
          {other.map((path) => (
            <li key={path}>
              <button
                type="button"
                onClick={() => actions?.open(path as ProjectPath)}
                className="truncate rounded-xs font-mono text-caption text-fg-secondary hover:text-fg hover:underline"
              >
                {path}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  ) : null;
};
