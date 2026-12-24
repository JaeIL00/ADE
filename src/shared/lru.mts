/**
 * 크기 상한이 있는 캐시: 넘으면 가장 오래 쓰지 않은 항목부터 버림 (Map 삽입 순서 = 사용 순서)
 * @param limit - 최대 항목 수
 */
export const createLru = <K, V>(limit: number) => {
  const entries = new Map<K, V>();
  return {
    get: (key: K): V | undefined => {
      const value = entries.get(key);
      // 읽은 항목을 맨 뒤(최근)로
      value !== undefined && entries.delete(key);
      value !== undefined && entries.set(key, value);
      return value;
    },
    set: (key: K, value: V): void => {
      entries.delete(key);
      entries.set(key, value);
      const oldest = entries.size > limit ? entries.keys().next() : null;
      oldest && !oldest.done && entries.delete(oldest.value);
    },
    delete: (key: K): void => void entries.delete(key),
    clear: (): void => entries.clear(),
    size: (): number => entries.size,
  };
};
