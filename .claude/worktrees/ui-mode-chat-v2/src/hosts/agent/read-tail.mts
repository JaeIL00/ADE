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

/**
 * from 바이트 뒤에 붙은 내용 (대화 기록 감시가 새 줄만 읽음)
 * @param from - null이면 크기만 (읽은 적 없는 파일)
 * @returns 지금 크기와 from 뒤 내용, 읽지 못하면 null
 */
export const readAppended = async (
  path: string,
  from: number | null,
): Promise<{ readonly size: number; readonly text: string } | null> => {
  const file = await open(path, "r").catch(() => null);
  try {
    const size = file ? (await file.stat()).size : 0;
    const length = from !== null && size > from ? size - from : 0;
    const buffer = Buffer.alloc(length);
    file && length > 0 && (await file.read(buffer, 0, length, from));
    return file ? { size, text: buffer.toString("utf8") } : null;
  } finally {
    await file?.close();
  }
};
