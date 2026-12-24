import { join } from "node:path";
import log from "electron-log/main";

// 로그 파일 하나의 상한 (넘으면 main.old.log로 넘기고 새로 씀)
const MAX_LOG_BYTES = 5 * 1024 * 1024;

// 앱 데이터 폴더 아래 로그 폴더 (개발·E2E는 앱 데이터 폴더가 따로라 설치본 로그와 섞이지 않음)
export const logsDirOf = (userData: string): string => join(userData, "logs");

/**
 * 파일 로그 설정: 앱 준비 전에 한 번 (콘솔 출력도 유지: 개발·E2E main.log)
 * @param logsDir - 로그 폴더
 */
export const setupLogging = (logsDir: string): void => {
  log.transports.file.resolvePathFn = () => join(logsDir, "main.log");
  log.transports.file.maxSize = MAX_LOG_BYTES;
  log.transports.file.level = "info";
  log.transports.console.level = "info";
};

// 앱 전체 로거 (영역별로 scope를 붙여 씀)
export const logger = log;
