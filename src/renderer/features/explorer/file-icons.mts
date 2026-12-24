import manifest from "material-icon-theme/dist/material-icons.json";

// Material Icon Theme 매니페스트 중 이름 매핑 부분
type NameMap = Readonly<Record<string, string>>;

export type IconManifest = {
  readonly fileNames: NameMap;
  readonly fileExtensions: NameMap;
  readonly folderNames: NameMap;
  readonly folderNamesExpanded: NameMap;
  readonly light?: {
    readonly fileNames?: NameMap;
    readonly fileExtensions?: NameMap;
    readonly folderNames?: NameMap;
    readonly folderNamesExpanded?: NameMap;
  };
  readonly file: string;
  readonly folder: string;
  readonly folderExpanded: string;
};

export type IconTarget = {
  readonly name: string;
  readonly isDir: boolean;
  readonly expanded: boolean;
  readonly light: boolean;
};

// "a.test.mts" → ["test.mts", "mts"]: 긴 확장자부터 (VS Code와 같은 우선순위)
const extensionsOf = (name: string): readonly string[] =>
  name
    .split(".")
    .slice(1)
    .map((_, index, parts) => parts.slice(index).join("."))
    .filter((ext) => ext !== "");

// 밝은 테마 전용 변형이 있으면 그것을, 없으면 기본 매핑
const lookup = (base: NameMap, light: NameMap | undefined, key: string, useLight: boolean): string | undefined =>
  (useLight ? light?.[key] : undefined) ?? base[key];

/**
 * 파일·폴더 이름 → 아이콘 ID (순수 함수)
 * @returns 매니페스트 iconDefinitions 키 (예: "typescript", "folder-src-open")
 */
export const resolveIconId = (source: IconManifest, { name, isDir, expanded, light }: IconTarget): string => {
  const key = name.toLowerCase();
  const tone = light ? source.light : undefined;
  return isDir
    ? expanded
      ? (lookup(source.folderNamesExpanded, tone?.folderNamesExpanded, key, light) ?? source.folderExpanded)
      : (lookup(source.folderNames, tone?.folderNames, key, light) ?? source.folder)
    : (lookup(source.fileNames, tone?.fileNames, key, light) ??
        extensionsOf(key)
          .map((ext) => lookup(source.fileExtensions, tone?.fileExtensions, ext, light))
          .find((id) => id !== undefined) ??
        source.file);
};

// 앱에 번들된 매니페스트
export const iconManifest: IconManifest = manifest;
