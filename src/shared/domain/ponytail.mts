// ponytail 플러그인 연동 (docs/plans/ponytail-integration.md)
export const PONYTAIL_LEVELS = ["off", "lite", "full", "ultra"] as const;
export type PonytailLevel = (typeof PONYTAIL_LEVELS)[number];

export const isPonytailLevel = (value: unknown): value is PonytailLevel =>
  typeof value === "string" && (PONYTAIL_LEVELS as readonly string[]).includes(value);

// 레벨을 알리는 ponytail 훅 머리글 (activate·mode-tracker, 5.3.2): 바뀌면 캡슐이 기본 레벨을 보임 (R2)
const HEADER = /PONYTAIL MODE (?:(?:ACTIVE|CHANGED) — level: (off|lite|full|ultra)|OFF)/;

/**
 * 훅 표준 출력 → 그 세션에 주입된 레벨 (PT-09)
 * @returns ponytail 훅 출력이 아니면 null
 */
export const ponytailLevelOf = (stdout: string): PonytailLevel | null => {
  const match = HEADER.exec(stdout);
  return match ? ((match[1] as PonytailLevel | undefined) ?? "off") : null;
};

// 설정·작업 띠에 필요한 ponytail 상태 (PT-01)
export type PonytailStatus = {
  readonly state: "on" | "disabled" | "missing";
  readonly version: string | null;
  // 새 대화 기본 레벨 (env > config.json > full)
  readonly defaultLevel: PonytailLevel;
  // 셸 환경 변수 PONYTAIL_DEFAULT_MODE가 정한 값 (설정에서 못 바꿈)
  readonly envLevel: PonytailLevel | null;
  readonly bandHidden: boolean;
  // 원장 CSV 헤더가 다른 버전이라 기록을 멈춤 (PT-23)
  readonly ledgerMismatch: boolean;
};

// 레벨 메뉴 둘째 줄 (기획 5.1)
export const PONYTAIL_LEVEL_HINT: Readonly<Record<PonytailLevel, string>> = {
  off: "규칙 없이 평소대로",
  lite: "요청대로 만들고, 더 작은 방법은 한 줄로 제안",
  full: "꼭 필요한 최소 변경 (기본)",
  ultra: "요청 자체도 따져 묻고 필요 없는 부분은 먼저 되물음",
};
