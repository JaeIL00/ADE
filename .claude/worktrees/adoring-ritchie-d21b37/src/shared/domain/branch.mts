// 브랜치 이름에 못 쓰는 문자 (git check-ref-format 규칙 중 흔한 것) + 공백
const INVALID = /[\s~^:?*[\]\\@{}'"`<>|!#$%&()+,;=]+/g;
const MAX_SLUG = 40;

/**
 * 대화 제목 → 새 브랜치 이름 제안 (DS 11.28: `feat/` + 슬러그)
 * @returns 한글은 유지, 금지 문자·연속 점·앞뒤 구분자 제거. 비면 "feat/work"
 */
export const suggestBranchName = (title: string, prefix = "feat/"): string => {
  const slug = title
    .toLowerCase()
    .replace(INVALID, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/-{2,}/g, "-")
    .slice(0, MAX_SLUG)
    .replace(/^[-./]+|[-./]+$/g, "")
    .replace(/\.lock$/, "");
  return `${prefix}${slug || "work"}`;
};

/**
 * .git/HEAD 내용 → 지금 브랜치 (최근 프로젝트 행, 목업 01-02): git을 실행하지 않고 파일 하나로
 * @returns 브랜치 이름, 분리된 HEAD면 커밋 앞 7자리, 알 수 없으면 null
 */
export const branchFromHead = (content: string): string | null => {
  const text = content.trim();
  const ref = /^ref: refs\/heads\/(.+)$/.exec(text)?.[1];
  return ref ?? (/^[0-9a-f]{40,64}$/.test(text) ? text.slice(0, 7) : null);
};

// worktree·submodule의 .git 파일 ("gitdir: ../.git/worktrees/x") → 실제 git 폴더 (상대 경로면 프로젝트 기준)
export const gitDirFromFile = (content: string): string | null => /^gitdir: (.+)$/m.exec(content.trim())?.[1] ?? null;

// 항상 보호하는 브랜치 (설정의 보호 브랜치에 더해짐, GT-14): 지울 수 없음
export const ALWAYS_PROTECTED: readonly string[] = ["main", "master"];

// 보호 목록의 패턴인지 (목업 12-13: release/* 처럼 * 로 여러 브랜치를 한 번에)
export const isBranchPattern = (name: string): boolean => name.includes("*");

const escapeRegExp = (text: string): string => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&");

/**
 * 브랜치가 보호 이름·패턴과 맞는지
 * @param pattern - 이름 그대로이거나 * (/ 안쪽 한 단계) · ** (여러 단계) 패턴
 */
export const branchMatches = (pattern: string, branch: string): boolean =>
  new RegExp(
    `^${pattern
      .split("**")
      .map((part) => part.split("*").map(escapeRegExp).join("[^/]*"))
      .join(".*")}$`,
  ).test(branch);

// 지금 브랜치가 보호되는지 (기본 보호 + 설정의 이름·패턴)
export const isProtectedBranch = (branch: string, extra: readonly string[]): boolean =>
  [...ALWAYS_PROTECTED, ...extra].some((pattern) => branchMatches(pattern, branch));
