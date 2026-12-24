import type { ProjectPath } from "#shared/domain/brand.mts";
import { useEditorStore } from "../../stores/editor.mts";
import { blameLabel } from "./blame-model.mts";

type BlameStatusItemProps = {
  readonly path: ProjectPath;
  // 줄 순서대로 작성자 (커밋 전 줄은 null)
  readonly authors: readonly (string | null)[];
};

/**
 * 상태 바 작성자 항목: 커서 줄을 마지막으로 커밋한 사람
 */
export const BlameStatusItem: React.FC<BlameStatusItemProps> = ({ path, authors }) => {
  const line = useEditorStore((state) => (state.cursor?.path === path ? state.cursor.line : null));
  const label = blameLabel(authors, line);
  return label === null ? null : (
    <span data-component="BlameStatusItem" className="max-w-(--blame-author-max) truncate">
      {label}
    </span>
  );
};
