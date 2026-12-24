import type { AdeApi } from "../preload/index.mts";

// preload가 노출한 window.ade 타입 선언
declare global {
  interface Window {
    readonly ade: AdeApi;
  }
}
