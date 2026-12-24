import type { ProjectPath } from "./brand.mts";
import { isExternalPath } from "./fs.mts";

// 쿼리·해시를 뗀 경로
const stripSuffix = (path: string): string => path.split(/[?#]/)[0] ?? "";

// 브라우저로 열 수 있는 HTML 파일인지 (확장자)
export const isHtmlPath = (path: string): boolean => /\.html?$/i.test(stripSuffix(path));

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

// 잘못된 % 인코딩이면 그대로
const decode = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/**
 * 마크다운 링크 href → 로컬 HTML 경로 (http·mailto 등 다른 링크면 null)
 * @returns file:// 은 절대 경로, 그 밖은 적힌 그대로의 상대·절대 경로
 */
export const localHtmlHref = (href: string): string | null => {
  const local = href.toLowerCase().startsWith("file:")
    ? decode(new URL(href).pathname)
    : SCHEME.test(href)
      ? null
      : decode(stripSuffix(href));
  return local !== null && isHtmlPath(local) ? local : null;
};

/**
 * 절대·상대 경로 → 프로젝트 기준 경로 (프로젝트 밖이거나 .. 이 있으면 null)
 * @param root - 프로젝트 루트 절대 경로
 */
export const projectPathOf = (target: string, root: string): ProjectPath | null => {
  const relative = target.startsWith(`${root}/`)
    ? target.slice(root.length + 1)
    : target.startsWith("/")
      ? null
      : target.replace(/^(\.\/)+/, "");
  const segments = relative?.split("/") ?? [];
  return relative && !segments.includes("..") && !segments.includes("") ? (relative as ProjectPath) : null;
};

/**
 * 검토 패널에 열 경로: 프로젝트 안이면 기준 경로, 밖이면 절대 경로 그대로 (.. 이 있으면 null)
 * @param root - 프로젝트 루트 절대 경로
 */
export const openablePathOf = (target: string, root: string): ProjectPath | null =>
  projectPathOf(target, root) ??
  (isExternalPath(target) && !target.split("/").includes("..") ? (target as ProjectPath) : null);

/**
 * 마크다운 링크 href → 로컬 파일 경로·줄 (http·mailto 등 다른 링크, HTML은 null — HTML은 브라우저로)
 * "src/a.ts#L27", "src/a.ts:27", "/abs/src/a.ts:27:5", "file:///abs/a.ts" 를 인식
 */
export const localFileLink = (href: string): { readonly path: string; readonly line: number | null } | null => {
  const raw = href.toLowerCase().startsWith("file:")
    ? URL.canParse(href)
      ? decode(new URL(href).pathname) + (new URL(href).hash || "")
      : null
    : SCHEME.test(href)
      ? null
      : decode(href);
  const hashLine = raw ? /#L(\d+)/.exec(raw)?.[1] : undefined;
  const base = raw ? stripSuffix(raw) : "";
  const colon = /^(.*?):(\d+)(?::\d+)?$/.exec(base);
  const path = colon?.[1] ?? base;
  const line = Number(hashLine ?? colon?.[2] ?? NaN);
  return raw === null || path === "" || isHtmlPath(path) ? null : { path, line: Number.isFinite(line) ? line : null };
};

// 경로처럼 보이는 인라인 코드: 폴더 구분자 1개 이상 + 확장자 (+ :줄[:열]). 이름만("App.tsx")·URL은 제외해 오탐을 줄임
const INLINE_PATH = /^(\/?(?:\.\/)?(?:[\w@.-]+\/)+[\w@.-]+\.[A-Za-z0-9]+)(?::(\d+)(?::\d+)?)?$/;

/**
 * 인라인 코드 → 파일 경로·줄 (경로로 보이지 않으면 null)
 * @example "src/a.ts:27" → { path: "src/a.ts", line: 27 }
 */
export const inlinePathOf = (text: string): { readonly path: string; readonly line: number | null } | null => {
  const found = INLINE_PATH.exec(text.trim());
  return found?.[1] ? { path: found[1], line: found[2] ? Number(found[2]) : null } : null;
};
