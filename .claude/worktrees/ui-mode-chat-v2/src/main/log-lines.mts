// 한 줄 최대 길이 (줄바꿈 없는 대량 출력에서 버퍼가 끝없이 커지지 않게)
const MAX_LINE = 16 * 1024;

export type LineSplitter = {
  readonly push: (chunk: string) => void;
  // 남은 조각 내보내기 (스트림 종료 시)
  readonly flush: () => void;
};

/**
 * 스트림 출력 → 줄 단위 콜백 (Host 표준 출력을 로그로 옮길 때)
 * @param onLine - 비지 않은 줄마다 호출
 * @param maxLine - 줄바꿈 없이 이 길이를 넘으면 잘라서 내보냄
 */
export const createLineSplitter = (onLine: (line: string) => void, maxLine = MAX_LINE): LineSplitter => {
  const state = { rest: "" };
  const emit = (line: string): void => {
    const trimmed = line.replace(/\r$/, "");
    trimmed.trim() && onLine(trimmed);
  };
  // 상한을 넘는 조각을 상한 길이로 잘라 내보내고 나머지를 돌려줌
  const drainLong = (text: string): string =>
    text.length <= maxLine ? text : (emit(text.slice(0, maxLine)), drainLong(text.slice(maxLine)));
  return {
    push: (chunk) => {
      const parts = `${state.rest}${chunk}`.split("\n");
      const last = parts.pop() ?? "";
      parts.forEach(emit);
      state.rest = drainLong(last);
    },
    flush: () => {
      emit(state.rest);
      state.rest = "";
    },
  };
};
