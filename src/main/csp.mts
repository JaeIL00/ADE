// 콘텐츠 보안 정책 (ELECTRON_ARCHITECTURE 4.2)
type CspOptions = { dev: boolean };

// 개발 모드는 Vite HMR 웹소켓과 React Refresh 인라인 프리앰블을 허용
export const buildCsp = ({ dev }: CspOptions): string =>
  [
    "default-src 'self'",
    dev ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: ade-file:",
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    dev ? "connect-src 'self' ws://localhost:*" : "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-src 'none'",
    // default-src를 따르지 않는 지시어: 앱은 폼을 제출하지 않음 (XSS가 생겨도 폼으로 유출 불가)
    "form-action 'none'",
  ].join("; ");
