// Claude가 돌린 타입 검사 결과 읽기 (TS-06): Bash 출력의 tsc 오류 수를 에디터 진단 수와 비교

// tsc를 돌리는 명령인지 (npx tsc · tsc -b · vue-tsc · npm run typecheck 등)
export const isTscCommand = (command: string): boolean =>
  /(^|[\s;&|/(])(npx\s+)?(vue-)?tsc(\s|$)/.test(command) ||
  /\b(npm|pnpm|yarn|bun)\s+(run\s+)?typecheck\b/.test(command);

/**
 * tsc 출력 → 오류 수 ("Found N errors" 요약이 있으면 그 값, 없으면 "error TS" 줄 수)
 * @param failed - 명령이 실패로 끝났는지 (오류 줄 없이 실패면 타입 검사 밖의 문제라 모름)
 * @returns 알 수 없으면 null
 */
export const tscErrorCount = (output: string, failed: boolean): number | null => {
  const summary = output.match(/Found (\d+) errors?/);
  const lines = output.split("\n").filter((line) => /\berror TS\d+:/.test(line)).length;
  return summary ? Number(summary[1]) : lines > 0 ? lines : failed ? null : 0;
};
