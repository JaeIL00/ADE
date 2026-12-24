import type { AppConfig } from "#shared/domain/config.mts";

/**
 * Agent Host에 알릴 신뢰 루트: 신뢰했고 설정 해시가 현재와 같은 프로젝트 (D8, R5)
 * @param currentHash - 루트의 현재 신뢰 해시 (inspectTrust)
 * @returns 신뢰 루트 목록
 */
export const computeTrustedRoots = async (
  config: AppConfig,
  currentHash: (root: string) => Promise<string>,
): Promise<readonly string[]> => {
  const candidates = Object.entries(config.projects).filter(([, project]) => project.trusted && project.trustHash);
  const checked = await Promise.all(
    candidates.map(async ([root, project]) => {
      const hash = await currentHash(root).catch(() => null);
      return hash !== null && hash === project.trustHash ? root : null;
    }),
  );
  return checked.filter((root): root is string => root !== null);
};
