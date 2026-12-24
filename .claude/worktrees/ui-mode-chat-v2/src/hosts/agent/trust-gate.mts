// 신뢰 루트 게이트: chat.start의 cwd가 목록에 없으면 PROJECT_NOT_TRUSTED (M1-10, M2-04)
// UI에서 신뢰 시트를 건너뛰는 버그가 있어도 hooks·MCP가 실행되지 않게 하는 마지막 방어선 (R5)
export type TrustGate = {
  readonly set: (roots: readonly string[]) => void;
  readonly isTrusted: (cwd: string) => boolean;
};

export const createTrustGate = (): TrustGate => {
  const state: { roots: ReadonlySet<string> } = { roots: new Set() };
  return {
    set: (roots) => {
      state.roots = new Set(roots);
    },
    // 하위 폴더도 루트와 정확히 같아야 함 (프로젝트 루트에서만 대화 시작)
    isTrusted: (cwd) => state.roots.has(cwd),
  };
};
