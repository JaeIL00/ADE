// 프리뷰 webview 페이지마다 붙는 선택 스크립트 = pick-core + ipcRenderer (설계 UI-MODE-PREVIEW 3.4·5.2)
// sandbox preload라 electron만 require 가능 → 단일 CJS 번들
import { ipcRenderer } from "electron";
import { type PinValue, startPick } from "./pick-core.mts";

// 채널 이름은 렌더러 PreviewPane과 같음
const PICK_CHANNEL = "ade:pick";

// webview는 <select> 목록을 제대로 그리므로 가로채지 않음 (E12는 CDP만)
const pick = startPick({ send: (message) => ipcRenderer.sendToHost(PICK_CHANNEL, message), selectMenu: false });

// 렌더러 → 프리뷰: 선택 상태 (dom-ready마다 다시 옴, Review Focus 1)
ipcRenderer.on("ade:pick-mode", (_event, value: unknown) => pick.setMode(value === true));
// 입력창이 닫히면 고른 대상 추적 끝
ipcRenderer.on("ade:pick-clear", () => pick.clear());
// 보낸 대상 핀
ipcRenderer.on("ade:pin", (_event, value: unknown) => pick.pin(value as PinValue));
