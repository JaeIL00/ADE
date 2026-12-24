// 한 단계 변환: 버전 n 형식 → n+1 형식 (version 필드는 migrateVersioned가 올림)
export type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * 저장 파일 마이그레이션 체인 (스키마 검증 전 단계): 저장된 버전부터 현재까지 한 단계씩
 * 단계가 빠졌거나 저장된 버전이 더 새로우면 그대로 돌려줌 → 검증 실패 → 저장소가 백업 후 기본값
 * @param migrations - 키 n: 버전 n → n+1
 * @param unversioned - version 필드가 없을 때 볼 버전 (기본: 현재 버전)
 */
export const migrateVersioned = (
  raw: unknown,
  current: number,
  migrations: Readonly<Record<number, Migration>>,
  unversioned: number = current,
): unknown => {
  const stored = isRecord(raw) ? (typeof raw["version"] === "number" ? raw["version"] : unversioned) : null;
  const steps =
    stored === null || stored >= current ? [] : Array.from({ length: current - stored }, (_, i) => stored + i);
  const complete = steps.every((version) => migrations[version] !== undefined);
  return isRecord(raw) && steps.length > 0 && complete
    ? steps.reduce<Record<string, unknown>>(
        (acc, version) => ({ ...(migrations[version]?.(acc) ?? acc), version: version + 1 }),
        raw,
      )
    : raw;
};
