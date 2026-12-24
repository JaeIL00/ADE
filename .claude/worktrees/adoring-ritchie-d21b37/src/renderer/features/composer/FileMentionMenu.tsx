import { TriggerMenu } from "../../components/ui/TriggerMenu.tsx";

export const FILE_MENU_ID = "file-mention";

// 한 번에 보여줄 최대 개수
export const FILE_MENU_LIMIT = 30;

// 경로 → 파일명 · 폴더
const splitPath = (path: string): { readonly name: string; readonly dir: string } => {
  const index = path.lastIndexOf("/");
  return index < 0 ? { name: path, dir: "" } : { name: path.slice(index + 1), dir: path.slice(0, index) };
};

/**
 * @ 파일 멘션 메뉴 (UX 4): 파일명 / 폴더 경로 2줄, 일치 글자 강조
 */
export const FileMentionMenu: React.FC<{
  readonly paths: readonly string[];
  readonly query: string;
  readonly activeIndex: number;
  readonly onSelect: (path: string) => void;
  readonly onHover: (index: number) => void;
}> = ({ paths, query, activeIndex, onSelect, onHover }) => (
  <TriggerMenu
    id={FILE_MENU_ID}
    label="파일"
    query={query.split("/").at(-1) ?? query}
    activeIndex={activeIndex}
    items={paths.map((path) => {
      const { name, dir } = splitPath(path);
      return { id: path, label: name, description: dir || "프로젝트 루트" };
    })}
    onSelect={(index) => {
      const path = paths[index];
      path && onSelect(path);
    }}
    onHover={onHover}
  />
);
