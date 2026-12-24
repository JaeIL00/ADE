// 로컬 이미지 미리보기 (ED-04, ARCH 4.4): Main의 ade-file:// 프로토콜이 열린 프로젝트 안 이미지만 제공

export const FILE_SCHEME = "ade-file";

// 미리보기로 여는 이미지 확장자 → MIME (SVG는 글이라 편집기로 열림)
export const IMAGE_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  ico: "image/x-icon",
  avif: "image/avif",
};

const extensionOf = (path: string): string => /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? "";

// 미리보기 대상 이미지인지
export const isImagePath = (path: string): boolean => extensionOf(path) in IMAGE_TYPES;

// 이미지 MIME, 대상이 아니면 null
export const imageTypeOf = (path: string): string | null => IMAGE_TYPES[extensionOf(path)] ?? null;

// 절대 경로 → 프로토콜 URL (경로 구분자는 그대로, 나머지는 인코딩)
export const imageUrlOf = (absolute: string): string =>
  `${FILE_SCHEME}://local${absolute.split("/").map(encodeURIComponent).join("/")}`;

// 프로토콜 URL → 절대 경로
export const imagePathOf = (url: string): string => decodeURIComponent(new URL(url).pathname);

/**
 * 제공해도 되는 경로인지: 이미지 확장자 + 열린 프로젝트 루트 안 (둘 다 realpath 기준)
 * @param real - 요청 경로의 realpath
 * @param roots - 열린 프로젝트 루트들의 realpath
 */
export const servableImage = (real: string, roots: readonly string[]): boolean =>
  isImagePath(real) && roots.some((root) => real.startsWith(`${root}/`));
