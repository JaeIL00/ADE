/**
 * 비동기 반복자를 끝까지 소비 (for await 대신)
 * 재귀 호출의 프라미스를 반환하지 않음: 반환하면 항목마다 체인이 하나씩 남아 반복자가 끝날 때까지 메모리가 쌓임 (ADR 0002)
 * @param onItem - 항목마다 호출, 던지면 반환 프라미스가 거부됨
 */
export const forEachAsync = <T,>(iterator: AsyncIterator<T>, onItem: (item: T) => void): Promise<void> =>
  new Promise((resolve, reject) => {
    const step = (): void =>
      void Promise.resolve(iterator.next())
        .then((result) => (result.done ? resolve() : (onItem(result.value), step())))
        .catch(reject);
    step();
  });
