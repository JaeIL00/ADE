import { hasAdeBridge } from "./runtime.mts";

// log.renderer 입력 상한 (계약과 같게)
const MAX_TEXT = 20_000;

export type RendererLog = {
  readonly level: "error";
  readonly source: string;
  readonly message: string;
  readonly stack?: string;
};

// 오류 값 → 로그 항목 (길이 제한)
export const toRendererLog = (source: string, error: unknown): RendererLog => {
  const message = (error instanceof Error ? error.message : String(error)).slice(0, MAX_TEXT);
  const stack = error instanceof Error ? error.stack?.slice(0, MAX_TEXT) : undefined;
  return { level: "error", source: source.slice(0, 200), message, ...(stack ? { stack } : {}) };
};

// Renderer 오류를 앱 로그 파일로 (미리보기 등 브리지가 없으면 콘솔만)
export const reportRendererError = (source: string, error: unknown): void => {
  console.error(`[${source}]`, error);
  hasAdeBridge() && void window.ade.invoke("log.renderer", toRendererLog(source, error));
};

// 잡히지 않은 오류·Promise 거부도 기록 (앱 시작 시 한 번)
export const startErrorReporting = (): void => {
  window.addEventListener("error", (event) => reportRendererError("window.error", event.error ?? event.message));
  window.addEventListener("unhandledrejection", (event) => reportRendererError("unhandledrejection", event.reason));
};
