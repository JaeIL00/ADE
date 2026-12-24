// CDP로 앱 페이지의 격리 공간(ade-pick)에 넣는 선택 스크립트 = pick-core + 바인딩 (설계 UI-MODE-ELECTRON 5.3)
// main이 out/preload/pick-inject.cjs를 문자열로 읽어 넣으므로 require가 없어야 함
import { startPick } from "./pick-core.mts";

// main의 Runtime.addBinding이 격리 공간에만 만든 함수
declare const __adePick: (payload: string) => void;
// main이 소스 앞에 붙이는 연결 토큰: 이 스크립트 것 · 멈출 이전 스크립트 것 (pickSourceOf)
declare const __adePickToken: string;
declare const __adePickPrevious: string | null;
declare const window: { readonly top: unknown };
declare const document: {
  readonly dispatchEvent: (event: unknown) => boolean;
  readonly addEventListener: (type: string, listener: () => void, options: { readonly once: true }) => void;
};
declare const Event: new (type: string) => unknown;

// 같은 문서에 이전 연결이 넣은 스크립트(다른 격리 공간)를 멈춤: 격리 공간끼리는 DOM 이벤트만 같이 봄
// 이벤트 이름에 토큰을 넣어 앱 페이지·다른 세션이 쏴서 끄지 못하게
const TAKEOVER = "ade-pick-takeover:";

const start = (): void => {
  __adePickPrevious && document.dispatchEvent(new Event(TAKEOVER + __adePickPrevious));
  const control = startPick({ send: (message) => __adePick(JSON.stringify(message)), selectMenu: true });
  document.addEventListener(TAKEOVER + __adePickToken, control.stop, { once: true });
  // main이 Runtime.evaluate로 부르는 손잡이: 격리 공간 전역에만 (앱 쪽 전역은 따로라 보이지 않음)
  Object.assign(globalThis, { __adePickControl: control });
};

// iframe에서는 아무것도 안 함: main은 메인 frame 바인딩만 받으므로 iframe이 <select>를 가로채면 먹통이 됨
window.top === window && start();
