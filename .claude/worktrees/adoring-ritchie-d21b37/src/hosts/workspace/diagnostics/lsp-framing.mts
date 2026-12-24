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
