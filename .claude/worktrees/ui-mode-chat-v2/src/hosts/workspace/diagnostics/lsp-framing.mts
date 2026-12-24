// LSP base protocol: "Content-Length: N\r\n\r\n" + JSON 본문

const SEPARATOR = "\r\n\r\n";
const LENGTH = /Content-Length:\s*(\d+)/i;

export type FrameResult = { readonly messages: readonly unknown[]; readonly rest: Buffer };

/**
 * 누적 버퍼 → 완성된 메시지들 + 남은 바이트 (본문이 덜 왔으면 rest로 보관)
 * @returns 헤더가 깨진 프레임은 건너뜀
 */
export const parseFrames = (buffer: Buffer, messages: readonly unknown[] = []): FrameResult => {
  const header = buffer.indexOf(SEPARATOR);
  const length = header < 0 ? null : LENGTH.exec(buffer.subarray(0, header).toString("ascii"))?.[1];
  const start = header + SEPARATOR.length;
  const end = length === undefined || length === null ? -1 : start + Number(length);
  return header < 0
    ? { messages, rest: buffer }
    : length === undefined
      ? parseFrames(buffer.subarray(start), messages)
      : buffer.length < end
        ? { messages, rest: buffer }
        : parseFrames(buffer.subarray(end), [...messages, JSON.parse(buffer.subarray(start, end).toString("utf8"))]);
};

// 메시지 → 전송 프레임 (길이는 UTF-8 바이트 수)
export const encodeFrame = (message: unknown): string => {
  const body = JSON.stringify(message);
  return `Content-Length: ${Buffer.byteLength(body, "utf8")}${SEPARATOR}${body}`;
};

// 남은 바이트로 다음 프레임 하나를 끝까지 받으려면 필요한 총 길이 (헤더를 아직 못 읽었으면 0)
const neededOf = (rest: Buffer): number => {
  const header = rest.indexOf(SEPARATOR);
  const length = header < 0 ? undefined : LENGTH.exec(rest.subarray(0, header).toString("ascii"))?.[1];
  return length === undefined ? 0 : header + SEPARATOR.length + Number(length);
};

/**
 * 서버 출력 조각 → 완성된 메시지 (지역 가변 누적, ADR 0002)
 * 본문이 다 올 때까지는 조각만 모아 두고 합치지 않음: 큰 응답을 작은 조각 수천 개로 받아도 선형
 */
export const createFrameReader = () => {
  const state: { chunks: Buffer[]; length: number; needed: number } = { chunks: [], length: 0, needed: 0 };
  return {
    push: (chunk: Buffer): readonly unknown[] => {
      state.chunks.push(chunk);
      state.length += chunk.length;
      const ready = state.length >= state.needed;
      const { messages, rest } = ready
        ? parseFrames(Buffer.concat(state.chunks, state.length))
        : { messages: [], rest: null };
      rest && (state.chunks = rest.length > 0 ? [rest] : []);
      rest && (state.length = rest.length);
      rest && (state.needed = neededOf(rest));
      return messages;
    },
  };
};
