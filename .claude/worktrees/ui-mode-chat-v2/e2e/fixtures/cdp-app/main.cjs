// e2e용 Electron 앱 (UI 모드 Electron 프리뷰): 창을 띄우지 않고 디버깅 포트로만 조작됨
// 실행: electron main.cjs --remote-debugging-port=<포트|0> (포트는 stderr "DevTools listening on ws://…")
const { app, BrowserWindow } = require("electron");
const { join } = require("node:path");

// 사용자 작업을 방해하지 않게: Dock·앱 전환에 나타나지 않고 포커스를 뺏지 않음 (창은 show: false로만)
app.setActivationPolicy("accessory");
// 사용자의 기본 Electron 데이터 폴더를 쓰지 않음
process.env.CDP_APP_USER_DATA && app.setPath("userData", process.env.CDP_APP_USER_DATA);

app.whenReady().then(() => {
  // show: false로 처음부터 숨긴 창도 계속 그려짐 (설계 5.0)
  const win = new BrowserWindow({ width: 800, height: 600, show: false });
  win.loadFile(join(__dirname, "index.html"));
});

app.on("window-all-closed", () => app.quit());
