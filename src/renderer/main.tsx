import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { isSettingsHash } from "./features/settings/settings-model.mts";
import { SettingsApp } from "./features/settings/SettingsApp.tsx";
import { RsshTerminalApp } from "./features/rssh/RsshTerminalApp.tsx";
import { hasAdeBridge } from "./lib/runtime.mts";
import { startErrorReporting } from "./lib/report-error.mts";
import { startScrollActivity } from "./lib/scroll-activity.mts";
import { startAppearanceSync } from "./stores/appearance.mts";
import { startViewPrefsSync } from "./stores/view-prefs.mts";
import { startTsPrefsSync } from "./stores/ts-prefs.mts";
import { startPaletteRecentSync } from "./stores/palette-recent.mts";
import { startRepoSettingsSync } from "./stores/repo-settings.mts";
import { startPonytailSync } from "./stores/ponytail-prefs.mts";
import "./styles/theme.css";

// <html> 테마·대비·머티리얼·창 포커스 속성 동기화 (ARCH 11.2)
startAppearanceSync(hasAdeBridge());
// 잡히지 않은 오류를 앱 로그 파일로
startErrorReporting();
// 연속 크래시로 멈춘 Host (작업 화면이 다시 마운트돼도 유지)
startScrollActivity();
// 보기 선호 (Git 트리 보기·대화 간결히 보기)
startViewPrefsSync();
startTsPrefsSync();
// 팔레트 최근 명령
startPaletteRecentSync();
// 저장소 설정 (커밋 방식·PR 코드 리뷰 스킬·보호 브랜치): 지금 창의 저장소를 따라감
startRepoSettingsSync();
// ponytail 상태·선호 (설정 바 캡슐·작업 띠)
startPonytailSync();

// 파일을 창에 떨어뜨려도 페이지가 이동하지 않게 (ARCH 4.3). 첨부는 드롭 영역이 따로 처리
const blockNavigation = (event: DragEvent): void => event.preventDefault();
window.addEventListener("dragover", blockNavigation);
window.addEventListener("drop", blockNavigation);

const container = document.getElementById("root");
// 리버스 SSH 창은 같은 번들을 #ssh/<Host 이름>으로 로드 (목업 19-06)
const sshAlias = window.location.hash.startsWith("#ssh/") ? decodeURIComponent(window.location.hash.slice(5)) : null;

container &&
  createRoot(container).render(
    <StrictMode>
      {/* 설정 창은 같은 번들을 #settings(또는 #settings/항목)로 로드 (M5-04) */}
      {sshAlias !== null ? (
        <RsshTerminalApp alias={sshAlias} />
      ) : isSettingsHash(window.location.hash) ? (
        <SettingsApp />
      ) : (
        <App />
      )}
    </StrictMode>,
  );
