// 작업 공간 이름·브랜치 (설계 6.1): 설명에서 만든 slug, 접두어 + 영문 소문자·숫자·"-", 최대 40자

export const MAX_SLUG = 40;
export const DEFAULT_BRANCH_PREFIX = "claude/";

/**
 * 설명 → slug (영문·숫자 단어만, 단어 경계에서 자름)
 * @returns 영문 단어가 없으면 null (한글 설명 → Haiku 생성 또는 시각 대체)
 */
export const slugOf = (text: string): string | null => {
  const words = text
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const slug = words.reduce(
    (acc, word) =>
      acc.length === 0 ? word.slice(0, MAX_SLUG) : `${acc}-${word}`.length <= MAX_SLUG ? `${acc}-${word}` : acc,
    "",
  );
  return slug || null;
};

const pad = (value: number): string => String(value).padStart(2, "0");

// slug를 만들 수 없을 때: ws-MMDD-HHmm
export const fallbackSlug = (now: Date): string =>
  `ws-${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;

/**
 * 이미 쓰는 이름이면 -2, -3… (E5)
 */
export const uniqueSlug = (slug: string, taken: ReadonlySet<string>): string => {
  const candidates = Array.from({ length: 100 }, (_, index) => (index === 0 ? slug : `${slug}-${index + 1}`));
  return candidates.find((name) => !taken.has(name)) ?? `${slug}-${Date.now()}`;
};

/**
 * 접두어 아래 이미 있는 브랜치의 이름들 (시각 이름 회피용)
 * @param branches - 로컬 브랜치·작업 공간 브랜치 (detached는 null)
 */
export const takenNamesOf = (prefix: string, branches: readonly (string | null)[]): ReadonlySet<string> =>
  new Set(
    branches
      .filter((branch): branch is string => branch !== null && branch.startsWith(prefix))
      .map((branch) => branch.slice(prefix.length)),
  );

// 시각 이름이 이미 있으면 -2, -3… (같은 분에 만든 작업 공간끼리 브랜치가 겹쳐 E3로 실패하지 않게)
export const freeFallbackSlug = (now: Date, taken: ReadonlySet<string>): string => uniqueSlug(fallbackSlug(now), taken);

/**
 * git 브랜치 이름으로 쓸 수 있는지 (check-ref-format 주요 규칙, 옵션 주입 방지)
 */
export const isValidBranchName = (name: string): boolean =>
  name.length > 0 &&
  name.length <= 200 &&
  !name.startsWith("-") &&
  !name.startsWith("/") &&
  !name.endsWith("/") &&
  !name.endsWith(".") &&
  !name.endsWith(".lock") &&
  !name.includes("..") &&
  !name.includes("//") &&
  !name.includes("@{") &&
  // 공백·제어 문자·git 특수 문자 (제어 문자는 코드값으로 검사)
  !/[\s~^:?*[\\]/.test(name) &&
  ![...name].some((char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f) &&
  name !== "@";

// 브랜치 이름 → 작업 공간 이름 (접두어·경로 앞부분 제거)
export const nameFromBranch = (branch: string): string => branch.split("/").filter(Boolean).at(-1) ?? branch;
