// 되돌리기 어려운 명령 (DS 10.4 R3): 패턴 + 무엇이 사라지는지 (목업 06-03 경고 문구)
type DestructiveRule = {
  readonly pattern: RegExp;
  readonly consequence: (segment: string) => string;
};

// 옵션을 뺀 인자 (rm의 삭제 대상 등)
const operandsOf = (segment: string): readonly string[] =>
  segment
    .split(/\s+/)
    .slice(1)
    .filter((word) => word !== "sudo" && !word.startsWith("-"));

const deletedTargets = (segment: string): string => {
  const targets = operandsOf(segment.replace(/^sudo\s+/, ""));
  return targets.length > 0 ? `: ${targets.join(", ")}` : "";
};

const RULES: readonly DestructiveRule[] = [
  // rm은 옵션과 관계없이 파괴 (DS 10.4 R3 예시), rmdir 포함
  {
    pattern: /^(sudo\s+)?(rm|rmdir|unlink)(\s|$)/,
    consequence: (segment) => `휴지통을 거치지 않고 영구 삭제합니다${deletedTargets(segment)}`,
  },
  { pattern: /^git\s+reset\s+(.*\s)?--hard(\s|$)/, consequence: () => "커밋하지 않은 변경을 모두 버립니다" },
  {
    pattern: /^git\s+push\s+(.*\s)?(--force(-with-lease)?|-f)(\s|=|$)/,
    consequence: () => "원격 브랜치 기록을 덮어씁니다. 원격의 다른 커밋이 사라질 수 있습니다",
  },
  {
    pattern: /^git\s+push\s+(.*\s)?\+\S+/,
    consequence: () => "원격 브랜치 기록을 덮어씁니다. 원격의 다른 커밋이 사라질 수 있습니다",
  },
  { pattern: /^git\s+clean\s+(.*\s)?-[a-zA-Z]*f/, consequence: () => "Git이 추적하지 않는 파일을 삭제합니다" },
  {
    pattern: /^git\s+(checkout|restore)\s+(.*\s)?(--\s+)?\.(\s|$)/,
    consequence: () => "커밋하지 않은 변경을 모두 버립니다",
  },
  { pattern: /^git\s+branch\s+(.*\s)?-D(\s|$)/, consequence: () => "병합하지 않은 브랜치도 삭제합니다" },
  { pattern: /^git\s+stash\s+(drop|clear)(\s|$)/, consequence: () => "보관한 변경(stash)을 버립니다" },
  { pattern: /^find\s+.*\s-delete(\s|$)/, consequence: () => "찾은 파일을 영구 삭제합니다" },
  {
    pattern: /^(sudo\s+)?(dd|mkfs(\.\w+)?|shred|truncate)(\s|$)/,
    consequence: () => "디스크나 파일 내용을 덮어씁니다",
  },
  { pattern: /^(sudo\s+)?chmod\s+(.*\s)?-R\s/, consequence: () => "하위 파일 전체의 권한을 바꿉니다" },
  { pattern: /^(sudo\s+)?chown\s+(.*\s)?-R\s/, consequence: () => "하위 파일 전체의 소유자를 바꿉니다" },
];

// 명령 체인 분리 (&&, ||, ;, |, 줄바꿈). 따옴표 안까지 정확히 나누지는 않음 (보수적으로 R3 쪽)
export const commandSegments = (command: string): readonly string[] =>
  command
    .split(/&&|\|\||;|\||\n/)
    .map((segment) =>
      segment
        .trim()
        .replace(/^\(+|\)+$/g, "")
        .trim(),
    )
    .filter(Boolean);

const ruleOf = (segment: string): DestructiveRule | undefined => RULES.find((rule) => rule.pattern.test(segment));

// 명령 하나가 파괴적인지
export const isDestructive = (command: string): boolean =>
  commandSegments(command).some((segment) => ruleOf(segment) !== undefined);

// 명령 안 위치 [시작, 끝)
export type TextRange = { readonly start: number; readonly end: number };

/**
 * 파괴적인 조각의 위치와 결과 문구 (목업 06-03: 위험 토큰 물결 밑줄 + 무엇이 사라지는지)
 * @returns ranges - 원문에서 밑줄 칠 범위, consequences - 겹치지 않는 결과 문장
 */
export const destructiveParts = (
  command: string,
): { readonly ranges: readonly TextRange[]; readonly consequences: readonly string[] } => {
  const found = commandSegments(command).reduce<{
    readonly cursor: number;
    readonly ranges: readonly TextRange[];
    readonly consequences: readonly string[];
  }>(
    (acc, segment) => {
      const start = command.indexOf(segment, acc.cursor);
      const end = start + segment.length;
      const rule = ruleOf(segment);
      return rule
        ? {
            cursor: end,
            ranges: [...acc.ranges, { start, end }],
            consequences: [...acc.consequences, rule.consequence(segment)],
          }
        : { ...acc, cursor: start < 0 ? acc.cursor : end };
    },
    { cursor: 0, ranges: [], consequences: [] },
  );
  return { ranges: found.ranges, consequences: [...new Set(found.consequences)] };
};
