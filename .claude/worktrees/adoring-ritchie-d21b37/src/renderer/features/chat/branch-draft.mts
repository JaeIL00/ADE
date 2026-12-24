// 새 브랜치 이름 입력 상태 (목업 14-15): 비었음 · 이미 있음(전환 제안) · 만들 수 있음
export type BranchDraft =
  | { readonly kind: "empty" }
  | { readonly kind: "exists"; readonly name: string }
  | { readonly kind: "ok"; readonly name: string };

/**
 * 입력 중 실시간 판정 (형식 오류는 만들 때 git check-ref-format이 알려 줌)
 * @param existing - 로컬 브랜치 이름 (아직 못 읽었으면 빈 목록)
 */
export const branchDraftOf = (input: string, existing: readonly string[]): BranchDraft => {
  const name = input.trim();
  return name === "" ? { kind: "empty" } : existing.includes(name) ? { kind: "exists", name } : { kind: "ok", name };
};

/**
 * 처음 선택할 범위: 접두어(feat/) 뒤 슬러그만 — 바로 덮어써도 접두어는 남게
 * @returns [시작, 끝]
 */
export const slugSelection = (name: string): readonly [number, number] => [name.lastIndexOf("/") + 1, name.length];
