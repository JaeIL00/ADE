# UI 모드 — Electron 앱 프리뷰 구현 계획 (R0~R2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 디버깅 포트로 실행 중인 Electron 앱의 진짜 화면을 UI 모드 프리뷰에 실시간으로 비추고, 입력을 앱으로 넘기며, 요소 선택·영역·요청을 웹 프리뷰와 똑같이 쓴다.

**Architecture:** ADE main이 앱의 CDP 포트에 WebSocket으로 붙어(`src/main/cdp/`) 화면 전송(`Page.startScreencast`)·입력(`Input.*`)·선택 스크립트 주입(isolated world + binding)·캡처를 맡고, 렌더러와는 정해진 IPC 명령과 MainEvent로만 주고받는다. 렌더러의 `PreviewPane`은 대상 종류에 따라 기존 webview 또는 새 캔버스(`PreviewScreencast`)를 그리며, 둘을 같은 `PreviewSurface` 손잡이로 다뤄 머리·입력창·겹친 대화·요청 보내기를 공용으로 쓴다. 선택 스크립트는 통로와 떼어 `pick-core`로 만들고 webview preload와 CDP 주입 스크립트가 같이 쓴다.

**Tech Stack:** Electron 45 main(Node 내장 `WebSocket`·`fetch`), Chrome DevTools Protocol, React 19, zustand 범위 스토어, zod 4, vitest, Playwright(e2e, 마지막 한 번).

**Spec:** `docs/design/UI-MODE-ELECTRON.md` v0.2 (E1~E13, 3~7장). 바탕: `docs/design/UI-MODE-PREVIEW.md`(구현 완료), 그 계획 `docs/plans/2026-12-08-ui-mode-preview-impl.md`.

## Global Constraints

- 사용자 전역 규칙: 화살표 함수만(`function` 금지), `for`/`while` 금지(고차 함수), 불변 갱신, 주석은 한국어로 짧게, 새 TS 파일은 `.mts`/`.tsx`. 보이는 글은 한국어(설계서 문구 그대로).
- **지금 브랜치(`main`)에서 작업**. 브랜치·worktree를 만들지 않는다. 커밋은 **사용자가 승인한 뒤에만**(한국어 `[feat] …` + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`). 작업 트리에 웹 UI 모드 변경이 커밋되지 않은 채 있다 — 그 위에 쌓는다.
- 새 의존성 금지. CDP는 Node 내장 `WebSocket`·`fetch`로.
- 타입 검사는 `npm run typecheck`만. 단위 테스트 `npx vitest run <경로>`. e2e는 **맨 마지막 한 번**, 창 없이(`ADE_E2E_VISIBLE` 쓰지 않음). 화면에 창을 띄우거나 포커스를 뺏는 실행 금지 — R0 실험(Task 1)만 예외이고 메인 세션이 사용자에게 알린 뒤 한다.
- 하위 에이전트 검토는 작업마다 하지 않는다. 모든 작업이 끝난 뒤 별도 에이전트가 한 번.
- 연결은 언제나 `http://127.0.0.1:PORT`·`ws://127.0.0.1:PORT/...`. 감지 줄의 호스트는 `127.0.0.1`·`localhost`·`0.0.0.0`·`[::1]` 허용.
- 안내 명령: `npm run dev -- --remoteDebuggingPort 9339` (그 밖: `electron . --remote-debugging-port=9339`).
- 화면 전송: JPEG 품질 70, `maxWidth`·`maxHeight` = 프리뷰 크기 × devicePixelRatio, **렌더러가 그린 뒤** ack.
- 재연결: 1초마다 `/json/list`, 30초 넘으면 포기. 안내 단계: 5초까지 칩 옆 `다시 연결 중…`, 5~30초 "앱이 다시 시작되는 중이에요", 30초 넘으면 "앱이 종료됐어요" + `[다시 연결]`.
- 축소: 앱 화면 비율 유지, 확대 안 함(최대 100%), 남는 곳 여백. 머리에 `1920×1080 · 62%`.
- 합격선(E13): 1920×1080에서 입력 → 화면 반영 p95 100ms 이하, 움직이는 화면 20fps 이상, ADE 추가 CPU 한 코어 이하.
- 선택 스크립트의 격리 공간 이름 `ade-pick`, 바인딩 이름 `__adePick`.
- 설계 5.1 "숨기면 전송만 멈추고 연결 유지"는 **단순화**: 작업 공간이 숨겨지거나 UI 모드를 끄면 끊고, 돌아오면 다시 붙는다(붙기는 1초 안쪽, 고른 대상은 웹과 같이 "변경됨").

## Review Focus

1. **앱 재시작 중 사용자가 프리뷰를 클릭·입력** — 끊긴 세션에 보낸 입력이 오류 토스트를 쏟거나 새 세션에 늦게 도착하면 안 된다. 다시 연결 중엔 입력을 버린다 → Task 4 `dropsInputWhileReconnecting`.
2. **한글 조합 중 Enter·방향키** — 조합 중 keydown(`isComposing`·keyCode 229)을 앱에 넘기면 글자가 두 번 들어가거나 조합이 깨진다 → Task 6 `keyInputOf` 테스트 "조합 중 키는 넘기지 않음".
3. **스크롤된 페이지·고해상도 화면에서 고르고 보내기** — 캡처가 엉뚱한 곳을 찍으면 안 된다. 전체 화면 이미지의 픽셀 배율(Retina 2배)로 잘라야 함 → Task 3 `cropBox` 테스트.
4. **창 크기가 바뀌는 앱(사용자가 진짜 창을 늘림)** — 프레임 크기가 바뀌면 좌표 변환·입력창 위치가 다음 프레임 기준으로 다시 맞아야 한다 → Task 6 `fitLayout`/`toPage` 테스트 "프레임 크기 변경".
5. **같은 렌더러가 남의 세션 id로 명령** (다른 창·XSS) — main이 세션을 연 창(sender)과 다르면 `FORBIDDEN_SENDER` → Task 4 `rejectsOtherSender`.

---

## 파일 구조

| 파일 | 책임 |
|---|---|
| `src/shared/domain/dev-ports.mts` (수정) | `devtoolsPortsIn`, `portsIn`에서 DevTools 줄 제외, `electronHintIn` |
| `src/shared/domain/preview.mts` (수정) | `PreviewTarget` 웹/Electron 합, 후보 합치기, `PageMessageSchema`(선택 + `<select>`), `PageCommand` |
| `src/shared/domain/cdp-input.mts` (새) | 렌더러 → main 입력 메시지 zod 스키마 (`CdpInputSchema`) |
| `src/main/cdp/cdp-rules.mts` (새) | 순수 규칙: 디버거 주소 검사, page 고르기, Electron 판별, 캡처 자르기 상자, 입력 → CDP 파라미터 |
| `src/main/cdp/cdp-client.mts` (새) | WebSocket JSON-RPC 클라이언트 (WebSocket 생성자 주입) |
| `src/main/cdp/cdp-preview.mts` (새) | 세션 관리: 붙기·주입·전송·ack·입력·이동·캡처·재연결·정리, sender 묶기 |
| `src/preload/pick-core.mts` (새) | 통로 없는 선택 로직 (지금 `preview.mts` 본문) + `<select>` 가로채기(옵션) |
| `src/preload/preview.mts` (수정) | webview preload = `pick-core` + `ipcRenderer` |
| `src/preload/pick-inject.mts` (새) | CDP 주입 스크립트 = `pick-core` + 바인딩, 격리 공간 전역 `__adePickControl` |
| `src/renderer/features/preview/preview-surface.mts` (새) | `PreviewSurface` 손잡이 타입 |
| `src/renderer/features/preview/screencast-model.mts` (새) | 축소 배치·좌표 변환·마우스/키/IME 변환·재연결 단계 (순수) |
| `src/renderer/features/preview/PreviewScreencast.tsx` (새) | 캔버스 + 숨은 textarea + `<select>` 대체 목록 |
| `src/renderer/features/preview/electron-banners.mts` (새) | 배너·토스트 고르기 (순수) |
| 기존 수정 | `PreviewPane.tsx`(surface 분기), `PreviewHeader.tsx`(칩·포커스 표시·⋯), `preview-model.mts`(대상 합·후보), `dev-ports.mts` 스토어, `main.contract.mts`(IPC·MainEvent), `ipc.mts`·`index.mts`(연결·정리), `electron.vite.config.mts`(`pick-inject` 입구), `ui-request.mts`(화면 줄) |

---

## R0 — 실험

### Task 1: R0 실험과 설계서 기록 — 끝 (2026-12-08, 결과는 설계서 5.0)

**메인 세션이 사용자에게 "창이 잠깐 화면에 뜹니다"라고 알린 뒤** 실행한다(하위 에이전트에 넘기지 않음).

**Files:**
- Create: 스크래치패드 `cdp-r0/`(커밋 안 함) — `main.cjs`(실험 앱), `probe.mjs`(CDP 측정)
- Modify: `docs/design/UI-MODE-ELECTRON.md` 5.0·6장

- [ ] **Step 1:** 실험 앱: 1920×1080 창, 0.05초마다 바뀌는 카운터 + `<input>` + `<select>` + 우클릭 대상. `win.showInactive()`로 보인 뒤 실험 단계마다 가림(다른 창을 위에) → 최소화 → 복원. Electron 45(`node_modules/.bin/electron`)와 41(`../next-x-ray-application/modules/electron/node_modules/.bin/electron`) 둘 다.
- [ ] **Step 2:** `probe.mjs`가 단계마다 3초씩 프레임 수, `captureScreenshot` 응답 여부를 적는다.
- [ ] **Step 3:** 입력 지연: `dispatchMouseEvent` 클릭 → 페이지가 색을 바꿈 → 그 색이 담긴 첫 프레임까지 시간, 100회 p95. ADE 쪽 CPU는 `process.cpuUsage` 차이.
- [ ] **Step 4:** `imeSetComposition("ㅎ"→"하"→"한")` 중 입력칸 값·화면, `insertText` 마무리. `dispatchKeyEvent`에 `commands: ["selectAll"]`·`["copy"]`·`["paste"]` 동작. `Page.addScriptToEvaluateOnNewDocument({worldName:"ade-pick"})` + `Runtime.addBinding({executionContextName:"ade-pick"})` + 페이지 JS에서 `window.__adePick`이 `undefined`인지. 우클릭(`button:"right"`)이 진짜 창 메뉴를 띄우는지. 앱 종료 → 같은 포트로 다시 실행 → `/json/list` 새 page.
- [ ] **Step 5:** 결과를 설계서 5.0 "확인한 것"으로 옮기고 6장 "진짜 창 최소화·가려짐" 줄을 결과로 바꾼다. 가려진 창에서 프레임이 멈추면 안내 명령에 붙일 Chromium 스위치를 정해 `ELECTRON_RUN_HINT`(Task 7) 값으로 적는다. E13을 못 넘으면 품질·해상도 조정값을 적고, 그래도 못 넘으면 **멈추고 사용자에게 보고**.

---

## R1 — 연결·화면·조작

### Task 2: 감지 규칙과 스토어

**Files:**
- Modify: `src/shared/domain/dev-ports.mts`, `src/renderer/stores/dev-ports.mts`
- Modify: `src/shared/domain/jobs.mts` (작업 출력에서도 감지)
- Test: `src/shared/domain/dev-ports.test.mts`, `src/shared/domain/jobs.test.mts`

**Interfaces:**
- Produces:
  - `devtoolsPortsIn(text: string): readonly number[]` — `DevTools listening on ws://(127.0.0.1|localhost|0.0.0.0|[::1]):PORT/` (색 코드 제거 후)
  - `portsIn(text)`는 그 줄의 포트를 **빼고** 돌려줌
  - `electronHintIn(text: string): boolean` — `electron-vite` 또는 `electron renderer process` 포함(대소문자 무시)
  - 스토어 `useDevPorts`: `{ ports, debugPorts: readonly number[], electronSeen: boolean }`; `notePtyOutput`가 셋 다 갱신(`addPorts` 재사용)
  - `devtoolsPortOf(text: string): number | null` (jobs) — 작업 출력용, 첫 매치

- [ ] **Step 1: 실패하는 테스트**

```ts
it("DevTools 줄은 디버깅 포트로만", () => {
  const line = "DevTools listening on ws://0.0.0.0:9222/devtools/browser/abc\n  ➜  Local:   http://localhost:5173/";
  expect(devtoolsPortsIn(line)).toEqual([9222]);
  expect(portsIn(line)).toEqual([5173]);
});
it("127.0.0.1·localhost·[::1]도", () =>
  expect(devtoolsPortsIn("DevTools listening on ws://[::1]:9339/devtools/browser/x")).toEqual([9339]));
it("electron-vite 흔적", () => {
  expect(electronHintIn("dev server running for the electron renderer process at:")).toBe(true);
  expect(electronHintIn("VITE v6 ready")).toBe(false);
});
```

- [ ] **Step 2:** `npx vitest run src/shared/domain/dev-ports.test.mts` → FAIL
- [ ] **Step 3:** 구현. `portsIn`은 DevTools 줄을 지운 텍스트에서 찾는다.
- [ ] **Step 4:** 같은 명령 → PASS, 기존 dev-ports·jobs 테스트도 PASS

### Task 3: CDP 규칙과 클라이언트 (main)

**Files:**
- Create: `src/main/cdp/cdp-rules.mts`, `src/main/cdp/cdp-client.mts`, `src/shared/domain/cdp-input.mts`
- Test: `src/main/cdp/cdp-rules.test.mts`, `src/main/cdp/cdp-client.test.mts`

**Interfaces:**
- Produces (`cdp-input.mts`, Task 4·6이 씀):
  ```ts
  CdpInput =
    | { kind: "mouse"; type: "mouseMoved" | "mousePressed" | "mouseReleased"; x: number; y: number; button: "none" | "left" | "middle" | "right"; buttons: number; clickCount: number; modifiers: number }
    | { kind: "wheel"; x: number; y: number; deltaX: number; deltaY: number; modifiers: number }
    | { kind: "key"; type: "keyDown" | "rawKeyDown" | "keyUp" | "char"; key: string /* ≤32 */; code: string /* ≤32 */; keyCode: number; text: string /* ≤8 */; modifiers: number; commands: string[] /* ≤4, 각 ≤32 */ }
    | { kind: "text"; text: string /* ≤2000 */ }                       // insertText (조합 끝)
    | { kind: "ime"; text: string /* ≤200 */; selectionStart: number; selectionEnd: number }
  ```
  좌표는 앱 CSS px, 0~100000. `CdpInputSchema`(zod).
- Produces (`cdp-rules.mts`):
  - `type CdpPage = { readonly id: string; readonly title: string; readonly url: string; readonly webSocketDebuggerUrl: string }`
  - `pagesOf(list: unknown): readonly CdpPage[]` — `type === "page"`, `devtools://` 제외, 모양이 틀린 항목은 버림
  - `debuggerUrlAllowed(wsUrl: string, port: number): boolean` — `ws:`, 호스트 `127.0.0.1`·`localhost`, 포트 일치
  - `isElectronVersion(json: unknown): boolean` — `User-Agent`에 `Electron/`
  - `reconnectPage(pages: readonly CdpPage[], lastUrl: string | null): CdpPage | null` — origin + pathname 같은 것, 없으면 첫 page
  - `cropBox(rect: Rect, image: Size, viewport: Size): Rect` — 화면 좌표 사각형 × (이미지 폭 ÷ 화면 CSS 폭), 정수로 반올림, 이미지 밖은 잘라 냄 (설계 5.4: clip 쓰지 않음)
  - `cdpParamsOf(input: CdpInput): { readonly method: string; readonly params: Record<string, unknown> }` — mouse/wheel → `Input.dispatchMouseEvent`(wheel은 `type:"mouseWheel"`), key → `Input.dispatchKeyEvent`(`windowsVirtualKeyCode: keyCode`), text → `Input.insertText`, ime → `Input.imeSetComposition`
- Produces (`cdp-client.mts`):
  - `type CdpClient = { send: (method: string, params?: object) => Promise<unknown>; on: (listener: (method: string, params: unknown) => void) => () => void; close: () => void; closed: Promise<void> }`
  - `connectCdp(wsUrl: string, make: (url: string) => WebSocketLike = (url) => new WebSocket(url)): Promise<CdpClient>` — id 증가, 응답 `error`면 reject, 소켓이 닫히면 대기 중인 요청 모두 reject + `closed` resolve

- [ ] **Step 1: 실패하는 테스트**

```ts
it("다른 호스트·포트의 디버거 주소는 거부", () => {
  expect(debuggerUrlAllowed("ws://127.0.0.1:9222/devtools/page/A", 9222)).toBe(true);
  expect(debuggerUrlAllowed("ws://10.0.0.5:9222/devtools/page/A", 9222)).toBe(false);
  expect(debuggerUrlAllowed("ws://127.0.0.1:9333/devtools/page/A", 9222)).toBe(false);
});
it("Electron은 User-Agent로", () => {
  expect(isElectronVersion({ Browser: "Chrome/156", "User-Agent": "… Electron/45.0.0 …" })).toBe(true);
  expect(isElectronVersion({ Browser: "Chrome/156", "User-Agent": "… Chrome/156 Safari" })).toBe(false);
});
it("재연결은 같은 화면 주소의 page", () => {
  const pages = [page("a", "http://localhost:5173/#/settings"), page("b", "http://localhost:5173/")];
  expect(reconnectPage(pages, "http://localhost:5173/")?.id).toBe("b");
  expect(reconnectPage(pages, "http://other/")?.id).toBe("a");
});
it("Retina 2배 이미지에서 자르기 (Review Focus 3)", () =>
  expect(cropBox({ x: 10, y: 20, width: 100, height: 40 }, { width: 3840, height: 2096 }, { width: 1920, height: 1048 })).toEqual({ x: 20, y: 40, width: 200, height: 80 }));
it("화면 밖으로 나간 부분은 잘라 냄", () =>
  expect(cropBox({ x: 1900, y: 0, width: 100, height: 10 }, { width: 1920, height: 1048 }, { width: 1920, height: 1048 })).toEqual({ x: 1900, y: 0, width: 20, height: 10 }));
it("devtools:// 와 page 아닌 대상은 뺌", () =>
  expect(pagesOf([{ type: "page", id: "1", title: "t", url: "devtools://x", webSocketDebuggerUrl: "ws://…" }, { type: "worker" }])).toEqual([]));
// cdp-client: 가짜 WebSocket으로 요청/응답 짝, error 응답 reject, 닫히면 대기 요청 reject
```

- [ ] **Step 2:** `npx vitest run src/main/cdp` → FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** 같은 명령 → PASS

### Task 4: 세션 관리와 IPC (main)

**Files:**
- Create: `src/main/cdp/cdp-preview.mts`
- Modify: `src/shared/ipc/main.contract.mts`, `src/main/ipc.mts`, `src/main/index.mts`(앱 종료 때 모두 닫기)
- Test: `src/main/cdp/cdp-preview.test.mts`

**Interfaces:**
- Consumes: Task 3 전부. `PageMessageSchema`·`PageCommand`(Task 8이 만들지만 **이 작업에서 타입 자리만** `preview.mts`에 먼저 추가: `PageMessageSchema = PickMessageSchema` 그대로, `PageCommand = { type: "mode"; on: boolean } | { type: "clear" } | { type: "pin"; rect: Rect; state: "active" | "done" | "clear" }`; Task 8이 `select` 종류를 더함).
- Produces — IPC 명령(`main.contract.mts`):
  - `"preview.cdp.targets"`: `{ port }` → `{ electron: boolean; pages: { id, title, url }[] }` (접속 실패면 `HANDLER_FAILED`)
  - `"preview.cdp.connect"`: `{ port, pageId: string | null, maxWidth, maxHeight }` → `{ sessionId, pageId, title, url }`
  - `"preview.cdp.disconnect"`: `{ sessionId }` → `{}`
  - `"preview.cdp.frameAck"`: `{ sessionId, frameId: number }` → `{}`
  - `"preview.cdp.resize"`: `{ sessionId, maxWidth, maxHeight }` → `{}` (전송 다시 시작)
  - `"preview.cdp.input"`: `{ sessionId, input: CdpInputSchema }` → `{}`
  - `"preview.cdp.page"`: `{ sessionId, command: PageCommandSchema }` → `{}`
  - `"preview.cdp.navigate"`: `{ sessionId, action: "back" | "forward" | "reload" } | { sessionId, path: string /* ≤2000, "/"로 시작 */ }` → `{}` (`path`는 지금 page origin에 붙여 `Page.navigate`)
  - `"preview.cdp.capture"`: `{ sessionId, rect: RectSchema }` → `{ data, width, height }`
- Produces — MainEvent:
  - `{ type: "preview.cdp.frame"; sessionId; frameId: number; data: Uint8Array; width: number; height: number }` (width·height = 앱 화면 CSS 크기 `metadata.deviceWidth·deviceHeight`)
  - `{ type: "preview.cdp.page"; sessionId; message: PageMessage }` (main에서 스키마 통과한 것만)
  - `{ type: "preview.cdp.state"; sessionId; state: "connected" | "reconnecting" | "closed"; title: string; url: string }`
- 규칙:
  - 세션은 연 sender(`event.sender.id`)에 묶임. 다른 sender의 명령 → `FORBIDDEN_SENDER`. sender가 파괴되면 그 세션들 정리.
  - 붙을 때 순서: `Page.enable` → `Runtime.enable` → `Emulation.setFocusEmulationEnabled({enabled:true})` → 주입(Task 8 전까지는 건너뜀) → `Page.startScreencast({format:"jpeg",quality:70,maxWidth,maxHeight})`.
  - 소켓이 닫히면 `reconnecting` 보내고 1초마다 `/json/list` → `reconnectPage`로 다시 붙음(같은 sessionId 유지), 30초 넘으면 `closed`. 그동안 온 `input`·`page`·`navigate`는 **조용히 버림**(`ok({})`).
  - 정리: `Emulation.setFocusEmulationEnabled({enabled:false})`, `Page.stopScreencast`, 소켓 닫기.
  - 테스트용으로 `createCdpPreview(deps: { fetchJson, connect, now, setTimer, send })` 팩토리, `ipc.mts`는 실제 의존성으로 하나 만들어 씀.

- [ ] **Step 1: 실패하는 테스트** (가짜 `connect`·`fetchJson`·타이머)
  - `connectsAndStartsScreencast`: 붙은 뒤 보낸 메서드 순서가 위와 같음
  - `forwardsFrameAndAcksOnlyAfterRenderer`: `Page.screencastFrame` → MainEvent `preview.cdp.frame`, `frameAck` IPC 전에는 `Page.screencastFrameAck`를 안 보냄
  - `rejectsOtherSender` (Review Focus 5): sender 2가 sender 1의 sessionId로 `input` → `FORBIDDEN_SENDER`
  - `dropsInputWhileReconnecting` (Review Focus 1): 소켓 닫힘 → `reconnecting` 이벤트, `input` → `ok`이지만 어떤 소켓에도 안 보냄 → 새 page 붙음 → `connected`
  - `givesUpAfter30s`: 30초 동안 page 없음 → `closed`
  - `refusesForeignDebuggerUrl`: `/json/list`의 주소가 다른 호스트면 connect 실패
- [ ] **Step 2:** `npx vitest run src/main/cdp/cdp-preview.test.mts` → FAIL
- [ ] **Step 3:** 구현 + 계약·`ipc.mts` 연결(`preview.capture`와 같은 자리), `index.mts` 종료 시 `closeAll()`
- [ ] **Step 4:** 같은 명령 → PASS, `npm run typecheck` → 오류 0

### Task 5: 대상 모델 (웹/Electron)

**Files:**
- Modify: `src/shared/domain/preview.mts`, `src/renderer/features/preview/preview-model.mts`, `PreviewPane.tsx`·`PreviewHeader.tsx`(타입 맞추기만)
- Test: `src/shared/domain/preview.test.mts`, `src/renderer/features/preview/preview-model.test.mts`

**Interfaces:**
- Produces:
  - `type WebTarget = { readonly kind: "web"; readonly port: number; readonly path: string }`
  - `type ElectronTarget = { readonly kind: "electron"; readonly port: number; readonly pageId: string | null }`
  - `type PreviewTarget = WebTarget | ElectronTarget` (기존 `PreviewTarget` 쓰는 곳은 `WebTarget`로 바꾸거나 `kind`로 분기). `previewUrlOf(target: WebTarget)`.
  - `previewTargets(input: { webPorts: readonly number[]; debugPorts: readonly number[]; hiddenWebPorts: readonly number[] }): readonly PreviewTarget[]` — 웹 후보 뒤에 Electron 후보(최근이 뒤), `hiddenWebPorts`의 웹 후보는 뺌(E10)
  - `effectiveTarget(state, candidates: readonly PreviewTarget[])` — 고른 대상이 살아 있으면 그것, 아니면 **살아 있는 Electron 후보 중 최근**, 없으면 웹 중 최근(E10). `dead`는 포트 목록 그대로.
  - `hiddenWebPortsOf(pageUrls: readonly string[]): readonly number[]` — Electron page 주소의 루프백 포트
  - `targetOfInput(text, current)`는 그대로 `WebTarget | null`; 숫자만 넣은 경우 PreviewPane이 먼저 `preview.cdp.targets`로 물어 응답하면 `ElectronTarget`(판별 없이, 설계 5.1)
  - 리듀서: `navigate` 액션은 `PreviewTarget`을 받음. 작업 공간마다 마지막 대상 기억은 그대로.

- [ ] **Step 1: 실패하는 테스트**

```ts
it("Electron 후보가 있으면 그것이 우선 (E10)", () => {
  const candidates = previewTargets({ webPorts: [5173], debugPorts: [9222], hiddenWebPorts: [] });
  expect(effectiveTarget({ target: null, dead: [] }, candidates)).toEqual({ kind: "electron", port: 9222, pageId: null });
});
it("Electron 앱 화면 서버 포트는 웹 후보에서 뺌", () =>
  expect(previewTargets({ webPorts: [5173, 3000], debugPorts: [9222], hiddenWebPorts: hiddenWebPortsOf(["http://localhost:5173/#/"]) }))
    .toEqual([{ kind: "web", port: 3000, path: "/" }, { kind: "electron", port: 9222, pageId: null }]));
it("죽은 Electron 포트면 웹으로", () =>
  expect(effectiveTarget({ target: null, dead: [9222] }, previewTargets({ webPorts: [5173], debugPorts: [9222], hiddenWebPorts: [] }))?.kind).toBe("web"));
```

- [ ] **Step 2:** FAIL 확인 → **Step 3:** 구현(기존 웹 테스트가 `kind: "web"`로 통과하게 고침) → **Step 4:** `npx vitest run src/shared/domain/preview.test.mts src/renderer/features/preview` PASS, `npm run typecheck` 0

### Task 6: 캔버스 화면과 입력 (`PreviewScreencast`)

**Files:**
- Create: `src/renderer/features/preview/screencast-model.mts`, `src/renderer/features/preview/preview-surface.mts`, `src/renderer/features/preview/PreviewScreencast.tsx`
- Modify: `PreviewPane.tsx`(대상 종류로 분기, webview도 `PreviewSurface`로), `PreviewHeader.tsx`
- Test: `src/renderer/features/preview/screencast-model.test.mts`

**Interfaces:**
- Consumes: Task 4 IPC·MainEvent, Task 5 대상, `isGlobalShortcut`(`src/shared/shortcuts.mts`)
- Produces (`preview-surface.mts`):
  ```ts
  type PreviewSurface = {
    readonly back: () => void; readonly forward: () => void; readonly reload: () => void;
    readonly goPath: (path: string) => void;
    readonly command: (command: PageCommand) => void;            // 선택 상태·지우기·핀 (webview는 기존 채널로)
    readonly capture: (rect: Rect) => Promise<{ data: string; width: number; height: number } | null>; // rect는 앱 화면 좌표
    readonly viewport: () => Size;                                // 앱 화면 CSS 크기
    readonly toPane: (rect: Rect) => Rect;                        // 앱 좌표 → 프리뷰 칸 좌표 (webview는 그대로)
  };
  ```
  `PreviewWebview`와 `PreviewScreencast`는 같은 콜백(`onReady`, `onNavigate(url)`, `onFail`, `onPick(PickMessage)`)과 `ref: RefObject<PreviewSurface | null>`를 받는다. `PreviewScreencast`는 추가로 `onState(state, title)`.
- Produces (`screencast-model.mts`):
  - `fitLayout(frame: Size, pane: Size): { scale: number; x: number; y: number; width: number; height: number }` — 비율 유지, `scale ≤ 1`, 가운데
  - `toPage(point: Point, layout): Point | null` (여백이면 null), `toPane(rect: Rect, layout): Rect`
  - `mouseInputOf(e: { type; clientX; clientY; button; buttons; detail; altKey; ctrlKey; metaKey; shiftKey }, layout, paneOrigin: Point): CdpInput | null`
  - `modifiersOf(e): number` — Alt 1, Ctrl 2, Meta 4, Shift 8 (CDP)
  - `keyInputOf(e: { type: "keydown" | "keyup"; key; code; keyCode; isComposing; repeat; altKey; ctrlKey; metaKey; shiftKey }, mac: boolean): { readonly forward: readonly CdpInput[]; readonly keepForAde: boolean }` — `keepForAde`면 렌더러는 `preventDefault`하지 않고 넘기지도 않음(메뉴가 받음). 규칙: 조합 중(`isComposing` 또는 keyCode 229) → 아무것도 안 함, `isGlobalShortcut` → keepForAde, 편집 키(⌘A·C·V·X·Z·⇧⌘Z, mac) → `rawKeyDown` + `commands`, 글자 키 → `keyDown`(text 포함), 나머지 → `rawKeyDown`, keyup → `keyUp`
  - `reconnectStage(elapsedMs: number): "quiet" | "restarting" | "gone"` — 5000·30000 경계
- 화면(설계 4.1·4.2): 캔버스에 `createImageBitmap(new Blob([data],{type:"image/jpeg"}))`로 그린 뒤 `frameAck`. 프레임 크기가 바뀌면 배치 다시 계산. 칸 크기가 바뀌면 `preview.cdp.resize`. 캔버스 클릭 → 숨은 textarea 포커스(`aria-label="앱 조작"`), 포커스 중이면 테두리 강조 + 머리 `키 입력 → 앱`, 아니면 `클릭해 앱 조작`. `mouseMoved`는 `requestAnimationFrame`당 한 번. IME: `compositionupdate` → `ime`, `compositionend` → `text`. 머리: 칩 `⚡ 창 제목`(아이콘 `zap` 없으면 기존 아이콘 중 하나 추가), 오른쪽 작은 글씨 `1920×1080 · 62%`, ⋯의 `프리뷰 로그인 정보 지우기`는 Electron에서 숨김, `연결 끊기` 추가. 머리 순서는 웹과 같음.
- 언마운트(작업 공간 숨김·UI 모드 끔·대상 변경) → `disconnect`.
- 후보 확인(PreviewPane): **자동 감지한** 디버깅 포트마다 `preview.cdp.targets`를 한 번 불러 `electron: false`거나 실패면 `portDead`, 성공이면 page 주소들로 `hiddenWebPortsOf`를 계산해 `previewTargets`에 넘김. 직접 넣은 포트는 `electron` 값을 보지 않음.
- `PreviewScreencast`는 `select` 메시지를 직접 처리하고(Task 9), 나머지 `PickMessage`만 `onPick`으로 넘김.
- 경로 칸: Electron 대상이면 page url의 `pathname + search + hash`를 보여 주고, 고쳐서 Enter면 `surface.goPath`.

- [ ] **Step 1: 실패하는 테스트**

```ts
it("축소만, 가운데 (E5)", () =>
  expect(fitLayout({ width: 1920, height: 1080 }, { width: 960, height: 800 })).toEqual({ scale: 0.5, x: 0, y: 130, width: 960, height: 540 }));
it("작은 앱은 확대하지 않음", () => expect(fitLayout({ width: 400, height: 300 }, { width: 960, height: 800 }).scale).toBe(1));
it("프레임 크기가 바뀌면 좌표도 (Review Focus 4)", () => {
  const before = fitLayout({ width: 1920, height: 1080 }, { width: 960, height: 800 });
  const after = fitLayout({ width: 1280, height: 720 }, { width: 960, height: 800 });
  expect(toPage({ x: 480, y: 400 }, before)).toEqual({ x: 960, y: 540 });
  expect(toPage({ x: 480, y: 400 }, after)).toEqual({ x: 640, y: 360 });
  expect(toPage({ x: 10, y: 10 }, before)).toBeNull();
});
it("조합 중 키는 넘기지 않음 (Review Focus 2)", () =>
  expect(keyInputOf({ ...key("Enter"), isComposing: true }, true)).toEqual({ forward: [], keepForAde: false }));
it("ADE 단축키는 ADE에 (⌘⇧I)", () =>
  expect(keyInputOf({ ...key("I", "KeyI"), metaKey: true, shiftKey: true }, true).keepForAde).toBe(true));
it("⌘C는 copy 명령으로 앱에", () =>
  expect(keyInputOf({ ...key("c", "KeyC"), metaKey: true }, true).forward[0]).toMatchObject({ kind: "key", type: "rawKeyDown", commands: ["copy"] }));
it("재연결 단계", () => expect([4999, 5000, 30000].map(reconnectStage)).toEqual(["quiet", "restarting", "gone"]));
```

- [ ] **Step 2:** FAIL 확인 → **Step 3:** 구현(모델 → 컴포넌트 → PreviewPane 분기) → **Step 4:** `npx vitest run src/renderer/features/preview` PASS, `npm run typecheck`·`npm run lint` 0

### Task 7: 배너·토스트 (설계 3장·4.3·4.4)

**Files:**
- Create: `src/renderer/features/preview/electron-banners.mts`
- Modify: `PreviewPane.tsx`, `PreviewScreencast.tsx`
- Test: `src/renderer/features/preview/electron-banners.test.mts`

**Interfaces:**
- Produces:
  - `ELECTRON_RUN_COMMAND = "npm run dev -- --remoteDebuggingPort 9339"` (R0: 추가 스위치 필요 없음)
  - `bannerOf(input: { target: PreviewTarget | null; electronSeen: boolean; stage: "quiet" | "restarting" | "gone" | null }): "noTarget" | "electronHint" | "restarting" | "gone" | null` — 대상 없음 → `noTarget`(웹 배너 + Electron 배너 둘), 웹 대상 + `electronSeen` → `electronHint`, Electron + stage
  - `firstConnectToast`·`nativeWindowToast`는 세션(sessionId)마다 한 번: `shouldToast(shown: ReadonlySet<string>, sessionId: string): boolean`
- 문구(설계서 그대로):
  - noTarget Electron 배너: "Electron 앱을 보려면 디버깅 포트로 실행하세요" + 명령 + `[복사]` + "실행하면 여기서 자동으로 연결돼요"
  - electronHint: "Electron 앱의 화면만 열려서 비어 보일 수 있어요. 디버깅 포트로 다시 실행하면 앱 그대로 보여요" + `[복사]`
  - restarting: 화면 위 "앱이 다시 시작되는 중이에요", gone: "앱이 종료됐어요" + `[다시 연결]`, quiet: 칩 옆 `다시 연결 중…`(Spinner)
  - 첫 연결 토스트: "<창 제목>에 연결됐어요 · 앱 창은 뒤로 보내거나 최소화해 두세요"
  - 진짜 창 토스트: 연결 중 캔버스에 포커스가 있다가 `window.focusChanged(false)`가 오면 "앱 창에서 열렸어요 · 끝나면 ADE로 돌아오세요"
  - 배너 ⓘ: "디버깅 포트는 개발할 때만 여세요 — 같은 컴퓨터의 다른 프로그램도 이 포트로 앱을 조종할 수 있어요"
  - `[복사]`는 기존 `clipboard.writeText` IPC

- [ ] **Step 1:** 테스트: `bannerOf` 네 경우 + `shouldToast` 두 번째는 false → FAIL
- [ ] **Step 2:** 구현 → `npx vitest run src/renderer/features/preview` PASS

### Task 8: 선택 코드 공용화와 CDP 주입

**Files:**
- Create: `src/preload/pick-core.mts`, `src/preload/pick-inject.mts`
- Modify: `src/preload/preview.mts`(얇게), `electron.vite.config.mts`(preload 입구 `pick-inject` 추가 → `out/preload/pick-inject.cjs`), `src/shared/domain/preview.mts`(`PageMessageSchema`·`PageCommandSchema`에 select 추가), `src/main/cdp/cdp-preview.mts`(주입·바인딩·`page` 명령)
- Test: `src/preload/pick-core.test.mts`(가짜 DOM 최소), `src/main/cdp/cdp-preview.test.mts`(주입 순서), `src/shared/domain/preview.test.mts`

**Interfaces:**
- Produces:
  - `startPick(transport: { readonly send: (message: PageMessage) => void; readonly selectMenu: boolean }): { readonly setMode: (on: boolean) => void; readonly clear: () => void; readonly pin: (pin: { rect: Rect; state: "active" | "done" | "clear" }) => void; readonly selectValue: (index: number) => void }` — 지금 `preview.mts`의 동작을 그대로(⌥·Enter·Esc·화살표·드래그·moved·stale·핀·편집칸 ⌥ 무시·키보드 고름은 click 안 삼킴)
  - `PageMessage = PickMessage | { kind: "select"; rect: Rect; options: { label: string /* ≤200 */; disabled: boolean }[] /* ≤500 */; selectedIndex: number }`
  - `PageCommand`에 `{ type: "selectValue"; index: number }` 추가
  - `pick-inject.mts`: `startPick({ send: (m) => __adePick(JSON.stringify(m)), selectMenu: true })` 결과를 격리 공간 전역 `__adePickControl`에 둠. 앱 쪽 전역은 만들지 않음.
  - main 주입(설계 5.3): 붙을 때 `Runtime.addBinding({ name: "__adePick", executionContextName: "ade-pick" })` → `Page.addScriptToEvaluateOnNewDocument({ source, worldName: "ade-pick" })` → `Page.createIsolatedWorld({ frameId: <메인 frame>, worldName: "ade-pick" })` 후 그 context에 `Runtime.evaluate(source)`. `source`는 `out/preload/pick-inject.cjs`를 읽은 문자열(main 시작 때 한 번). `Runtime.bindingCalled`(name `__adePick`) → `JSON.parse` → `PageMessageSchema.safeParse` 통과만 MainEvent. `page` 명령 → 격리 context에서 `__adePickControl.<함수>(<JSON 값>)` evaluate. 새 문서가 뜨면(`Runtime.executionContextCreated`에 `name === "ade-pick"`) 그 context id를 기억.
- `<select>`(E12): `selectMenu: true`일 때만, 선택 상태가 **아닐 때** `<select>`의 `mousedown`(왼쪽 버튼)과, 포커스된 `<select>`의 Space·Enter·⌥↓ keydown을 막고 `select` 메시지. `selectValue(i)` → 네이티브 value setter(`Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "selectedIndex").set`)로 바꾸고 `input`·`change`(bubbles) 발생. 웹 preload는 `selectMenu: false`.

- [ ] **Step 1: 실패하는 테스트**
  - `pick-core`: `selectMenu: false`면 `<select>` mousedown을 막지 않음, `true`면 막고 `select` 메시지(옵션·selectedIndex)
  - `cdp-preview`: 붙을 때 `addBinding` → `addScriptToEvaluateOnNewDocument`(worldName `ade-pick`) → `createIsolatedWorld` → `startScreencast` 순서; 모양이 틀린 `bindingCalled`는 버림; 길이 넘는 옵션 목록은 버림
- [ ] **Step 2:** FAIL → **Step 3:** 구현(`preview.mts`는 `startPick` + `ipcRenderer` 연결만 남김) → **Step 4:** `npx vitest run src/preload src/main/cdp src/shared/domain` PASS, `npm run build` 성공하고 `out/preload/pick-inject.cjs`에 `require(`가 없음

### Task 9: `<select>` 대체 목록 (E12)

**Files:**
- Modify: `PreviewScreencast.tsx`
- Test: `screencast-model.test.mts`

**Interfaces:**
- Consumes: Task 8 `select` 메시지·`selectValue` 명령, `components/ui/Menu`
- Produces: `selectMenuAnchor(rect: Rect, layout): Rect` (= `toPane`, 칸 밖이면 가장자리로 밀기)
- 동작: `select` 메시지 → 그 자리(앵커)에 Menu, 옵션 라벨·비활성·현재 값 표시, 고르면 `command({ type: "selectValue", index })`, Esc·바깥 클릭이면 닫기만. 옵션 500개 넘는 목록은 메시지 단계에서 버려지므로 진짜 창 동작(알려진 한계).

- [ ] **Step 1:** `selectMenuAnchor` 테스트(오른쪽 아래 끝 대상 → 칸 안으로) FAIL → **Step 2:** 구현 → PASS

---

## R2 — 선택·영역·요청

### Task 10: Electron 대상에서 고르고 보내기

**Files:**
- Modify: `PreviewPane.tsx`(보내기 흐름이 `PreviewSurface`만 씀), `PreviewScreencast.tsx`, `src/shared/domain/ui-request.mts`, `src/main/cdp/cdp-preview.mts`(capture)
- Test: `src/shared/domain/ui-request.test.mts`, `src/main/cdp/cdp-preview.test.mts`

**Interfaces:**
- Consumes: `PreviewSurface`(Task 6), `cropBox`(Task 3)
- Produces:
  - `UiRequestInput`에 `app?: { readonly title: string }` — 있으면 `- 화면: Electron 앱 · <title> · <url> (창 <w>×<h>)`, 없으면 기존 줄. `parseUiRequest`는 두 형식 모두 읽음.
  - main `capture`(설계 5.4): `Page.captureScreenshot({ format: "png" })`(**clip 없이** 전체) → `nativeImage.createFromBuffer` → `crop(cropBox(captureRect(rect, viewport), image.getSize(), viewport))` → PNG base64. 3초 안에 응답 없으면 세션이 가진 **마지막 프레임 JPEG**로 같은 자르기. 세션은 마지막 프레임 바이트와 앱 화면 크기를 기억한다(Task 4에서 프레임 받을 때 저장).
  - PickInput 위치: `placeInput(surface.toPane(pick.rect), kind, bounds)`. 핀·선택 상태·지우기는 `surface.command`.
  - 렌더러 `onState("connected")`(새 문서·재연결 포함)마다 `pickStale` + 선택 상태 다시 보냄(웹 `onReady`와 같은 규칙).

- [ ] **Step 1: 실패하는 테스트**

```ts
it("Electron 화면 줄", () =>
  expect(buildUiRequest({ ...input, app: { title: "Next X-Ray" }, url: "http://localhost:5173/#/inspection", viewport: { width: 1920, height: 1080 } }))
    .toContain("- 화면: Electron 앱 · Next X-Ray · http://localhost:5173/#/inspection (창 1920×1080)"));
it("다시 읽기", () => expect(parseUiRequest(buildUiRequest({ ...input, app: { title: "X" } }))?.url).toBe(input.url));
// cdp-preview: capture가 clip 없이 captureScreenshot을 부르고 잘라서 돌려줌, captureScreenshot이 3초 넘게 응답 없으면 마지막 프레임으로
```

- [ ] **Step 2:** FAIL → **Step 3:** 구현 → **Step 4:** `npx vitest run src/shared/domain src/main/cdp src/renderer/features/preview` PASS

### Task 11: e2e·전체 검사·설계서 기록

**Files:**
- Create: `e2e/fixtures/cdp-app/main.cjs`(실험 앱: `show: false`, `--remote-debugging-port=0`, 카운터·버튼·`<input>`·`<select>`), `e2e/ui-mode-electron.e2e.mts`
- Modify: `docs/design/UI-MODE-ELECTRON.md`(상태 "구현 완료", 11장 구현 기록·알려진 한계)

- [ ] **Step 1:** e2e: 테스트가 `node_modules/.bin/electron e2e/fixtures/cdp-app/main.cjs`를 띄우고 stderr의 `DevTools listening on ws://127.0.0.1:PORT`에서 포트를 읽음 → ADE ⌘⇧I → 주소 칸에 포트 → 칩 `⚡`·캔버스에 프레임 → 캔버스 클릭으로 앱 버튼(앱 `document.title` 바뀜을 CDP로 확인) → 입력칸 포커스 후 숨은 textarea에 `insertText`("한글") → 앱 입력값 `한글` → `<select>` 클릭 → ADE 목록에서 두 번째 → 앱 값 바뀜 → ⌘⇧C + 버튼 클릭 → PickInput `<button>` → Enter → AutoRequestBlock "UI 선택" + 이미지, 요청 글에 `Electron 앱 ·` → 앱 종료 후 같은 포트로 다시 실행 → `다시 연결 중…` 뒤 화면 복귀. 끝나면 앱 프로세스 정리.
- [ ] **Step 2:** `npm run verify`(알려진 실패: `setup-script.test.mts` 환경 문제, 이미 커밋된 파일의 format 경고) → 새로 생긴 실패 0
- [ ] **Step 3:** `npm run e2e -- e2e/ui-mode-electron.e2e.mts e2e/ui-mode.e2e.mts` PASS, 그 뒤 전체 `npm run e2e` 한 번 — 알려진 6개 외 새 실패 0
- [ ] **Step 4:** 설계서 기록 + 마지막 `npm run build`(일반 빌드), 임시 파일 정리
- [ ] **Step 5:** 커밋은 사용자 승인 뒤: `[feat] UI 모드 Electron 앱 프리뷰 (CDP 화면·입력·선택)`

---

## 자체 점검 메모

- 설계 범위: E1~E13 → Task 2(E3·E10 감지), 3·4(E2·E9·E11), 5(E10), 6(E4~E6), 7(4.3·4.4 안내), 8·9(E7·E12), 10(5.4), 1(E8·E13 실험). R3(프리뷰 크기로 배치·JS 대화상자·커서)은 계획 밖.
- 순서 의존: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11. 2와 3은 서로 독립(같이 해도 됨).
