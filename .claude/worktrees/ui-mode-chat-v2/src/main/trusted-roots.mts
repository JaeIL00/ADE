import type { AppConfig, ProjectConfig, ProjectConfigPatch } from "#shared/domain/config.mts";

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

/**
 * 작업 공간 신뢰 상속 (설계 6.1): 저장소 폴더를 신뢰했고 두 폴더의 신뢰 해시가 같으면 확인 없이 신뢰
 * @returns 저장할 프로젝트 설정 (상속할 수 없으면 null → 기존 신뢰 확인 시트)
 */
export const inheritedTrust = (
  parent: ProjectConfig | undefined,
  parentHash: string,
  childHash: string,
  now: number,
): ProjectConfigPatch | null =>
  parent?.trusted === true && parent.trustHash !== null && parent.trustHash === parentHash && childHash === parentHash
    ? { trusted: true, trustHash: childHash, trustedAt: now, trustKeys: parent.trustKeys }
    : null;
