import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

// SDK 메시지를 받은 순서대로 JSONL에 기록
export const createRecorder = (file: string) => {
  const ready = mkdir(dirname(file), { recursive: true });
  return async (message: unknown): Promise<void> => {
    await ready;
    await appendFile(file, `${JSON.stringify({ at: Date.now(), message })}\n`);
  };
};
