// 스파이크 공통: API 키 제거한 환경, 사용자 설치 claude 경로
import { execFileSync } from "node:child_process";

export const claudePath = execFileSync("which", ["claude"], { encoding: "utf8" }).trim();

export const cleanEnv = (): Record<string, string> =>
  Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined && entry[0] !== "ANTHROPIC_API_KEY",
    ),
  );
