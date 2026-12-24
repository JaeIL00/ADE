// 계획 모드 계획 파일 폴더 (프로젝트 기준): 기본 ~/.claude/plans는 프로젝트 밖이라 탐색기·편집기가 못 봄
export const PLANS_DIR = ".claude/plans";

// 계획 파일 무시 패턴 (저장소 안 어느 폴더에 있어도 맞음, 팀 저장소에 계획이 섞이지 않게)
export const PLANS_IGNORE_PATTERN = `**/${PLANS_DIR}/`;

/**
 * 계획 폴더 안 md 파일인지
 * @param path - 프로젝트 기준 경로
 */
export const isPlanPath = (path: string): boolean => path.startsWith(`${PLANS_DIR}/`) && path.endsWith(".md");
