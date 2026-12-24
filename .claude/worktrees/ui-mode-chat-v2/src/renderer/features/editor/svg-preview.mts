// SVG 미리보기 (ED-04, 목업 04-06): 글로 여는 파일이지만 그림으로도 보여 줌

type Size = { readonly width: number; readonly height: number };

// SVG 파일인지 (소스 · 분할 · 미리보기 전환을 보일 탭)
export const isSvgPath = (path: string): boolean => /\.svg$/i.test(path);

// 단위 없는 숫자 또는 px만 크기로 인정 (%, em 등은 그릴 자리에 따라 달라짐)
const pixelsOf = (value: string | undefined): number | null => {
  const match = value ? /^\s*([\d.]+)\s*(px)?\s*$/.exec(value) : null;
  const number = match ? Number(match[1]) : Number.NaN;
  return Number.isFinite(number) && number > 0 ? number : null;
};

// 루트 <svg> 태그의 속성 값
const attributeOf = (tag: string, name: string): string | undefined =>
  new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1];

/**
 * viewBox 크기 (정보 바 표시) — 없으면 null
 */
export const svgViewBoxOf = (text: string): Size | null => {
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0] ?? "";
  const parts = (attributeOf(tag, "viewBox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const [, , width = 0, height = 0] = parts;
  return parts.length === 4 && width > 0 && height > 0 ? { width, height } : null;
};

/**
 * 그릴 크기: width·height 속성(px) → 없으면 viewBox → 둘 다 없으면 null
 * 한쪽만 있으면 viewBox 비율로 다른 쪽을 채움
 */
export const svgSizeOf = (text: string): Size | null => {
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0] ?? "";
  const width = pixelsOf(attributeOf(tag, "width"));
  const height = pixelsOf(attributeOf(tag, "height"));
  const box = svgViewBoxOf(text);
  const ratio = box ? box.height / box.width : null;
  return width && height
    ? { width, height }
    : width && ratio
      ? { width, height: width * ratio }
      : height && ratio
        ? { width: height / ratio, height }
        : box;
};

// 본문 → <img>용 data URL (img로 그리면 SVG 안 스크립트는 실행되지 않음)
export const svgDataUrlOf = (text: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
