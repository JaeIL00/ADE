import { useAppearanceStore } from "../../stores/appearance.mts";
import { cn } from "../../lib/cn.mts";
import { iconManifest, resolveIconId, type IconTarget } from "./file-icons.mts";

// 아이콘 ID → 에셋 URL (빌드 시 파일로 내보내고 쓰는 것만 로드)
const ICON_URLS = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("../../../../node_modules/material-icon-theme/icons/*.svg", {
      query: "?url",
      import: "default",
      eager: true,
    }),
  ).map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1, -".svg".length), url]),
);

// 현재 적용 중인 테마가 밝은지 (appearance의 data-theme 결정과 같은 규칙)
const useLightTheme = (): boolean =>
  useAppearanceStore((state) =>
    state.settings.theme === "system" ? !state.systemDark : state.settings.theme === "light",
  );

type FileIconProps = Omit<IconTarget, "light"> & {
  // 트리·검색 결과: 평소 흑백, 영역과 상호작용할 때만 컬러 (첨부 카드처럼 내용 자체인 곳은 항상 컬러)
  readonly quiet?: boolean;
  readonly className?: string;
};

/**
 * Material Icon Theme 파일·폴더 아이콘 (--tree-icon 18px, 24px 행)
 */
export const FileIcon: React.FC<FileIconProps> = ({ quiet = false, className, ...target }) => {
  const light = useLightTheme();
  const url =
    ICON_URLS[resolveIconId(iconManifest, { ...target, light })] ?? ICON_URLS[target.isDir ? "folder" : "file"];
  return (
    <img
      src={url}
      alt=""
      aria-hidden
      draggable={false}
      className={cn("size-tree-icon shrink-0", quiet && "file-icon-quiet", className)}
    />
  );
};
