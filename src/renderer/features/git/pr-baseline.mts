import type { GitLogEntry } from "#shared/domain/git.mts";
import type { GitHost } from "#shared/domain/pr.mts";

// PR 본문을 마지막으로 맞춘 커밋 (목업 16-09): 앱이 만들기·수정 요청을 보낸 순간의 HEAD
export type PrBaseline = { readonly sha: string };

// 저장 키: 원격 저장소 + 브랜치 (프로젝트 폴더를 옮겨도 같은 PR)
export const baselineKeyOf = (host: GitHost, branch: string): string =>
  `ade.prBaseline:${host.hostname}/${host.owner}/${host.repo}#${branch}`;

/**
 * 기준 커밋 이후 푸시된 커밋 수 (목업 "새 커밋 2개")
 * @param log - 최근 커밋 (HEAD부터)
 * @param unpushed - 아직 푸시하지 않은 커밋 수 (PR에는 보이지 않으므로 뺌)
 * @returns 기준 커밋이 최근 목록에 없으면 null (알 수 없음 — 지어내지 않음)
 */
export const pushedSince = (log: readonly GitLogEntry[], baseline: PrBaseline, unpushed: number): number | null => {
  const index = log.findIndex((entry) => entry.hash === baseline.sha);
  return index < 0 ? null : Math.max(index - unpushed, 0);
};

// 카드 힌트 문구 (새 커밋이 없으면 없음)
export const prRefreshHint = (count: number | null): string | null =>
  count && count > 0 ? `새 커밋 ${count}개 · 본문 갱신 필요` : null;

// 저장소 읽기·쓰기 (막혀 있거나 비어 있어도 동작은 그대로 — 힌트만 없음)
export const readBaseline = (key: string): PrBaseline | null => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) ?? "null") as { sha?: unknown } | null;
    return parsed && typeof parsed.sha === "string" ? { sha: parsed.sha } : null;
  } catch {
    return null;
  }
};

export const writeBaseline = (key: string, baseline: PrBaseline): void => {
  try {
    window.localStorage.setItem(key, JSON.stringify(baseline));
  } catch {
    // 저장할 수 없으면 이번 실행 동안만 (상태로 들고 있음)
  }
};
