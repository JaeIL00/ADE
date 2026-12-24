// URL의 origin 계산
// Node URL은 app: 같은 커스텀 스킴을 특수 스킴으로 보지 않아 .origin이 "null"이 되므로 직접 조합
export const originOf = (url: string): string => {
  const parsed = URL.parse(url);
  return parsed ? `${parsed.protocol}//${parsed.host}` : "null";
};
