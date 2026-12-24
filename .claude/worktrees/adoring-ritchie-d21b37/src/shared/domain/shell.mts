// 로그인 환경을 읽지 못했을 때의 최소 PATH (Main 기본 환경·터미널 폴백 공통, 목업 09-09 ②)
export const FALLBACK_PATH = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

// 터미널 로그인 셸(-l) 초기화를 기다리는 시간: 넘으면 최소 PATH 셸로 다시 띄움 (목업 09-09 ②)
export const LOGIN_TIMEOUT_MS = 5_000;
