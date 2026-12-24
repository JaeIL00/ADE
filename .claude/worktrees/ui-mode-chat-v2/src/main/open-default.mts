import { extname } from "node:path";

// 기본 앱으로 열면 실행되거나 다른 것을 여는 형식 (macOS LaunchServices) — 저장소에 들어 있는 남의 파일이 앱 버튼 한 번에 돌지 않게
const LAUNCH_EXTENSIONS: ReadonlySet<string> = new Set([
  "app",
  "command",
  "tool",
  "terminal",
  "workflow",
  "action",
  "scpt",
  "scptd",
  "applescript",
  "jar",
  "pkg",
  "mpkg",
  "fileloc",
  "webloc",
  "inetloc",
  "url",
  "afploc",
  "ftploc",
  // 설치·마운트·Java 웹 실행
  "mobileconfig",
  "provisionprofile",
  "dmg",
  "jnlp",
  "sh",
  "bash",
  "zsh",
  "csh",
  "ksh",
]);

/**
 * 기본 앱으로 열면 안 되는 항목 (실행 비트·실행·바로가기 형식·폴더(앱 번들 포함))
 * @param name - 파일 이름
 * @param mode - stat mode
 * @param isDirectory - 폴더 여부
 */
export const isLaunchable = (name: string, mode: number, isDirectory: boolean): boolean =>
  isDirectory || (mode & 0o111) !== 0 || LAUNCH_EXTENSIONS.has(extname(name).slice(1).toLowerCase());
