# UI 모드 (프리뷰 · 요소 선택 → Claude 요청) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ADE 안에서 지금 작업 공간의 React + Vite dev 서버 화면을 메인으로 보고, 요소·영역을 골라 그 자리 입력창으로 Claude에 요청하며, 대화는 프리뷰 위에 겹쳐 펼치고 접는다.

**Architecture:** UI 모드는 AppShell의 `chat` 칸 내용을 `PreviewPane`으로 바꾸고 검토 열을 접는다. 프리뷰는 `<webview>`(저장 공간 `persist:ade-preview`)이고, main이 `will-attach-webview`에서 preload·보안 설정을 강제한다. 선택은 webview 전용 preload(`src/preload/preview.mts`)가 하고 `sendToHost`로 렌더러에 넘기며, 렌더러가 `ui-request` 글 + 스크린샷 첨부로 활성 대화 탭에 보낸다. 대화 탭 화면은 다시 마운트하지 않고 같은 DOM을 겹침 위치로 옮긴다.

**Tech Stack:** Electron 45 (`<webview>`, `WebContents.capturePage`), React 19, zustand 범위 스토어(`createScoped`), zod 4, vitest, Playwright(e2e, 마지막에 한 번).

**Spec:** `docs/design/UI-MODE-PREVIEW.md` v0.2 (U1~U17, 3~7장)

## Global Constraints

- 사용자 전역 규칙: 화살표 함수만(`function` 금지), `for`/`while` 금지(고차 함수), 불변 갱신, 주석은 한국어로 짧게, 새 TS 파일은 `.mts`/`.tsx`.
- 커밋 메시지: 한국어 `[feat] …`/`[fix] …`/`[test] …` + 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. **사용자가 커밋을 승인한 뒤에만** 커밋한다.
- 작업 브랜치: `main`에 커밋되지 않은 다른 변경이 많으므로 새 worktree·브랜치(`feat/ui-mode-preview`)에서 한다.
- 타입 검사는 `npm run typecheck`만(`tsc -p .`는 아무것도 안 봄). 단위 테스트 `npx vitest run <경로>`. e2e는 **맨 마지막 한 번**, 창 없이(기본 투명 모드).
- 프리뷰 저장 공간 이름: `persist:ade-preview` (모든 작업 공간 공유).
- 시작 주소 허용: `http://localhost:*`, `http://127.0.0.1:*`만. 프리뷰 안 이동 허용: 그 둘 + `https:`. 나머지 scheme 차단.
- 프리뷰 저장 공간 권한: 알림 포함 모두 거부.
- 단축키: UI 모드 `CmdOrCtrl+Shift+I`, 선택 `CmdOrCtrl+Shift+C`, 겹친 대화 펼침/접힘 `CmdOrCtrl+Shift+J` — 모두 메뉴 단축키(`menu: true`, `scope: "global"`). `⌘⇧U`는 문제 패널이 씀.
- 수치: 겹친 대화 폭 360px, 프리뷰 폭 720px 미만이면 아래 붙임, 입력창 폭 400px·대상 아래 8px, 스크린샷 여백 16px, 영역 요소 최대 10개, 텍스트 앞 80자, 완료 표시 3초, 핀 초록 뒤 2초.
- 보이는 글은 한국어(설계서 문구 그대로).

## Review Focus

1. **dev 서버 재시작·HMR 전체 새로고침 뒤 선택 상태** — 새 페이지의 preload는 선택 상태를 모른다. 렌더러가 webview `dom-ready`마다 현재 `pickMode`를 다시 보내야 한다 → Task 6 테스트 `pickModeAfterReload`.
2. **감지됐지만 죽은 포트** — 서버를 껐는데 목록에 남은 포트로 열면 빈 화면. 접속 실패 포트는 빼고 다음 후보로, 없으면 배너 → Task 1 `pickPreviewPort` 테스트.
3. **검토 열을 펼쳐 프리뷰가 720px 미만이 됨** — 겹친 대화가 프리뷰를 거의 다 덮음. 폭이 바뀔 때마다 오른쪽/아래 붙임을 다시 계산 → Task 9 `overlayDock` 테스트.
4. **화면 가장자리 대상** — 맨 오른쪽·맨 아래 요소를 고르면 입력창이 프리뷰 밖으로 나감 → Task 8 `placeInput` 테스트.
5. **렌더러가 다른 preload·외부 src로 webview를 붙이려 함** (XSS 등) — main이 무시·차단해야 함 → Task 2 `previewAttachAllowed`·`previewWebPreferences` 테스트.

---

## 파일 구조

| 파일 | 책임 |
|---|---|
| `src/shared/domain/preview.mts` (새) | 프리뷰 순수 규칙: 주소 만들기, 이동 허용, 포트 고르기, 선택 메시지 zod 스키마 |
| `src/shared/domain/ui-request.mts` (새) | Claude에 보낼 요청 글 build/parse |
| `src/main/preview.mts` (새) | webview 붙이기 강제, 프리뷰 guest·세션 보안, 캡처·로그인 정보 지우기 IPC 핸들러 |
| `src/preload/preview.mts` (새) | 프리뷰 페이지 안 선택 스크립트 (hover·클릭·드래그·키보드·정보 수집) |
| `src/renderer/features/preview/preview-model.mts` (새) | UI 모드 상태 스토어·리듀서, 입력창 위치, 겹친 대화 붙임·캡슐 상태·자동 펼침 |
| `src/renderer/features/preview/PreviewPane.tsx` (새) | webview + 머리 + 배너 + 선택 결과 → 입력창 |
| `src/renderer/features/preview/PreviewHeader.tsx` (새) | ◀ ▶ ⟳ 주소·포트·선택·⤢·⋯ |
| `src/renderer/features/preview/PickInput.tsx` (새) | 선택 위치 입력창 |
| `src/renderer/features/preview/OverlayCapsule.tsx` (새) | 접힌 대화 캡슐 |
| 기존 수정 | `window.mts`(webviewTag), `main-windows.mts`·`index.mts`(보안 연결), `ipc.mts`·`main.contract.mts`(IPC 2개), `electron.vite.config.mts`(preload 입구), `shortcuts.mts`·`layout-commands.mts`(단축키), `ActivityBar.tsx`(토글), `Workspace.tsx`(chat 칸), `chat-actions.mts`·`ChatTabView.tsx`(send 첨부), `auto-request.mts`(요청 블록) |

---

## R0 — 프리뷰가 뜨고 로그인이 유지된다

### Task 1: 프리뷰 순수 규칙 (`preview.mts`)

**Files:**
- Create: `src/shared/domain/preview.mts`
- Test: `src/shared/domain/preview.test.mts`

**Interfaces:**
- Produces:
  - `PREVIEW_PARTITION = "persist:ade-preview"`
  - `type PreviewTarget = { readonly port: number; readonly path: string }`
  - `previewUrlOf(target: PreviewTarget): string`
  - `isPreviewStart(url: string): boolean` — 루프백 http(`localhost`·`127.0.0.1`)만
  - `previewNavigation(url: string): "allow" | "block"` — 루프백 http·`https:` 허용
  - `portOfUrl(url: string): number | null`
  - `pickPreviewPort(candidates: readonly number[], dead: readonly number[]): number | null` — `dead`가 아닌 것 중 **마지막**(최근 감지)
  - `previewCandidates(ports: readonly number[], jobUrls: readonly string[]): readonly number[]` — 둘을 합쳐 중복 제거, 작업 URL 포트가 뒤
  - `PickedElementSchema`, `PickMessageSchema`와 타입 `PickedElement`, `PickMessage` (Task 6이 씀):
    ```ts
    PickedElement = { tag: string; classes: string[]; text: string /* ≤80자 */; path: string; source: string | null; rect: { x: number; y: number; width: number; height: number } }
    PickMessage =
      | { kind: "element"; element: PickedElement }
      | { kind: "area"; rect: Rect; elements: PickedElement[] /* ≤10 */ }
      | { kind: "mode"; on: boolean }   // ⌥ 누름·Esc·선택 후 꺼짐을 렌더러에 알림
      | { kind: "moved"; rect: Rect }   // 고른 대상이 스크롤·레이아웃으로 움직임 (입력창이 따라감)
      | { kind: "stale" }               // 고른 대상이 HMR 등으로 문서에서 빠짐
    ```
  - `type Rect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }`, `type Size = { readonly width: number; readonly height: number }`, `type Point = { readonly x: number; readonly y: number }`

- [ ] **Step 1: 실패하는 테스트 작성** — `preview.test.mts`

```ts
expect(previewUrlOf({ port: 5173, path: "/login" })).toBe("http://localhost:5173/login");
expect(isPreviewStart("http://127.0.0.1:3000/")).toBe(true);
expect(isPreviewStart("https://localhost:5173/")).toBe(false);
expect(isPreviewStart("http://example.com/")).toBe(false);
expect(previewNavigation("https://auth.example.com/login")).toBe("allow");
expect(previewNavigation("file:///etc/passwd")).toBe("block");
expect(previewNavigation("http://example.com/")).toBe("block");
expect(pickPreviewPort([5173, 5174], [5174])).toBe(5173);
expect(pickPreviewPort([5173], [5173])).toBeNull();
expect(previewCandidates([5173], ["http://localhost:8080/", "http://localhost:5173/"])).toEqual([5173, 8080]);
expect(PickMessageSchema.safeParse({ kind: "area", rect: R, elements: Array(11).fill(EL) }).success).toBe(false);
expect(PickedElementSchema.safeParse({ ...EL, text: "x".repeat(81) }).success).toBe(false);
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run src/shared/domain/preview.test.mts` → FAIL (모듈 없음)
- [ ] **Step 3: 구현** — `URL.canParse`/`new URL`로 판정(기존 `security.mts`의 `isOpenableExternal` 방식). 스키마는 zod 4, 길이 제한은 `.max()`.
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: 커밋** — `[feat] 프리뷰 주소·이동·포트 규칙과 선택 메시지 스키마 추가`

### Task 2: webview 보안 강제 (main)

**Files:**
- Create: `src/main/preview.mts`
- Test: `src/main/preview.test.mts`
- Modify: `src/main/window.mts` (`createMainWindow`만 `webPreferences: { ...secureWebPreferences, webviewTag: true }` — 설정·SSH 창은 그대로), `src/main/main-windows.mts:283`과 `src/main/index.mts:114` (`hardenWebContents` 옆에 `hardenPreviewAttach` 호출), `src/main/index.mts:186` 근처(`hardenPreviewSession(session.fromPartition(PREVIEW_PARTITION))`)

**Interfaces:**
- Consumes: Task 1 `PREVIEW_PARTITION`, `isPreviewStart`, `previewNavigation`
- Produces:
  - `previewWebPreferences(preloadPath: string): WebPreferences` — `{ preload, nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, partition: PREVIEW_PARTITION }`
  - `previewAttachAllowed(src: string): boolean` (= `isPreviewStart`)
  - `hardenPreviewAttach(contents: WebContents, preloadPath: string): void` — `will-attach-webview`: 넘어온 `webPreferences`의 키를 모두 지우고 `previewWebPreferences`로 채움(Electron이 넘긴 객체를 고쳐야 하는 API라 여기만 변경 허용, 한 줄 주석), `!previewAttachAllowed(params.src)`면 `preventDefault`. `did-attach-webview`에서 `hardenPreviewGuest(guest, preloadPath)`
  - `hardenPreviewGuest(guest: WebContents, preloadPath: string): void` — `will-navigate`·`will-frame-navigate`에서 `previewNavigation`이 `"block"`이면 막음. `setWindowOpenHandler`: `allow`인 주소는 `{ action: "allow", overrideBrowserWindowOptions: { width: 480, height: 640, webPreferences: previewWebPreferences(preloadPath) } }`, 아니면 deny
  - `hardenPreviewSession(session: Session): void` — 요청·확인 핸들러 모두 `false`
  - `PREVIEW_PRELOAD = join(import.meta.dirname, "../preload/preview.cjs")`

- [ ] **Step 1: 실패하는 테스트** — `preview.test.mts`

```ts
const prefs = previewWebPreferences("/app/preview.cjs");
expect(prefs).toMatchObject({ preload: "/app/preview.cjs", nodeIntegration: false, contextIsolation: true, sandbox: true, partition: "persist:ade-preview" });
expect(previewAttachAllowed("http://localhost:5173/")).toBe(true);
expect(previewAttachAllowed("app://bundle/index.html")).toBe(false);
// will-attach-webview 강제: 렌더러가 넘긴 preload·nodeIntegration을 덮어씀
const fake = fakeContents(); hardenPreviewAttach(fake, "/app/preview.cjs");
const webPreferences = { preload: "/evil.js", nodeIntegration: true };
fake.emit("will-attach-webview", event, webPreferences, { src: "http://localhost:5173/" });
expect(webPreferences).toEqual(previewWebPreferences("/app/preview.cjs"));
fake.emit("will-attach-webview", event2, {}, { src: "https://evil.example/" });
expect(event2.defaultPrevented).toBe(true);
```

(`fakeContents`는 `node:events` `EventEmitter` + `setWindowOpenHandler` 스텁. 기존 `security.test.mts`의 가짜 WebContents가 있으면 그것을 쓴다.)

- [ ] **Step 2: 실패 확인** — `npx vitest run src/main/preview.test.mts` → FAIL
- [ ] **Step 3: 구현** — 위 Interfaces 그대로. 연결 3곳 수정.
- [ ] **Step 4: 통과 확인** — 같은 명령 + `npx vitest run src/main` → PASS, `npm run typecheck` → 오류 0
- [ ] **Step 5: 커밋** — `[feat] 프리뷰 webview 붙이기·이동·권한 보안 강제`

### Task 3: preload 입구 + 빈 선택 스크립트 뼈대

R0에서 webview가 실제로 뜨려면 preload 파일이 빌드에 있어야 한다. 선택 기능은 Task 6에서 채운다.

**Files:**
- Create: `src/preload/preview.mts` (이 단계에서는 `ipcRenderer.on("ade:pick-mode", …)` 수신만 하고 아무것도 안 함)
- Modify: `electron.vite.config.mts` preload `input`에 `preview: root("src/preload/preview.mts")` 추가

- [ ] **Step 1: 빌드 확인** — Run: `npm run build` → `out/preload/preview.cjs`가 생김 (`ls out/preload`)
- [ ] **Step 2: 커밋** — `[chore] 프리뷰 preload 빌드 입구 추가`

### Task 4: UI 모드 상태·단축키·토글

**Files:**
- Create: `src/renderer/features/preview/preview-model.mts`
- Test: `src/renderer/features/preview/preview-model.test.mts`
- Modify: `src/shared/shortcuts.mts` (3개 추가), `src/renderer/stores/layout-commands.mts` 옆 또는 Workspace의 메뉴 명령 처리부(`menu.command` 구독)에서 `view.uiMode`·`preview.pick`·`preview.toggleChat` 처리, `src/renderer/features/activitybar/ActivityBar.tsx` (사용량 버튼 위에 `🖥 UI 모드` 토글, `aria-pressed`)

**Interfaces:**
- Consumes: Task 1 `PreviewTarget`
- Produces:
  - 단축키 id: `"view.uiMode"`(label "UI 모드", `menuToggle`), `"preview.pick"`(label "요소 선택"), `"preview.toggleChat"`(label "겹친 대화 펼치기/접기")
  - `type PreviewState = { readonly on: boolean; readonly target: PreviewTarget | null; readonly dead: readonly number[]; readonly pickMode: boolean; readonly overlay: "open" | "closed"; readonly userOpened: boolean; readonly saved: { readonly reviewCollapsed: boolean; readonly activity: Activity } | null }`
  - `type PreviewAction = { type: "toggle"; layout: { reviewCollapsed: boolean; activity: Activity } } | { type: "navigate"; target: PreviewTarget } | { type: "portDead"; port: number } | { type: "pickMode"; on: boolean } | { type: "overlay"; open: boolean; byUser: boolean } | { type: "turn"; event: OverlayTurnEvent }`
  - `previewReducer(state: PreviewState, action: PreviewAction): PreviewState`
  - `usePreviewStore = createScoped<PreviewState & { dispatch: (a: PreviewAction) => void }>` (작업 공간 범위)
  - `enterLayoutActions(): readonly LayoutAction[]` = `[{type:"activity",activity:"explorer"}, {type:"collapsedChanged",pane:"review",collapsed:true}]`; 나갈 때는 `saved`로 되돌리는 `exitLayoutActions(saved)`

- [ ] **Step 1: 실패하는 테스트**

```ts
const on = previewReducer(initialPreview, { type: "toggle", layout: { reviewCollapsed: false, activity: "git" } });
expect(on.on).toBe(true);
expect(on.saved).toEqual({ reviewCollapsed: false, activity: "git" });
expect(exitLayoutActions(on.saved!)).toContainEqual({ type: "activity", activity: "git" });
const off = previewReducer(on, { type: "toggle", layout: { reviewCollapsed: true, activity: "explorer" } });
expect(off.on).toBe(false); expect(off.pickMode).toBe(false);
expect(previewReducer(on, { type: "portDead", port: 5173 }).dead).toEqual([5173]);
// 단축키 중복 없음 (기존 shortcuts.test.mts가 잡음)
```

- [ ] **Step 2: 실패 확인** — `npx vitest run src/renderer/features/preview src/shared/shortcuts.test.mts` → FAIL
- [ ] **Step 3: 구현** — 리듀서 + 스토어, 단축키 3개, 메뉴 명령 처리(`view.uiMode`는 `layout` 스토어에서 지금 `collapsed.review`·`activity`를 읽어 toggle을 보내고, 진입이면 `enterLayoutActions`, 나가면 `exitLayoutActions(saved)`를 layout에 dispatch), 액티비티 바 버튼.
- [ ] **Step 4: 통과 확인** — 같은 테스트 + `npm run typecheck`
- [ ] **Step 5: 커밋** — `[feat] UI 모드 상태·단축키·액티비티 바 토글`

### Task 5: PreviewPane (webview·머리·배너) + Workspace 연결

**Files:**
- Create: `PreviewPane.tsx`, `PreviewHeader.tsx` (`src/renderer/features/preview/`)
- Modify: `src/renderer/app/Workspace.tsx` 927행 `chat={…}` — UI 모드면 `<PreviewPane />`을 그리고, 기존 `ChatTabs` 컨테이너는 **그대로 마운트**한 채 Task 9 전까지 `hidden`. `src/shared/ipc/main.contract.mts`·`src/main/ipc.mts`에 `"preview.clearData"`(input `{}`, output `{}`, `session.fromPartition(PREVIEW_PARTITION).clearStorageData()`)

**Interfaces:**
- Consumes: Task 1 `previewUrlOf`·`pickPreviewPort`·`previewCandidates`·`portOfUrl`, Task 4 `usePreviewStore`, 기존 `useDevPorts`(작업 공간 범위), 작업 목록의 출력에서 `localUrlOf`
- Produces: `PreviewPane: React.FC<{ readonly onOpenTerminal: () => void }>`; webview 요소에 `partition="persist:ade-preview"`, `src=previewUrlOf(target)`. 실패(`did-fail-load`, `errorCode !== -3`)면 `portDead` → 다음 후보, 없으면 배너

화면 규칙(설계 3.2·3.3): `◀ ▶ ⟳`는 webview `goBack/goForward/reload`, 주소 칸은 포트 선택(⌄) + 경로 입력(Enter로 `navigate`), 외부 호스트면 호스트 + "외부" 배지(`did-navigate`의 URL로 판단), `⋯ › 프리뷰 로그인 정보 지우기`는 AlertDialog 확인 뒤 `preview.clearData`. 배너 문구: "이 작업 공간에서 실행 중인 dev 서버를 찾지 못했어요" + `[터미널 열기]`(`bottomTab: terminal, reveal` → 검토 열 펼침) + `[주소 직접 입력]`. 작업 공간이 숨겨지면 PreviewPane은 webview를 내린다(작업 공간 화면이 `visible=false`일 때 webview 대신 빈 자리).

- [ ] **Step 1: 손으로 확인할 시나리오 준비** — 임시 Vite 앱(`npm create vite@latest`로 scratchpad에) 또는 로그인 테스트 서버(`node -e` http 서버: `/login` POST에서 `Set-Cookie: sid=1; HttpOnly; Path=/`, `/`는 쿠키 있으면 "LOGGED-IN")
- [ ] **Step 2: 구현**
- [ ] **Step 3: R0 확인** — `npm run dev`로 ADE를 띄우고(앱 창은 백그라운드), 터미널에서 테스트 서버 실행 →
  - UI 모드 진입 시 탐색기 + 프리뷰, 검토 열 접힘. 나가면 원래대로
  - **ADE CSP 아래에서 webview가 뜬다**(설계 5.1 첫 확인 — 안 뜨면 콘솔 CSP 오류를 보고 필요한 지시어만 `csp.mts`에 추가)
  - 로그인 → ⟳ → 작업 공간 전환 후 복귀 → ADE 재시작 뒤에도 "LOGGED-IN"
  - 서버를 끄고 ⟳ → 배너
  - 프리뷰에서 `file://` 링크 → 막힘
- [ ] **Step 4: 설치판 확인** — `npm run pack:local` 후 `dist/mac-arm64/*.app` 실행, 같은 로그인 시나리오가 유지되는지. 결과를 설계서 11장 "확인 못 한 것"에 기록
- [ ] **Step 5: 검사** — `npm run typecheck && npm run lint && npx vitest run`
- [ ] **Step 6: 커밋** — `[feat] UI 모드 프리뷰 화면(webview·주소·배너·로그인 정보 지우기)`

---

## R1 — 골라서 요청한다

### Task 6: 선택 스크립트 (preview preload)

**Files:**
- Modify: `src/preload/preview.mts`
- Create: `src/preload/pick-dom.mts` (DOM에서 정보를 뽑는 순수 함수 — 테스트 가능하게 분리)
- Test: `src/preload/pick-dom.test.mts` (vitest 환경은 `node`이고 jsdom이 없다 — 의존성을 더하지 말고 아래 `PickNode` 모양의 가짜 객체로 테스트)
- Modify: `PreviewPane.tsx` (`ipc-message` 수신 + `dom-ready`마다 `send("ade:pick-mode", pickMode)`)

**Interfaces:**
- Consumes: Task 1 `PickMessageSchema`·`PickedElement`
- Produces:
  - `type PickNode = { readonly tagName: string; readonly classList: Iterable<string>; readonly textContent: string | null; readonly parentElement: PickNode | null; readonly children: ArrayLike<PickNode>; getAttribute(name: string): string | null; getBoundingClientRect(): Rect }` — 실제 `Element`가 이 모양을 만족
  - `pickedOf(el: PickNode): PickedElement` — `tag` 소문자, `classes` 최대 5개, `text` 공백 정리 후 80자, `path`는 `main > form > button`처럼 조상 태그 최대 5단계, `source`는 `data-insp-path` → `data-ade-src` 순으로 첫 값, `rect`는 `getBoundingClientRect`
  - `elementsInRect(root: PickNode, rect: Rect): readonly PickedElement[]` — 교차하는 요소 중 가장 안쪽(자식이 같이 걸리면 부모 제외), 최대 10개
  - 채널: 렌더러 → `ade:pick-mode`(boolean), preload → `sendToHost("ade:pick", PickMessage)`
- preload 동작(설계 5.2): 고른 대상은 기억해 두고 `scroll`·`resize` 때 `moved`, `MutationObserver`로 문서에서 빠지면 `stale`을 보냄(입력창이 열린 동안만). 선택 상태일 때만 hover 외곽선·이름표(shadow DOM 안 고정 위치 div, `pointer-events:none`), 클릭은 `capture` 단계에서 `preventDefault`+`stopPropagation` 후 `element` 보냄, 드래그(4px 이상 이동)면 사각형 그리고 `area` 보냄, 화살표(↑ 부모·↓ 첫 자식·←→ 형제)·Enter·Esc, `⌥` keydown/keyup으로 잠깐 선택(`mode` 보냄). 고르면 선택 상태 끔(`mode: false`). 선택 상태가 아니면 리스너가 아무것도 막지 않음.

- [ ] **Step 1: 실패하는 테스트** — `pick-dom.test.mts`

```ts
// node("TAG", attrs, children) 로 PickNode 가짜 트리를 만드는 테스트 도우미
const button = node("BUTTON", { class: ["primary", "big"], "data-insp-path": "src/LoginForm.tsx:42:7", text: "  로그인  " });
const tree = node("MAIN", {}, [node("FORM", {}, [button])]);
const picked = pickedOf(button);
expect(picked).toMatchObject({ tag: "button", classes: ["primary", "big"], text: "로그인", path: "main > form > button", source: "src/LoginForm.tsx:42:7" });
expect(PickedElementSchema.safeParse(picked).success).toBe(true);
expect(elementsInRect(tree, BIG_RECT).length).toBeLessThanOrEqual(10);
// 부모·자식이 함께 걸리면 자식만
expect(elementsInRect(tree, button.getBoundingClientRect()).map((e) => e.tag)).toEqual(["button"]);
```

그리고 `preview-model.mts`에 `pickModeOnLoad(state: PreviewState): boolean`(= `state.on && state.pickMode`)을 두고 `preview-model.test.mts`에 Review Focus 1:

```ts
// pickModeAfterReload: dom-ready 때 보낼 값은 스토어의 pickMode
expect(pickModeOnLoad({ ...state, pickMode: true })).toBe(true);
```

- [ ] **Step 2: 실패 확인** — `npx vitest run src/preload src/renderer/features/preview` → FAIL
- [ ] **Step 3: 구현** — `pick-dom.mts` 순수 함수, `preview.mts`가 이벤트를 붙이고 `pickedOf`·`elementsInRect` 사용. 렌더러는 받은 데이터를 `PickMessageSchema.safeParse`로 검사, 실패면 버림.
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS, `npm run build` 성공
- [ ] **Step 5: 커밋** — `[feat] 프리뷰 요소·영역 선택 스크립트`

### Task 7: 요청 글 (`ui-request`) + 요청 블록

**Files:**
- Create: `src/shared/domain/ui-request.mts`, Test: `src/shared/domain/ui-request.test.mts`
- Modify: `src/renderer/features/chat/auto-request.mts` (`autoRequestOf`가 `parseUiRequest`도 봄)

**Interfaces:**
- Consumes: Task 1 `PickMessage`
- Produces:
  - `type UiRequestInput = { readonly prompt: string; readonly url: string; readonly viewport: { width: number; height: number }; readonly pick: Extract<PickMessage, { kind: "element" | "area" }> }`
  - `UI_REQUEST_TITLE_ELEMENT = "화면에서 고른 요소를 고쳐 주세요."`, `UI_REQUEST_TITLE_AREA = "화면에서 고른 영역을 고쳐 주세요."`
  - `buildUiRequest(input: UiRequestInput): string` — 설계서 4장 형식 그대로(제목 · `## 요청` · `## 대상` · `## 조건`). 소스 없으면 `소스` 줄 빼고 "소스 위치를 모르니 요소 정보와 스크린샷으로 찾아 주세요."
  - `parseUiRequest(text: string): { readonly kind: "element" | "area"; readonly url: string; readonly source: string | null; readonly size: string | null; readonly prompt: string } | null`
  - `uiRequestSource(parsed): string` — `UI 선택 · LoginForm.tsx:42` (경로는 파일 이름만, `:열` 뺌) / 소스 없으면 `UI 선택 · <button>` / 영역은 `UI 영역 · /login 320×160`

- [ ] **Step 1: 실패하는 테스트**

```ts
const text = buildUiRequest({ prompt: "더 크게, 주황색으로", url: "http://localhost:5173/login", viewport: { width: 1280, height: 800 }, pick: { kind: "element", element: EL_WITH_SOURCE } });
expect(text.split("\n")[0]).toBe("화면에서 고른 요소를 고쳐 주세요.");
expect(text).toContain("- 소스: src/components/LoginForm.tsx:42:7 (<button>)");
expect(text).toContain("dev 서버를 다시 띄우지 마세요.");
expect(parseUiRequest(text)).toMatchObject({ kind: "element", source: "src/components/LoginForm.tsx:42:7", prompt: "더 크게, 주황색으로" });
expect(uiRequestSource(parseUiRequest(text)!)).toBe("UI 선택 · LoginForm.tsx:42");
expect(buildUiRequest({ ...input, pick: { kind: "element", element: { ...EL, source: null } } })).toContain("소스 위치를 모르니");
expect(parseUiRequest("그냥 사람이 쓴 글")).toBeNull();
expect(autoRequestOf(text)?.source).toBe("UI 선택 · LoginForm.tsx:42");
```

- [ ] **Step 2: 실패 확인** — `npx vitest run src/shared/domain/ui-request.test.mts src/renderer/features/chat/auto-request.test.mts` → FAIL
- [ ] **Step 3: 구현** — `pr-request.mts`의 build/parse 짝과 같은 방식(정규식으로 `- 화면:`·`- 소스:`·`- 종류:` 줄 읽기).
- [ ] **Step 4: 통과 확인** → PASS
- [ ] **Step 5: 커밋** — `[feat] UI 선택 요청 글과 대화 요청 블록`

### Task 8: 선택 위치 입력창 + 캡처 + 보내기

**Files:**
- Create: `src/renderer/features/preview/PickInput.tsx`
- Modify: `preview-model.mts`(+ 테스트), `src/shared/ipc/main.contract.mts`·`src/main/ipc.mts`·`src/main/preview.mts` (`"preview.capture"`), `src/renderer/stores/chat-actions.mts` (`ChatCommands.send: (text: string, attachments?: readonly Attachment[]) => Promise<void>`), `src/renderer/app/ChatTabView.tsx:199` (`send: (text, attachments) => turnGate.gatedSend(text, attachments)`), `PreviewPane.tsx`

**Interfaces:**
- Consumes: Task 6 `PickMessage`, Task 7 `buildUiRequest`, 기존 `useChatCommands`(활성 대화 탭), `Attachment`(`kind: "image"`, `mediaType: "image/png"`, `data` base64, `size`, `name`, `id`)
- Produces:
  - `placeInput(target: Rect, kind: "element" | "area", bounds: Size, input: Size = { width: 400, height: INPUT_HEIGHT }): Point` — 요소면 `(target.x, target.y + target.height + 8)`, 영역이면 `(target.x + target.width, target.y + target.height)`; 그다음 `[0, bounds - input]`로 자르기; 아래에 공간이 없으면 대상 위로
  - `INPUT_HEIGHT = 96` (칩 줄 + 입력 한 줄 + 안내 줄 기준, 실제 높이가 다르면 이 값만 맞춤)
  - `captureRect(target: Rect, viewport: Size): Rect` — 여백 16px 붙이고 뷰포트 안으로 자름
  - IPC `"preview.capture"`: input `{ webContentsId: number; rect: { x, y, width, height } }`, output `{ data: string; width: number; height: number }`. main은 `webContents.fromId(id)`의 `hostWebContents === event.sender`일 때만 `capturePage(rect)` → `toPNG().toString("base64")`, 아니면 `ipcError("NOT_FOUND", …)`
  - `screenshotAttachment(capture, name: string): Attachment`

동작(설계 3.4): `moved`가 오면 입력창을 새 `placeInput` 위치로, `stale`이 오면 칩을 "요소가 갱신됨 · 위치가 바뀌었을 수 있어요"로 바꾸되 보내기는 허용. 선택 결과가 오면 `PickInput`을 `placeInput` 위치에 띄움, 칩 `<태그> · 파일:줄`(소스 없으면 `<태그>.class`) / `320×160 영역 · 요소 N개` + `×`, 자동 포커스, Enter 보내기·Shift+Enter 줄바꿈·Esc 닫기(확인 없음), 응답 중이면 "지금 응답 중 · 보내면 대기열에 추가돼요". 보내기 = 캡처(외곽선은 이미 선택 상태가 꺼져 사라짐) → `buildUiRequest` → `commands.send(text, [screenshot])`. 대화 탭 `commands`가 없으면(탭 0개·연결 전) 기존 `newChat` 후 기다렸다 보냄. 보낸 뒤 Task 9의 `overlay` 열기.

- [ ] **Step 1: 실패하는 테스트** (Review Focus 4)

```ts
expect(placeInput({ x: 1200, y: 760, width: 60, height: 30 }, "element", { width: 1280, height: 800 })).toEqual({ x: 880, y: 760 - INPUT_HEIGHT - 8 });
expect(placeInput({ x: 10, y: 10, width: 100, height: 20 }, "element", { width: 1280, height: 800 })).toEqual({ x: 10, y: 38 });
expect(captureRect({ x: 5, y: 5, width: 50, height: 20 }, { width: 1280, height: 800 })).toEqual({ x: 0, y: 0, width: 71, height: 41 });
```

main 쪽: `preview.test.mts`에 `captureAllowed(guestHostId, senderId)` 순수 판정 테스트(같으면 true).

- [ ] **Step 2: 실패 확인** → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 테스트 + `npm run typecheck`
- [ ] **Step 5: 손으로 확인** — 임시 Vite 앱에서 ⌘⇧C → 버튼 클릭 → 입력창 → 보내기 → 대화 화면에 요청 블록 `UI 선택 · <button>` + 스크린샷, Claude가 고치면 프리뷰가 HMR로 바뀜
- [ ] **Step 6: 커밋** — `[feat] 선택 위치 입력창과 스크린샷 첨부 요청`

### Task 9: 겹쳐 뜨는 대화·캡슐·자동 펼침

**Files:**
- Create: `src/renderer/features/preview/OverlayCapsule.tsx`
- Modify: `preview-model.mts`(+ 테스트), `src/renderer/app/Workspace.tsx` (UI 모드면 `ChatTabs` 컨테이너를 프리뷰 위 절대 위치로: 펼침은 오른쪽 360px 또는 아래(높이 45%), 접힘은 `hidden` + 캡슐; 머리에 탭 이름(누르면 기존 탭 전환 메뉴)·`[─]`), 좁은 폭에서 깨지는 곳만 `ChatTabView`에 `variant="overlay"`로 손봄(작업 계획 띠·스티키 프롬프트 숨김 등 — U9)

**Interfaces:**
- Consumes: Task 4 `previewReducer`·`PreviewAction`, 기존 `ChatState`(`running`, `approvals`, `questions`, `error`)
- Produces:
  - `type CapsuleStatus = "approval" | "question" | "error" | "running" | "done" | "idle"`
  - `capsuleStatusOf(chat: Pick<ChatState, "running" | "approvals" | "questions" | "error">, doneAt: number | null, now: number): CapsuleStatus` — 우선순위 approval > question > error > running > done(3초 안) > idle
  - `type OverlayTurnEvent = "sent" | "ended" | "needsAnswer"`; 리듀서 규칙: `sent`·`needsAnswer` → open, `ended` → `userOpened`가 아니면 closed. `{type:"overlay", byUser:true, open:true}`이면 `userOpened = true`, 닫으면 false
  - `overlayDock(previewWidth: number): "right" | "bottom"` — `< 720`이면 bottom
  - 캡슐 문구: "승인 필요" / "질문 있음" / "오류" / "응답 중"(ThinkingPulse) / "완료" / "대화"

- [ ] **Step 1: 실패하는 테스트** (Review Focus 3 포함)

```ts
expect(capsuleStatusOf({ running: true, approvals: [A], questions: [Q], error: null }, null, 0)).toBe("approval");
expect(capsuleStatusOf({ running: false, approvals: [], questions: [], error: null }, 1000, 3500)).toBe("done");
expect(capsuleStatusOf({ running: false, approvals: [], questions: [], error: null }, 1000, 4100)).toBe("idle");
const sent = previewReducer(base, { type: "turn", event: "sent" }); expect(sent.overlay).toBe("open");
expect(previewReducer(sent, { type: "turn", event: "ended" }).overlay).toBe("closed");
const pinned = previewReducer(sent, { type: "overlay", open: true, byUser: true });
expect(previewReducer(pinned, { type: "turn", event: "ended" }).overlay).toBe("open");
expect(overlayDock(719)).toBe("bottom"); expect(overlayDock(720)).toBe("right");
```

- [ ] **Step 2: 실패 확인** → FAIL
- [ ] **Step 3: 구현** — 턴 이벤트는 활성 대화 탭 `ChatState`의 `running` true→false 변화(`ended`), `approvals`/`questions`가 비었다가 생김(`needsAnswer`)을 구독해 dispatch. 프리뷰 폭은 `ResizeObserver`.
- [ ] **Step 4: 통과 확인** + `npm run typecheck`
- [ ] **Step 5: 손으로 확인** — 보내면 펼침 → 끝나면 접힘·캡슐 "완료" → 3초 뒤 "대화". 승인 요청 오면 펼쳐짐. 검토 열을 펼쳐 프리뷰가 좁아지면 아래 붙음. 펼친 상태에서 대화가 덮지 않은 곳은 선택 가능. ⌘⇧J로 펼침/접힘
- [ ] **Step 6: 커밋** — `[feat] 프리뷰 위 겹친 대화와 상태 캡슐`

### Task 10: 핀 (보낸 대상 표시)

**Files:**
- Modify: `src/preload/preview.mts` (`ade:pin` 채널: `{ rect, state: "active" | "done" | "clear" }`로 shadow DOM에 외곽선), `PreviewPane.tsx` (보낼 때 active, 그 턴 `ended`면 done → 2초 뒤 clear)

- [ ] **Step 1: 구현** (그리기만이라 별도 단위 테스트 없음 — 상태 전이는 Task 9 이벤트 재사용)
- [ ] **Step 2: 손으로 확인** — 보낸 요소에 파란 외곽선, 끝나면 초록 → 2초 뒤 사라짐. 페이지가 새로고침되면 핀은 사라져도 됨
- [ ] **Step 3: 커밋** — `[feat] 요청한 요소에 핀 표시`

---

## R2 — 소스 위치

### Task 11: 소스 위치 연결 안내

`pickedOf`는 이미 `data-insp-path`·`data-ade-src`를 읽는다(Task 6). 여기서는 연결 안 된 프로젝트에 안내와 요청을 더한다.

**Files:**
- Modify: `src/shared/domain/ui-request.mts`(+ 테스트), `PreviewHeader.tsx`, `preview-model.mts`

**Interfaces:**
- Produces:
  - `SOURCE_LINK_TITLE = "프리뷰에서 고른 요소의 소스 위치를 알 수 있게 dev 전용 Vite 플러그인을 넣어 주세요."`
  - `buildSourceLinkRequest(): string` — 조건 줄: "dev 서버에서만 동작", "요소에 `파일:줄:열` 속성(`data-insp-path` 또는 `data-ade-src`)", "프로덕션 빌드에 흔적 없음", "vite.config와 devDependency만 바꿈", "변경은 커밋해도 됨"
  - `autoRequestOf`가 이 글을 `소스 위치 연결 · ADE 요청`으로 보임
  - 머리 표시: 마지막으로 고른 요소의 `source`가 `null`이면 "소스 위치 연결 안 됨 ⓘ" + `[Claude에게 연결 요청]`
- 플러그인 선택은 실행하는 Claude에게 맡김(설계 8장) — ADE 코드에 특정 패키지 이름을 넣지 않는다.

- [ ] **Step 1: 실패하는 테스트** — `buildSourceLinkRequest()`의 첫 줄이 `SOURCE_LINK_TITLE`, `autoRequestOf(...)?.source === "소스 위치 연결 · ADE 요청"`
- [ ] **Step 2: 실패 확인** → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인**
- [ ] **Step 5: 손으로 확인** — 임시 Vite 앱에서 [Claude에게 연결 요청] → Claude가 플러그인 추가 → 다시 고르면 칩에 `App.tsx:12`
- [ ] **Step 6: 커밋** — `[feat] 소스 위치 연결 요청`

---

### Task 12: 마무리 검사와 e2e (맨 마지막 한 번)

**Files:**
- Create: `e2e/ui-mode.e2e.mts`

시나리오(기본 투명 모드, 가짜 Agent Host 사용 — 기존 `e2e/chat.e2e.mts` 방식):
1. 테스트 안에서 `node:http` 서버(로그인 쿠키) 띄우고 작업 공간 터미널 출력에 그 주소가 찍히게 함(또는 주소 직접 입력)
2. ⌘⇧I → 프리뷰에 "NO-COOKIE" → 로그인 → ⟳ → "LOGGED-IN"
3. ⌘⇧C → 버튼 클릭 → 입력창 보임 → 글 입력·Enter → 대화에 요청 블록 `UI 선택`과 이미지 첨부
4. ⌘⇧I로 나가면 레이아웃 복귀

- [ ] **Step 1: e2e 작성**
- [ ] **Step 2: 전체 검사** — Run: `npm run verify` → 모두 통과(typecheck·lint·stylelint·format·vitest·build·check:no-fake)
- [ ] **Step 3: e2e** — Run: `npm run e2e -- e2e/ui-mode.e2e.mts` → PASS
- [ ] **Step 4: 설계서 갱신** — `docs/design/UI-MODE-PREVIEW.md` 상태를 "구현 완료"로, 구현하며 정한 세부와 R0 확인 결과(CSP·설치판 쿠키)를 12장으로 추가
- [ ] **Step 5: 커밋** — `[test] UI 모드 e2e와 설계서 구현 기록`
