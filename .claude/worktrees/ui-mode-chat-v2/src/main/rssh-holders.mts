// 리버스 SSH 공유 연결을 쓰는 대화 (서버 → "화면id:대화id"): 같은 서버를 쓰는 대화가 하나도 남지 않으면 연결을 닫음
export type Holders = ReadonlyMap<string, ReadonlySet<string>>;

export const holderKey = (contentsId: number, chatId: string): string => `${contentsId}:${chatId}`;

export const withHolder = (holders: Holders, alias: string, key: string): Holders =>
  new Map([...holders, [alias, new Set([...(holders.get(alias) ?? []), key])]]);

/**
 * 대화를 뺌 (탭 하나, 또는 닫힌 창의 대화 모두)
 * @returns 남은 기록과, 이번에 쓰는 대화가 하나도 남지 않게 된 서버
 */
export const withoutHolders = (
  holders: Holders,
  drop: (key: string) => boolean,
): { readonly holders: Holders; readonly emptied: readonly string[] } => {
  const next = [...holders].map(([alias, keys]) => [alias, new Set([...keys].filter((key) => !drop(key)))] as const);
  return {
    holders: new Map(next.filter(([, keys]) => keys.size > 0)),
    emptied: next
      .filter(([alias, keys]) => keys.size === 0 && (holders.get(alias)?.size ?? 0) > 0)
      .map(([alias]) => alias),
  };
};
