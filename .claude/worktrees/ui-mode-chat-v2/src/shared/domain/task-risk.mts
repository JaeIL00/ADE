// 위험 등급 0~3 (docs/plans/ade-merge-readiness-paradigm.md §4-③): 모델이 아니라 경로 규칙으로 정함
export type RiskLevel = 0 | 1 | 2 | 3;
export type Risk = {
  readonly level: RiskLevel;
  // 등급을 정한 경로 (고위험이면 병합 전에 직접 열어 볼 파일)
  readonly paths: readonly string[];
  // 화면에 쓰는 영향 문장 (숫자 등급은 화면에 보이지 않음)
  readonly impact: string;
  // 인증·비밀 경로가 있어 보안 리뷰 기준이 붙는지
  readonly security: boolean;
};

const base = (path: string): string => path.split("/").at(-1) ?? path;

// 에이전트 동작을 바꾸는 설정: .md여도 문서로 보지 않음 (Q-2)
const isAgentConfig = (path: string): boolean =>
  /^(CLAUDE|REVIEW|SKILL|AGENTS)\.md$/i.test(base(path)) || /(^|\/)\.(claude|github)\//.test(path);
const isDoc = (path: string): boolean =>
  !isAgentConfig(path) && (/\.(md|mdx|txt)$/i.test(path) || /(^|\/)docs\//.test(path));
const isLight = (path: string): boolean =>
  /\.(test|spec)\.\w+$/.test(path) || /(^|\/)(e2e|__snapshots__|mockups)\//.test(path) || /\.(css|scss)$/.test(path);
const isSecurity = (path: string): boolean =>
  /(auth|login|session|token|password|secret|credential|permission|payment|billing)/i.test(path) ||
  /(^|\/)\.env/.test(path);
const isPipeline = (path: string): boolean => /(^|\/)\.github\/workflows\//.test(path);

const IMPACT: Record<RiskLevel, string> = {
  0: "문서만 바뀜",
  1: "영향 작음",
  2: "일반 코드 변경",
  3: "영향 큼",
};

/**
 * 바뀐(또는 바뀔) 경로로 위험 등급
 * @param paths - 변경 경로 (저장소 기준 상대 경로)
 * @param scriptsChanged - package.json scripts가 바뀌었는지
 */
export const riskOf = (paths: readonly string[], scriptsChanged: boolean): Risk => {
  const security = paths.filter(isSecurity);
  const pipeline = paths.filter(isPipeline);
  const high = [...security, ...pipeline, ...(scriptsChanged ? ["package.json"] : [])];
  const level: RiskLevel =
    high.length > 0
      ? 3
      : paths.length === 0 || paths.every(isDoc)
        ? 0
        : paths.every((path) => isDoc(path) || isLight(path))
          ? 1
          : 2;
  const reason =
    security.length > 0
      ? "보안 영향 큼 (인증 코드 변경)"
      : pipeline.length > 0
        ? "배포 영향 큼 (CI 설정 변경)"
        : scriptsChanged
          ? "빌드 영향 큼 (package.json scripts 변경)"
          : IMPACT[level];
  return { level, paths: [...new Set(high)], impact: reason, security: security.length > 0 };
};

// 두 추정 중 높은 쪽 (정의 단계 예상 경로 + 실제 변경)
export const higherRisk = (a: Risk, b: Risk): Risk => (b.level > a.level ? b : a);
