// dev 서버 포트 감지 (설계 7장): 터미널 출력의 localhost:PORT — 레일 카드 ":5174" · 다른 작업 공간과 겹치면 경고

// 터미널 색 코드 (ESC [ … m)
const ANSI_COLOR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

const PORT_PATTERN = /\b(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):(\d{2,5})\b/g;

// Electron 디버깅 포트 줄 (설계 E3)
const DEVTOOLS_PATTERN = /DevTools listening on ws:\/\/(?:127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\]):(\d{2,5})\/\S*/g;

// electron-vite 화면 서버 흔적 (설계 E10)
const ELECTRON_HINT = /electron-vite|electron renderer process/i;

// 기억할 포트 수
export const MAX_PORTS = 10;

// 패턴의 첫 묶음을 포트로 (중복 제거)
const matchedPorts = (text: string, pattern: RegExp): readonly number[] => [
  ...new Set([...text.matchAll(pattern)].map((match) => Number(match[1])).filter((port) => port > 0 && port < 65536)),
];

/**
 * 출력에서 웹 dev 서버 포트 찾기 (색 코드 제거 후, DevTools 줄의 포트는 뺌)
 */
export const portsIn = (text: string): readonly number[] =>
  matchedPorts(text.replace(ANSI_COLOR, "").replace(DEVTOOLS_PATTERN, ""), PORT_PATTERN);

// 출력에서 Electron 디버깅 포트 찾기 (색 코드 제거 후)
export const devtoolsPortsIn = (text: string): readonly number[] =>
  matchedPorts(text.replace(ANSI_COLOR, ""), DEVTOOLS_PATTERN);

// 출력에 electron-vite 흔적이 있는지
export const electronHintIn = (text: string): boolean => ELECTRON_HINT.test(text.replace(ANSI_COLOR, ""));

// 기존 목록에 더함 (최근 것이 뒤, 상한 유지)
export const addPorts = (current: readonly number[], found: readonly number[]): readonly number[] =>
  found.length === 0 ? current : [...current.filter((port) => !found.includes(port)), ...found].slice(-MAX_PORTS);

// 다른 작업 공간과 같은 포트
export const sharedPorts = (mine: readonly number[], others: readonly (readonly number[])[]): readonly number[] =>
  mine.filter((port) => others.some((list) => list.includes(port)));
