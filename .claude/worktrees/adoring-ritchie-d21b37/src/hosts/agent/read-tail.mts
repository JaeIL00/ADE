import { open } from "node:fs/promises";

/**
 * 파일 끝 maxBytes만 읽기 (큰 작업 출력도 메모리에 다 올리지 않음, M3-06)
 * 잘린 경우 앞에 표시 줄을 붙임
 */
export const readTail = async (path: string, maxBytes: number): Promise<string> => {
  const file = await open(path, "r");
  try {
    const { size } = await file.stat();
    const length = Math.min(size, maxBytes);
    const buffer = Buffer.alloc(length);
    await file.read(buffer, 0, length, size - length);
    const text = buffer.toString("utf8");
    return size > maxBytes ? `… 앞부분 ${size - maxBytes}바이트 생략\n${text}` : text;
  } finally {
    await file.close();
  }
};
