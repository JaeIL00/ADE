# UI 모드 대화 v2 (넓게 보기 · 대화 불러오기 · 고른 대상 이어 붙이기) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** UI 모드의 겹친 대화를 끌어서 넓히고(가리면 고르는 동안 투과), 겹친 대화 안에서 지난 대화를 불러오며, 고른 요소·영역을 지금 대화 컴포저에 UI 대상 칩으로 최대 5개 모아 한 번에 보낸다.

**Architecture:** 새 화면 부품은 `OverlayChatHeader`·`OverlayResizeHandle` 둘. 나머지는 기존 부품에 속성·분기 하나씩 더한다(V2 6장 최소 변경). 폭·높이는 앱 전체 `view-prefs`(설정 파일 `view`)에 저장하고, 붙임 자리·폭·투과·핀 순번은 `preview-model.mts` 순수 함수로 계산한다. 이어가기는 세 입구(사이드 목록·⌘K·팝오버)가 `resumeOrActivate` 하나를 쓴다. UI 대상은 `Attachment`의 새 종류 `uiTarget`이고, 보낼 때 `use-chat-controller`의 `send`가 본문을 `buildUiRequest`로 감싼 뒤 `toUserMessage`에 넘긴다(말풍선·기록 모두 요청 블록으로 보이게). 대상 옆 입력창의 보내기도 같은 길(`send(prompt, [uiTarget])`)을 쓴다.

**Tech Stack:** Electron 45 (`<webview>`, CDP 화면 비추기), React 19, zustand 범위 스토어(`createScoped`/`createChatScoped`), Base UI `Popover`, Tailwind 4 컨테이너 쿼리, zod 4, vitest, Playwright(e2e, 마지막 한 번).

**Spec:** `docs/design/UI-MODE-CHAT-V2.md` v1.1 (C1~C16, 3~7장, 10.3) · 목업 `mockups/25-ui-mode-chat.html` (25-01~25-13)

## Global Constraints

- 사용자 전역 규칙: 화살표 함수만(`function` 금지), `for`/`while` 금지(고차 함수), 불변 갱신, 주석은 한국어로 짧게(왜만), 새 TS 파일은 `.mts`/`.tsx`.
- 타입 검사는 `npm run typecheck`만(`tsc -p .`는 아무것도 안 봄). 단위 테스트는 `npx vitest run <경로>`.
- e2e는 **R3까지 끝난 뒤 한 번**, 창 없이(기본 투명 모드). 중간 Task에서 e2e를 돌리지 않는다.
- 하위 에이전트 코드 리뷰는 Task마다 하지 않고 **전부 끝난 뒤 한 번**, 이 브랜치에서(Task 15).
- 커밋은 **사용자 승인 뒤에만**. 메시지는 한국어 `[feat] …`/`[fix] …`/`[test] …` + 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. 각 Task의 "커밋" 단계는 승인을 받은 경우에만 실행한다.
- 작업 브랜치: `main`에 다른 미커밋 변경(`src/hosts/agent/sdk-adapter*.mts`)이 있으므로 새 worktree·브랜치 `feat/ui-mode-chat-v2`에서 한다. **주의:** 기획 문서(`docs/design/UI-MODE-CHAT-V2.md`·`UI-MODE-CHAT-FLOW.md`), 목업(`mockups/25-ui-mode-chat.html`), 이 계획은 `main`에서 아직 추적되지 않은 파일이라 worktree에 없다. 시작할 때 worktree로 복사한다(커밋은 사용자 승인 뒤).
- 보이는 글은 한국어, V2 문서 문구 그대로. 토큰·부품은 DESIGN_SYSTEM v0.2 기존 것.
- 수치(V2 3.7·10.3): 대화 폭 기본 440 · 최소 360 · 최대 `min(720, 프리뷰 폭 − 360)` · 아래 붙음 높이 기본 45%·최소 240px·최대 70% · 투과 불투명도 0.12(투명도 줄이기 0.6) · 입력창 z-30, 폭 400, 높이 96 · 팝오버 폭 320, 높이 `min(560, 대화 높이 − 48)` · 칩 썸네일 40×40 `--radius-md` · 핸들 히트 6px, hover 150ms 뒤 2×32 캡슐 · 키 16px/⇧64px · 더블클릭 복원·붙임 바뀜만 `--duration-slow` `--ease-standard` · 투과·팝오버 등장 `--duration-fast` · UI 대상 최대 5개 · 핀 초록 뒤 2초 · 머리 "완료" 3초(`DONE_MS`).

## Review Focus

1. **검토 열을 펼쳐 프리뷰가 좁아져 최대 폭이 저장값보다 작아짐** — 그리기만 줄고 저장값(예: 600)은 그대로, 프리뷰가 다시 넓어지면 600으로 돌아와야 함 → Task 2 `overlayWidthOf` 테스트.
2. **고른 대화가 이미 다른 탭에 열려 있음 / 지금 탭의 대화임** — 다른 탭이면 그 탭 활성(resume 안 함), 지금 탭이면 아무것도 안 함 → Task 8 `tabWithSession` 테스트.
3. **메모·페이지 값에 `\n## 대상 2` 같은 줄을 넣음** — 요청 글에 가짜 절이 생기지 않고 왕복 파싱의 대상 수가 그대로 → Task 10 테스트.
4. **대기열에 UI 요청 2턴 + 사이에 평범한 메시지 한 턴** — 앞 UI 턴이 끝나면 그 핀만 초록, 평범한 턴이 끝나도 다른 핀은 그대로 → Task 7 `endedPins` 테스트.
5. **입력창이 열린 채 대상이 대화 영역 밖** — 선택 상태가 꺼졌으면 대화는 불투명으로 돌아와 누를 수 있어야 함(투과는 겹칠 때만) → Task 4 `seeThroughOf` 테스트.

---

## 파일 구조

| 파일 | 책임 |
|---|---|
| `src/renderer/features/preview/preview-model.mts` (수정) | 폭·높이·붙임 자리·투과·핀 묶음·입력창 안내 줄 순수 함수, `turn ended`에서 접지 않음, 칩 hover 힌트 상태 |
| `src/renderer/features/preview/use-overlay-dock.mts` (수정) | 프리뷰 칸 크기(폭·높이)를 재서 붙임 자리·그릴 폭·높이 반환 |
| `src/renderer/features/preview/OverlayResizeHandle.tsx` (새) | 겹친 대화 왼쪽(또는 위) 가장자리 폭 핸들: 포인터 드래그·키보드·툴팁·더블클릭 복원 |
| `src/renderer/features/preview/OverlayChatHeader.tsx` (새) | 겹친 대화 머리 한 줄 + 대화 목록 팝오버(열린 탭 + `SessionsPanel`) |
| `src/renderer/features/preview/PickInput.tsx` (수정) | z-30, `⌘⏎ 붙이기`·보조 버튼·안내 줄·모은 수 경고 배지·"앞 대상은 버렸어요" |
| `src/renderer/features/preview/PreviewPane.tsx` (수정) | `attachPick`, 보내기를 `uiTarget` 첨부로, 핀 묶음 구독, 칩 hover 힌트 |
| `src/preload/pick-core.mts` (수정) | 핀을 id별 여러 개로, `hint`(파랑 점선 + 번호) 상태 |
| `src/shared/domain/preview.mts` (수정) | `PageCommandSchema` pin에 `id`·`hint`·`index` |
| `src/shared/domain/ui-request.mts` (수정) | `UiTarget`, 여러 대상 build/parse, 출처 칩·필드 |
| `src/shared/domain/attachment.mts` (수정) | `Attachment` `uiTarget` 종류, 이미지 순서, `uiRequestTextOf`, 키·보낸 첨부 |
| `src/shared/domain/chat-tabs.mts` (수정) | `tabWithSession` 순수 판정 |
| `src/renderer/features/chat-tabs/chat-tabs.mts` (수정) | `resumeOrActivate` |
| `src/renderer/features/chat-tabs/ChatTabStrip.tsx` (수정) | `useTabState`·`isIdle` 내보냄 |
| `src/renderer/features/sessions/SessionsPanel.tsx`·`SessionRow.tsx` (수정) | `lead` 칸(열린 탭), 키 이동을 루트로, "탭에 열림" |
| `src/renderer/app/Workspace.tsx` (수정) | 폭 변수·핸들·머리 교체·투과 속성, `onResume` 두 곳 → `resumeOrActivate` |
| `src/renderer/app/ChatTabView.tsx` (수정) | 선택 다리(`useSelectionBridge`)에 UI 대상 수, 리뷰 탭이면 `onAttach: null` |
| `src/renderer/features/chat/use-chat-controller.mts` (수정) | `send`에서 `uiRequestTextOf`로 본문 감쌈 |
| `src/renderer/features/composer/AttachmentTray.tsx`·`AttachmentPreview.tsx` (수정) | UI 대상 카드(썸네일·번호·메모), hover 힌트, 미리보기 |
| `src/renderer/features/chat/AssistantTurn.tsx`·`auto-request.mts`·`CodeBlock.tsx`·`DiffPreview.tsx`·`ToolLine.tsx`·`TurnChangeSummary.tsx` (수정) | 보낸 타일 번호, 요청 블록 필드, 좁은 폭 줄바꿈·경로 |
| `src/renderer/styles/theme.css`·`a11y.css`·`tokens.css` (수정) | 좁은 폭 규칙, 머리·개요 숨김, 투과, 새 토큰 |
| `src/shared/domain/config.mts`·`src/renderer/stores/view-prefs.mts` (수정) | `view.overlayChatWidth`·`view.overlayChatHeight` |
| `e2e/ui-mode.e2e.mts` (수정) | 폭 조절·팝오버 이어가기·두 대상 붙여 보내기 (마지막 한 번) |

---

## R1 — 넓게·가리지 않게 (C1~C6, C16 · UC-01~UC-07)

### Task 1: 투과 클릭 통과 확인 (스파이크, V2 7장 "R1 첫 작업") · 목업 25-04 ①③

코드를 남기지 않는 확인이다. 결과가 Task 4의 방식을 정한다.

**Files:** 없음(임시 변경은 되돌림). 결과는 V2 문서 끝 "이 문서 밖" 앞에 `## 11. 구현 확인`으로 적는다.

- [ ] **Step 1: 임시로 투과 걸기** — `Workspace.tsx` 958행 `data-component="ChatTabs"` div에 `style={{ opacity: 0.12, pointerEvents: "none" }}`을 임시로 넣는다.
- [ ] **Step 2: webview 확인** — `npm run dev`(앱 창 백그라운드), 임시 Vite 앱(scratchpad)을 프리뷰로 열고 대화를 펼친 채 `⌘⇧C` → 대화 아래 버튼 hover 외곽선이 보이고 클릭하면 입력창이 뜨는지. 선택 상태가 아닐 때 대화 아래 버튼 클릭이 앱에 가는지.
- [ ] **Step 3: Electron 화면 확인** — `ELECTRON_RUN_COMMAND`로 띄운 Electron 앱을 연결(`PreviewScreencast`)하고 같은 확인.
- [ ] **Step 4: 결정 기록** — 둘 다 통과면 Task 4는 투과(`pointer-events: none`). 하나라도 실패면 Task 4의 대안(선택 상태 동안 대화를 오른쪽 끝 24px 띠로 밀기, 목업 25-04 ③)으로 간다. 임시 변경을 되돌린다(`git diff`가 비었는지 확인).

### Task 2: 폭·높이·붙임 자리 규칙과 저장 (UC-01 저장, UC-02) · 목업 25-01, 25-03

**Files:**
- Modify: `src/renderer/features/preview/preview-model.mts` (`DOCK_RIGHT_MIN`·`overlayDock` 자리), `src/renderer/features/preview/preview-model.test.mts`
- Modify: `src/shared/domain/config.mts:125` (`view` 스키마), `src/renderer/stores/view-prefs.mts` (`set`의 `next`가 `gitTree`·`chatCompact`만 모으고 있음 — 새 필드도 모아야 저장 시 안 지워짐)
- Test: `src/shared/domain/config.test.mts`(스키마 한 줄), 나머지는 `preview-model.test.mts`

**Interfaces:**
- Produces (preview-model):
  - `OVERLAY_W = { default: 440, min: 360, max: 720 } as const`, `PREVIEW_MIN_W = 360`, `OVERLAY_H = { default: 0.45, minPx: 240, max: 0.7 } as const`
  - `overlayWidthOf(stored: number, previewWidth: number): number` — `clamp(stored, 360, min(720, previewWidth − 360))`, 최대가 최소보다 작으면 360
  - `overlayHeightOf(ratio: number, paneHeight: number): number` — `clamp(ratio × paneHeight, 240, 0.7 × paneHeight)` (px, 반올림)
  - `overlayDock(previewWidth: number, width: number): "right" | "bottom"` — `previewWidth ≥ width + 360`이면 right (기존 한 인자 판정을 바꿈)
  - `overlaySizeText(px: number, kind: "width" | "height", bounds: { min: number; max: number }): string` — `"대화 520px"`, `"대화 360px (최소)"`, `"대화 720px (최대)"`, 높이는 `"대화 높이 45%"`
- Produces (설정): `view.overlayChatWidth: number`(정수 360~720, 기본 440), `view.overlayChatHeight: number`(0.2~0.7, 기본 0.45). 범위 밖 값은 `.catch(기본값)`으로 — 설정 파일 하나가 틀려도 `view` 전체가 깨지지 않게.

- [ ] **Step 1: 실패하는 테스트**

```ts
expect(overlayWidthOf(440, 1200)).toBe(440);
expect(overlayWidthOf(600, 900)).toBe(540); // Review Focus 1: 그리기만 줄임
expect(overlayWidthOf(600, 1400)).toBe(600); // 넓어지면 저장값으로 돌아옴
expect(overlayWidthOf(800, 2000)).toBe(720);
expect(overlayWidthOf(300, 2000)).toBe(360);
expect(overlayDock(900, 540)).toBe("right");
expect(overlayDock(719, 360)).toBe("bottom");
expect(overlayHeightOf(0.45, 800)).toBe(360);
expect(overlayHeightOf(0.1, 400)).toBe(240);
expect(overlaySizeText(360, "width", { min: 360, max: 720 })).toBe("대화 360px (최소)");
expect(overlaySizeText(720, "width", { min: 360, max: 720 })).toBe("대화 720px (최대)");
expect(AppSettingsSchema.parse({ view: { overlayChatWidth: 9999 } }).view.overlayChatWidth).toBe(440);
```

- [ ] **Step 2: 실패 확인** — `npx vitest run src/renderer/features/preview/preview-model.test.mts src/shared/domain/config.test.mts` → FAIL
- [ ] **Step 3: 구현** — 위 Interfaces. 기존 `overlayDock(719)` 테스트는 두 인자로 고친다. 참고: 그리는 폭은 늘 `≤ 프리뷰 폭 − 360`이라 C2 규칙은 결과적으로 지금의 "720px 미만이면 아래"와 같다(동작 변화 없음, 규칙만 일반화). `useViewPrefs` 초기값·`set`의 `next`에 두 필드를 더한다.
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS, `npm run typecheck` → 오류 0
- [ ] **Step 5: 커밋(승인 뒤)** — `[feat] 겹친 대화 폭·높이·붙임 규칙과 보기 설정 저장`

### Task 3: 폭 핸들 + Workspace 연결 (UC-01) · 목업 25-02 ①~⑤, 25-03

**Files:**
- Create: `src/renderer/features/preview/OverlayResizeHandle.tsx`
- Modify: `src/renderer/features/preview/use-overlay-dock.mts`, `src/renderer/app/Workspace.tsx:943~1020`, `src/renderer/styles/tokens.css:508~509` (`--overlay-chat-w`·`--overlay-chat-h` 고정값을 지우고 인라인 변수로)

**Interfaces:**
- Consumes: Task 2 함수들, `splitterKeyDelta`(`components/layout/splitter-keys.mts`), `splitTipPosition`(`components/layout/split-size.mts`), `useViewPrefs`
- Produces:
  - `useOverlayDock(): { measure: (node: HTMLElement | null) => () => void; pane: Size; dock: "right" | "bottom"; width: number; height: number }` — `pane`은 칸 크기(`contentRect` 폭·높이), `width`·`height`는 저장값으로 계산한 그릴 폭·높이(px)
  - `OverlayResizeHandle: React.FC<{ readonly dock: "right" | "bottom"; readonly size: number; readonly bounds: { min: number; max: number }; readonly paneHeight: number; readonly onPreview: (px: number | null) => void; readonly onCommit: (px: number) => void }>` — `role="separator"`, `aria-label="대화 폭"`(아래 붙음이면 "대화 높이"), `aria-valuenow/min/max`, `tabIndex=0`
- 동작: 포인터 다운에서 `setPointerCapture`, 끄는 동안 `onPreview(px)`(전환 없음, 오른쪽 붙음은 왼쪽으로 끌수록 넓어짐 → `start − dx`), 놓으면 `onCommit` → `useViewPrefs.getState().set({ overlayChatWidth })`(높이는 `px / paneHeight` 비율로). 더블클릭 = 기본값으로 commit, 그때만 틀에 `transition-[width,height] duration-slow ease-standard`. 키: `splitterKeyDelta(key, shift, "horizontal")`의 부호를 뒤집어 commit. 툴팁은 `overlaySizeText`, 자리는 `splitTipPosition`. 히트 6px(`-left-[3px] w-1.5`), hover 150ms 뒤 2×32 캡슐(`--separator-strong`), 드래그 중 accent 2px 선. 최소·최대에서 선 색은 바꾸지 않는다(10.4).
- Workspace: 틀 div에 `style={{ "--overlay-chat-w": `${w}px`, "--overlay-chat-h": `${h}px` }}`(끄는 중이면 `onPreview` 값 우선, 로컬 `useState`), 틀 안 첫 자식으로 핸들(UI 모드·펼침일 때만).

- [ ] **Step 1: 실패하는 테스트** — 핸들 계산을 순수 함수로 빼서 `preview-model.test.mts`에:

```ts
// 오른쪽 붙음: 왼쪽으로 40px 끌면 40px 넓어짐, 범위에서 멈춤
expect(dragOverlaySize({ start: 440, delta: -40, dock: "right", bounds: { min: 360, max: 720 } })).toBe(480);
expect(dragOverlaySize({ start: 700, delta: -100, dock: "right", bounds: { min: 360, max: 720 } })).toBe(720);
// 아래 붙음: 위로 끌면(음수) 높아짐
expect(dragOverlaySize({ start: 300, delta: -20, dock: "bottom", bounds: { min: 240, max: 560 } })).toBe(320);
```

  `dragOverlaySize(input: { start: number; delta: number; dock: "right" | "bottom"; bounds: { min: number; max: number } }): number` — `clamp(start − delta, min, max)` (두 붙임 모두 경계가 왼쪽·위라 같은 식)
- [ ] **Step 2: 실패 확인** → FAIL
- [ ] **Step 3: 구현** — 함수 + 훅 + 핸들 + Workspace 연결
- [ ] **Step 4: 통과 확인** — 테스트 PASS, `npm run typecheck`
- [ ] **Step 5: 손으로 확인** — 끌기·툴팁 "대화 520px"·최소/최대 문구·키 ←→(⇧)·더블클릭 440 복원, ADE 재시작 뒤 520 유지, 창 1024px에서 아래 붙음·위 핸들 "대화 높이 45%"(25-03), 끄는 동안 프리뷰 안 앱이 다시 배치되지 않음
- [ ] **Step 6: 커밋(승인 뒤)** — `[feat] 겹친 대화 폭·높이 끌어서 바꾸기`

### Task 4: 선택 중 투과 + 입력창을 대화 위로 (UC-03, UC-04) · 목업 25-04 ①②, 25-05

Task 1 결과가 "통과"일 때의 단계. 실패였으면 Step 3의 투과 대신 `data-see-through`일 때 틀을 `translate-x-[calc(100%-24px)]`로 미는 대안으로 같은 테스트를 쓴다.

**Files:**
- Modify: `preview-model.mts`(+ 테스트), `src/renderer/app/Workspace.tsx`(틀 속성), `src/renderer/features/preview/PickInput.tsx`(`z-10` → `z-30`), `src/renderer/styles/theme.css`, `src/renderer/styles/a11y.css`

**Interfaces:**
- Consumes: Task 3 `useOverlayDock`의 `dock`·`width`·`height`, 스토어 `pickMode`·`pick`
- Produces:
  - `overlayRectOf(frame: Size, layout: { dock: "right" | "bottom"; width: number; height: number }): Rect` — 프리뷰 화면(머리 아래) 좌표: 오른쪽 `{ x: frame.width − width, y: 0, width, height: frame.height }`, 아래 `{ x: 0, y: frame.height − height, width: frame.width, height }`
  - `rectsOverlap(a: Rect, b: Rect): boolean`
  - `seeThroughOf(input: { pickMode: boolean; pick: Rect | null; overlay: Rect }): boolean` — `pickMode || (pick !== null && rectsOverlap(pick, overlay))`
- Workspace: `pane` 높이에서 `--bar-md`(32)를 뺀 크기를 `frame`으로 씀(배너가 있으면 몇 px 어긋남 — `// shortcut: 배너 높이 무시, 어긋남이 보이면 PreviewPane frame 크기를 스토어로`), 틀에 `data-see-through={seeThrough || undefined}`.
- CSS: `[data-component="ChatTabs"][data-see-through] { opacity: var(--overlay-see-through); pointer-events: none; }`, 틀에 `transition-opacity duration-fast`. `tokens.css`에 `--overlay-see-through: 0.12`, `a11y.css` `prefers-reduced-transparency: reduce` 블록에 `--overlay-see-through: 0.6` 한 줄. 동작 줄이기는 기존 전역 규칙이 전환을 끔(없으면 `prefers-reduced-motion`에 이 틀의 `transition: none`).

- [ ] **Step 1: 실패하는 테스트**

```ts
const overlay = overlayRectOf({ width: 1200, height: 800 }, { dock: "right", width: 440, height: 0 });
expect(overlay).toEqual({ x: 760, y: 0, width: 440, height: 800 });
expect(seeThroughOf({ pickMode: true, pick: null, overlay })).toBe(true);
expect(seeThroughOf({ pickMode: false, pick: { x: 800, y: 10, width: 50, height: 20 }, overlay })).toBe(true);
// Review Focus 5: 대상이 대화 밖이면 원래대로
expect(seeThroughOf({ pickMode: false, pick: { x: 10, y: 10, width: 50, height: 20 }, overlay })).toBe(false);
expect(overlayRectOf({ width: 900, height: 800 }, { dock: "bottom", width: 0, height: 360 }).y).toBe(440);
```

- [ ] **Step 2: 실패 확인** → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 테스트 PASS, `npm run typecheck`, `npm run lint:css`
- [ ] **Step 5: 손으로 확인** — 펼친 채 `⌘⇧C`/`⌥` → 0.12, 대화 아래 요소 선택, 입력창이 대화 위(대화 왼쪽 가장자리 대상도 입력창 전체가 보임), Esc → 1. 시스템 "투명도 줄이기" 켜면 0.6
- [ ] **Step 6: 커밋(승인 뒤)** — `[feat] 선택 중 겹친 대화 투과와 입력창 쌓임 순서`

### Task 5: 겹친 대화 머리 한 줄 (UC-05) · 목업 25-01, 25-11, 25-13

**Files:**
- Create: `src/renderer/features/preview/OverlayChatHeader.tsx`
- Modify: `src/renderer/features/chat-tabs/ChatTabStrip.tsx` (`useTabState`·`isIdle` 앞에 `export`), `preview-model.mts`(+ 테스트), `src/renderer/app/Workspace.tsx:992~1008`(UI 모드면 `ChatTabStrip` + `[─]` 묶음 대신 `OverlayChatHeader`), `src/renderer/styles/theme.css`

**Interfaces:**
- Consumes: `useTabState(chat: WorkspaceScope): { label: string | null; running: boolean; waiting: boolean; queued: boolean }`, `useChatTabs`, `openChatTab`, `refreshResources`, `useChatConfigStore`(전체 허용 판정은 `ChatHeader`와 같은 `permissionMode === "bypassPermissions"`), Workspace의 `sessions`(대화 목록 제목)
- Produces:
  - `overlayTitleOf(sessionTitle: string | null, label: string | null): string` — `sessionTitle ?? label ?? "새 대화"` (`ChatHeader`의 `title ?? firstPrompt 첫 줄`과 같은 순서)
  - `OverlayChatHeader: React.FC<{ readonly sessions: readonly SessionListItem[]; readonly onCollapse: () => void; readonly popover?: React.ReactNode }>` — `popover`는 Task 9에서 채움(지금은 제목 버튼이 아무것도 안 엶)
- 모양(V2 3.2): 높이 `h-bar-md`, `bg-surface-sunken`, 아래 `border-separator`, 왼쪽 `pl-inset-panel`. ① 상태 아이콘 12px는 `ChatTabItem`과 같은 분기(`Spinner`/`warning`/`⏸`/`sessions`) + 턴 끝 3초 `resultSuccess`(success, `DONE_MS`) ② 제목 버튼(`text-headline truncate`) + `▾` + 탭 2개 이상이면 `· N`(caption tertiary), `aria-haspopup="dialog"`, 이름 `대화 목록 · 지금: {제목}` ③ 전체 허용 `Badge tone="danger"`, 머리 폭 480px 미만이면 글자를 `data-composer-compact-label` 방식으로 숨김(새 `@container overlay-head (width < 480px)` 규칙) ④ `IconButton icon="newChat" label="새 대화 탭"`(동작·리소스 경고 툴팁은 `ChatTabStrip`의 `open`·`addTitle`과 같게 — 그 둘을 `chat-tabs` 쪽 함수로 빼서 함께 씀) ⑤ `IconButton icon="minimize" label="대화 접기" shortcut="preview.toggleChat"`.
- CSS: `[data-overlay] [data-component="ChatHeader"], [data-overlay] [data-component="ChatOverview"] { display: none; }` (개요 열림 상태는 바꾸지 않음).
- "완료 3초": 머리가 자기 `useEffect`로 활성 탭 `running` true→false를 보고 3초 타이머(`PreviewPane`의 `clock`과 같은 방식).

- [ ] **Step 1: 실패하는 테스트**

```ts
expect(overlayTitleOf("로그인 버튼 크기 조정", "첫 프롬프트")).toBe("로그인 버튼 크기 조정");
expect(overlayTitleOf(null, "첫 프롬프트")).toBe("첫 프롬프트");
expect(overlayTitleOf(null, null)).toBe("새 대화");
```

- [ ] **Step 2: 실패 확인** → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 테스트 PASS, `npm run typecheck`, `npm run lint:css`
- [ ] **Step 5: 손으로 확인** — 겹친 대화 안 제목이 한 번(고정 프롬프트는 그대로), 대화 화면에서 개요를 켠 작업 공간으로 UI 모드에 들어가도 개요가 대화를 덮지 않음, UI 모드를 나가면 탭 막대·`ChatHeader`·개요가 그대로
- [ ] **Step 6: 커밋(승인 뒤)** — `[feat] 겹친 대화 머리를 한 줄로`

### Task 6: 좁은 폭 표시 규칙 (UC-06) · 목업 25-12, 25-13

CSS 컨테이너 쿼리(`@container chat-area`)만 더한다. 부품 변형 prop은 만들지 않는다(C6).

**Files:**
- Modify: `src/renderer/styles/theme.css`, `src/renderer/features/chat/CodeBlock.tsx:71·118·139`, `src/renderer/features/chat/DiffPreview.tsx`, `src/renderer/features/chat/ToolCard.tsx`(DiffPreview에 검토 열기 전달), `src/renderer/features/chat/ToolLine.tsx`(경로 폴더 span), `src/renderer/features/chat/TurnChangeSummary.tsx:143`(폴더 `PathText`), `src/renderer/features/chat/AutoRequestBlock.tsx:31`, `src/renderer/features/chat/ApprovalCard.tsx`(버튼 줄)
- Test: `src/renderer/features/chat/code-wrap.test.mts`(새, 순수 함수만)

**Interfaces:**
- Produces:
  - `CodeBlock` 줄바꿈 상태를 `"auto" | "on" | "off"`로(기본 `"auto"`), `<pre data-wrap={wrap}>`. `nextWrap(current: "auto" | "on" | "off", wrappedNow: boolean): "on" | "off"` — auto면 지금 보이는 것의 반대(`getComputedStyle(pre).whiteSpace !== "pre"`를 `wrappedNow`로), 아니면 뒤집기. `aria-pressed`는 auto일 때 `wrappedNow`.
  - `DiffPreview` 새 prop `onOpenReview?: () => void` — 12줄을 넘을 때 "전체 보기" 옆에 `검토 열에서 보기` 버튼(ToolCard가 `turnActions.review(path)`를 넘김). 기존 12줄 접기(`PREVIEW_LINES`)는 그대로 쓴다.
- CSS(theme.css, 기존 440/560/700 블록 옆):
  - `< 560px`: `[data-wrap="auto"] code-row`를 `whitespace-pre-wrap break-all`로(실제 선택자는 139행 줄 span), `[data-component="DiffPreview"] pre`의 `overflow-x: visible`·줄 글 `white-space: pre-wrap; overflow-wrap: anywhere`(기호 열 `--diff-sign-w`는 `shrink-0` 그대로), 말풍선·요청 블록 `--user-bubble-max: 100%`(컨테이너 자신이 아닌 자손 `[data-component="ChatPanel"]`에 변수 설정)
  - `< 440px`: `[data-component="AutoRequestBlock"] dl { grid-template-columns: 1fr }`, `[data-tool-dir]`·`[data-change-dir] { display: none }`
  - 모든 폭: 마크다운 표 래퍼에 `mask-fade-end`(넘칠 때만 — 기존 `useOverflow`를 쓰는 곳이면 그대로, 없으면 스크롤 유지만), `ApprovalCard` 버튼 줄 `flex-wrap`(순서 유지, 기본 버튼이 마지막 줄 오른쪽)

- [ ] **Step 1: 실패하는 테스트**

```ts
expect(nextWrap("auto", true)).toBe("off");
expect(nextWrap("auto", false)).toBe("on");
expect(nextWrap("on", true)).toBe("off");
expect(nextWrap("off", false)).toBe("on");
```

- [ ] **Step 2: 실패 확인** — `npx vitest run src/renderer/features/chat/code-wrap.test.mts` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 테스트 PASS, `npm run typecheck`, `npm run lint:css`
- [ ] **Step 5: 손으로 확인(25-12 비교)** — 360·440·560·720px에서 코드 블록·diff·승인 카드·요청 블록·턴 변경 요약에 가로 스크롤 없음(표 제외), 줄바꿈 토글로 그 블록만 끔, 넓은 대화 화면(>560px) 모양은 지금과 같음
- [ ] **Step 6: 커밋(승인 뒤)** — `[feat] 좁은 대화 폭 줄바꿈·경로 규칙`

### Task 7: 자동 접힘 없앰 + 핀을 자기 턴에 (UC-07) · 목업 25-11, 25-08(핀)

**Files:**
- Modify: `preview-model.mts`(+ 테스트), `src/shared/domain/preview.mts:107`(`PageCommandSchema` pin), `src/preload/pick-core.mts:63·142·393`(+ `pick-core.test.mts`), `src/renderer/features/preview/PreviewPane.tsx:396~412·497~501`

**Interfaces:**
- Produces:
  - `previewReducer`의 `turn`: `ended`는 상태를 그대로 돌려줌(`sent`·`needsAnswer`는 open 그대로). `userOpened`는 다른 곳에서 안 쓰게 되면 지운다(`grep userOpened`로 확인).
  - `PageCommand` pin: `{ type: "pin"; id: string /* ≤64자 */; rect: Rect; state: "active" | "done" | "clear" | "hint"; index?: number /* 1~5, hint 번호 */ }`
  - `PinValue = { readonly id?: string; readonly rect?: Rect; readonly state?: string; readonly index?: number } | null` — pick-core가 id별 표시 요소를 `Map`으로 들고, `clear`면 그 id 요소를 지움. `hint`는 파랑 1px 점선 + 왼쪽 위 번호 이름표(기존 `label` 모양). id가 없으면 `"pin"`(옛 호출 호환 불필요 — 호출처는 `PreviewPane` 하나).
  - `type PinMark = { readonly id: string; readonly rect: Rect }`, `type PinGroup = { readonly text: string; readonly pins: readonly PinMark[] }`
  - `endedPins(groups: readonly PinGroup[], finishedText: string | null): { readonly done: readonly PinMark[]; readonly rest: readonly PinGroup[] }` — `text === finishedText`인 첫 묶음만 꺼냄
- PreviewPane: `pinRef`(Rect 하나)를 `pinGroupsRef: PinGroup[]`로. `sendPick`은 보내기 전에 `{ text, pins: [{ id: crypto.randomUUID(), rect }] }`를 넣고 `active`. 구독에서 `event === "ended"`면 `endedPins(groups, prev.turns.at(-1)?.userText ?? null)` → `done` 핀들 초록 → `PIN_DONE_MS` 뒤 `clear`.

- [ ] **Step 1: 실패하는 테스트**

```ts
const sent = previewReducer({ ...initialPreview, on: true }, { type: "turn", event: "sent" });
expect(previewReducer(sent, { type: "turn", event: "ended" }).overlay).toBe("open");
// Review Focus 4: 사이에 평범한 턴이 끝나도 UI 핀은 그대로, 자기 턴에서만 초록
const groups = [{ text: "A", pins: [P1] }, { text: "B", pins: [P2] }];
expect(endedPins(groups, "그냥 질문")).toEqual({ done: [], rest: groups });
expect(endedPins(groups, "A")).toEqual({ done: [P1], rest: [groups[1]] });
expect(PageCommandSchema.safeParse({ type: "pin", id: "x".repeat(65), rect: R, state: "active" }).success).toBe(false);
```

  `pick-core.test.mts`: 두 id를 `active`로 → 표시 요소 2개, 하나만 `done` → 그 요소만 초록, `clear` → 그 요소만 사라짐.
- [ ] **Step 2: 실패 확인** — `npx vitest run src/renderer/features/preview src/preload/pick-core.test.mts src/shared/domain/preview.test.mts` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 같은 명령 PASS, `npm run typecheck`, `npm run build`(preload·주입 스크립트 빌드)
- [ ] **Step 5: 손으로 확인** — 보내고 턴이 끝나도 대화가 펼친 채(25-11), 접혀 있었으면 캡슐 "완료". 응답 중 UI 요청 하나 더 보내기(대기열) → 앞 턴 끝에 첫 핀만 초록. Electron 화면에서도 핀이 보임
- [ ] **Step 6: 커밋(승인 뒤)** — `[feat] 턴 끝 자동 접힘 없앰과 턴별 핀`

---

## R2 — 대화 불러오기 (C7~C9 · UC-08~UC-10)

### Task 8: 이어가기 규칙 하나로 (UC-09, UC-10) · 목업 25-10 ①③

같은 대화가 두 탭에서 이어지지 않게 앱 전체에서 막는다(Q7 A). 세 입구가 같은 함수를 쓴다.

**Files:**
- Modify: `src/shared/domain/chat-tabs.mts`(+ `chat-tabs.test.mts`), `src/renderer/features/chat-tabs/chat-tabs.mts`, `src/renderer/app/Workspace.tsx:838`(사이드 `SessionsPanel` `onResume`)·`:1135`(⌘K `CommandPalette` `onResume`)

**Interfaces:**
- Produces:
  - `tabWithSession(tabs: readonly { readonly id: string; readonly sessionId: string | null }[], sessionId: string, active: string): string | null` — 활성이 아닌 탭 중 그 세션을 가진 첫 탭 id (shared, 순수)
  - `resumeOrActivate(scope: WorkspaceScope, sessionId: string): Promise<boolean>` (renderer `chat-tabs.mts`) — 탭마다 `useChatStore.of(chatScopeFor(scope, id)).getState()`의 `session?.id ?? resumed?.sessionId ?? loadingSession`(헤더의 `chatSessionId`와 같은 값)으로 목록을 만들고: 지금 탭의 대화면 `false`, 다른 탭이면 `activateChatTab` 후 `true`, 아니면 `useChatCommands.of(chatOf(scope)).getState().commands?.resume(sessionId) ?? false`(전환 확인은 기존 `guarded`가 함 — 취소면 `false`)
- Workspace: `const resumeHere = (id: string) => void resumeOrActivate(scope, id).then((switched) => switched && usePreviewStore.of(scope).getState().on && previewDispatch({ type: "overlay", open: true, byUser: true }))` — 두 `onResume`과 Task 9 팝오버가 이것을 씀(C9). `chat-tabs.mts`는 preview를 모르게 둔다.

- [ ] **Step 1: 실패하는 테스트** (Review Focus 2)

```ts
const tabs = [{ id: "w", sessionId: "s1" }, { id: "w#2", sessionId: "s2" }];
expect(tabWithSession(tabs, "s2", "w")).toBe("w#2");
expect(tabWithSession(tabs, "s1", "w")).toBeNull(); // 지금 탭의 대화
expect(tabWithSession(tabs, "s9", "w")).toBeNull();
```

- [ ] **Step 2: 실패 확인** — `npx vitest run src/shared/domain/chat-tabs.test.mts` → FAIL
- [ ] **Step 3: 구현** — `resumeOrActivate`는 지금 탭이 그 세션이면 `false`를 돌려주되 UI 모드 펼침은 Workspace가 `switched`일 때만 하므로, 지금 탭 대화를 다시 고르면 아무 일도 없음(기존 `SessionsPanel`도 `sessionId !== activeId`일 때만 부름)
- [ ] **Step 4: 통과 확인** — PASS, `npm run typecheck`
- [ ] **Step 5: 손으로 확인** — 겹친 대화를 접은 채 사이드 대화 목록에서 이어가기 → 펼쳐져 보임(25-10 ③). 다른 탭에 열린 대화를 고르면 그 탭이 활성되고 기록을 다시 불러오지 않음. 응답 중인 탭에서 다른 대화 → 기존 전환 확인(25-10 ①), 취소면 그대로·접힌 채. ⌘K 팔레트도 같음
- [ ] **Step 6: 커밋(승인 뒤)** — `[feat] 이어가기를 다른 탭에 열린 대화로 보내고 UI 모드에서 펼침`

### Task 9: 대화 목록 팝오버 (UC-08) · 목업 25-09 ①~⑧

**Files:**
- Modify: `src/renderer/features/preview/OverlayChatHeader.tsx`(Task 5), `src/renderer/features/sessions/SessionsPanel.tsx:25~37·136~157·166·206`, `src/renderer/features/sessions/SessionRow.tsx`, `src/renderer/app/Workspace.tsx`(머리에 `resumeHere`·`SessionsPanel` 공통 props 전달), `src/renderer/styles/tokens.css`(`--session-popover-w: 320px`)

**Interfaces:**
- Consumes: Task 8 `resumeHere`, Task 5 `useTabState`·`isIdle`, `activateChatTab`, `closeChatTab`, `Popover`/`PopoverTrigger`/`PopoverContent`(`side="bottom" align="start" material="solid"`)
- Produces:
  - `SessionsPanel` 새 prop 둘(사이드 패널은 안 넘김 → 지금과 같음):
    - `lead?: (query: string) => React.ReactNode` — 루트 맨 위(머리 위)에 그림. 검색어를 받아 열린 탭을 거름
    - `openInTabs?: ReadonlySet<string>` — 이 세션 id들은 행 오른쪽에 caption "탭에 열림"(`SessionRow` 새 prop `openInTab?: boolean`)
  - 키 이동: `rowButtons()`가 `listRegion`이 아니라 **루트** 안의 `button[data-session-open]`을 모으고, `onListKey`를 루트에 붙인다 → `lead` 안 행 버튼에 `data-session-open`만 달면 ↓/↑가 열린 탭 → 목록 행으로 이어짐(검색 필드 ↓ = 첫 열린 탭 행, 첫 행 ↑ = 검색 필드). 사이드 패널은 `lead`가 없어 동작이 같다.
  - `openTabsMatching(tabs: readonly { id: string; name: string }[], query: string): readonly { id: string; name: string }[]` (preview-model, 이름 포함 검색·대소문자 무시)
- 팝오버(V2 3.3): 폭 `w-(--session-popover-w)`, 높이 인라인 `maxHeight: Math.min(560, 대화 높이 − 48)`(대화 높이 = 오른쪽 붙음이면 `pane.height − 32`, 아래면 Task 3 훅의 `height` — Workspace가 머리에 prop으로 넘김), 열린 탭 섹션은 탭이 1개거나 거른 결과가 없으면 숨김, 최대 5행 높이 후 섹션 안 스크롤. 행 = 상태 아이콘(머리 ①과 같음) + 이름(callout 말줄임) + 지금 탭이면 `Badge tone="neutral"` "현재", hover 시 `×`(바쁜 탭은 `ChatTabStrip`의 확인 대화상자 — 그 `AlertDialog` 부분을 `CloseBusyTabDialog`로 빼서 함께 씀). 행 선택 = `activateChatTab` → 닫힘. 아래 `SessionsPanel`의 `onResume` = `resumeHere` → 닫힘(취소여도 닫힘, V2 4장). 열면 검색 필드 포커스(`initialFocus`), Esc는 `SessionsPanel` 검색 필드 규칙(검색어 지움 → 한 번 더 blur)이 먼저 — 검색어가 빈 Esc만 팝오버를 닫게 `onSearchKey`가 이벤트를 막지 않음을 확인. 닫히면 `▾` 버튼으로 포커스. 등장 `--duration-fast` scale 0.97→1 + opacity(동작 줄이기면 opacity만). 머리 제목 버튼에서 `↓`도 연다.
- `openInTabs`: 팝오버가 열릴 때 탭마다 세션 id를 읽어(Task 8과 같은 읽기) 지금 탭 것을 뺀 집합.

- [ ] **Step 1: 실패하는 테스트** — `preview-model.test.mts`

```ts
const tabs = [{ id: "a", name: "로그인 버튼 크기 조정" }, { id: "b", name: "결제 폼 검증" }];
expect(openTabsMatching(tabs, "")).toEqual(tabs);
expect(openTabsMatching(tabs, "결제")).toEqual([tabs[1]]);
expect(openTabsMatching(tabs, "없음")).toEqual([]);
```

- [ ] **Step 2: 실패 확인** → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — PASS, `npm run typecheck`, `npx vitest run src/renderer/features/sessions`(기존 목록 모델 테스트가 그대로 통과)
- [ ] **Step 5: 손으로 확인(25-09)** — ▾ → 행 두 번 누름으로 지난 대화, 검색·결과 없음·불러오는 중·읽기 실패(`InlineError` 다시 시도)·탭 1개(섹션 없음)·"탭에 열림" 행, 키보드만으로 열기(Tab → ⏎/↓)·검색·↓↑·⏎·Esc 두 번·포커스 복귀. 사이드 대화 목록의 키 이동이 지금과 같은지
- [ ] **Step 6: 커밋(승인 뒤)** — `[feat] 겹친 대화 머리에서 대화 목록 팝오버`

---

## R3 — 붙이기·여러 대상 (C10~C15 · UC-11~UC-15)

### Task 10: 여러 대상 요청 글·파싱 (UC-13) · 목업 25-08

**Files:**
- Modify: `src/shared/domain/ui-request.mts`, `src/shared/domain/ui-request.test.mts`, `src/renderer/features/chat/auto-request.mts:84~101`(+ `auto-request.test.mts`), `src/renderer/features/preview/PreviewPane.tsx:494`(호출처 하나를 새 입력 모양으로)

**Interfaces:**
- Produces:
  - `UiTarget`(V2 5.1 그대로: `pick`·`url`·`viewport`·`app?`·`note`·`screenshot: boolean`), `UiRequestInput = { readonly prompt: string; readonly targets: readonly UiTarget[] /* 1~5 */ }` — 지금의 `url·viewport·pick·app`은 `targets[0]`으로 옮김
  - `UI_TARGETS_MAX = 5`, `uiRequestTitleMany(count: number): string` = `화면에서 고른 대상 ${count}개를 고쳐 주세요.`(파싱은 `/^화면에서 고른 대상 (\d+)개를 고쳐 주세요\.$/`), `UI_REQUEST_EMPTY_PROMPT = "대상별 메모와 스크린샷을 보고 고쳐 주세요."`
  - `buildUiRequest(input: UiRequestInput): string` — 대상 1개: 지금 출력과 **글자 하나 다르지 않게**, 메모가 있으면 화면 줄 다음에 `- 메모: …`만 더함. 2개 이상: `## 대상 1`~`## 대상 N`, 블록마다 화면·메모·종류·`- 스크린샷: K번째 이미지`/`없음`(있는 것끼리 번호)·소스·요소 줄. 소스 없는 대상이 하나라도 있으면 조건에 `NO_SOURCE`. 메모는 `oneLine`. 요청이 비면 `UI_REQUEST_EMPTY_PROMPT`.
  - `UiRequestSummary`에 `count: number`, `urls: readonly string[]`(대상 순서, 중복 포함), `areas: number` 추가. `url`·`source`·`tag`·`kind`·`size`는 대상 1의 값.
  - `parseUiRequest`: 제목이 셋 중 하나, `## 요청`은 마지막 `\n\n## 대상( 1)?\n` 앞까지(탐욕), 여러 대상이면 `\n\n## 대상 \d+\n`으로 나눠 블록마다 기존 줄 정규식. 제목의 N과 블록 수가 다르면 `null`.
  - `uiRequestSource`: 1개는 지금과 같음, 여러 개는 `UI 선택 ${count}개 · ${짧은 소스 또는 <tag>} 외 ${count − 1}`
  - `auto-request.mts` `uiRequestOf` 필드: 여러 개면 `요청`, `화면`(`/login` 또는 `/login 외 1곳` — 서로 다른 경로 수), `대상`(`3개 · 요소 2 · 영역 1`). 1개는 지금과 같음.

- [ ] **Step 1: 실패하는 테스트** — `ui-request.test.mts`(V2 5.4 목록)

```ts
// 1개·메모 없음: 기존 테스트의 기대 글을 그대로 (기존 케이스는 입력만 targets로 감싸서 유지)
expect(buildUiRequest({ prompt: P, targets: [T1] })).toBe(OLD_EXPECTED_TEXT);
expect(buildUiRequest({ prompt: P, targets: [{ ...T1, note: "모서리는 그대로" }] })).toContain(
  "(프리뷰 1280×800)\n- 메모: 모서리는 그대로\n- 종류: 요소",
);
const many = buildUiRequest({ prompt: "높이 맞춤", targets: [T1, T2_NO_SHOT, T3_AREA] });
expect(many.split("\n")[0]).toBe("화면에서 고른 대상 3개를 고쳐 주세요.");
expect(many).toContain("## 대상 3\n");
expect(many).toContain("- 스크린샷: 1번째 이미지");
expect(many).toContain("- 스크린샷: 없음");
expect(many).toMatch(/## 대상 3[\s\S]*- 스크린샷: 2번째 이미지/); // 없는 대상은 번호를 건너뛰지 않음
expect(buildUiRequest({ prompt: " ", targets: [T1, T2_NO_SHOT] })).toContain(`## 요청\n${UI_REQUEST_EMPTY_PROMPT}`);
// Review Focus 3: 메모·페이지 값의 줄바꿈으로 절을 만들 수 없음
const injected = buildUiRequest({ prompt: "x", targets: [{ ...T1, note: "a\n\n## 대상 9\n- 화면: evil" }, T2_NO_SHOT] });
expect(injected.match(/^## 대상 \d+$/gm)).toEqual(["## 대상 1", "## 대상 2"]);
expect(parseUiRequest(many)).toMatchObject({ count: 3, areas: 1, prompt: "높이 맞춤", source: T1_SOURCE });
expect(uiRequestSource(parseUiRequest(many)!)).toBe("UI 선택 3개 · LoginForm.tsx:42 외 2");
expect(parseUiRequest(many.replace("대상 3개", "대상 4개"))).toBeNull();
```

  `auto-request.test.mts`: 여러 대상 글의 필드가 `요청`·`화면 "/login 외 1곳"`·`대상 "3개 · 요소 2 · 영역 1"`.
- [ ] **Step 2: 실패 확인** — `npx vitest run src/shared/domain/ui-request.test.mts src/renderer/features/chat/auto-request.test.mts` → FAIL
- [ ] **Step 3: 구현** — `PreviewPane.sendPick`은 이 Task에서는 `targets: [{ pick, url, viewport, ...app, note: "", screenshot: screenshot !== null }]`로만 고친다(Task 13에서 첨부 길로 옮김)
- [ ] **Step 4: 통과 확인** — PASS, `npm run typecheck`
- [ ] **Step 5: 커밋(승인 뒤)** — `[feat] 여러 UI 대상 요청 글과 요청 블록`

### Task 11: UI 대상 첨부 종류와 보내기 (UC-12 데이터, UC-15) · 목업 25-06, 25-08

**Files:**
- Modify: `src/shared/domain/attachment.mts`(+ `attachment.test.mts`), `src/renderer/features/chat/use-chat-controller.mts:198~245`(보내기)·`:417~419`(다시 보내기), `attachmentMeta`·`switch`를 쓰는 곳(`AttachmentPreview.tsx`·`AttachmentTray.tsx`·`use-attachments.mts` — `npm run typecheck`가 빠진 분기를 알려 줌)

**Interfaces:**
- Consumes: Task 10 `UiTarget`·`buildUiRequest`·`UI_TARGETS_MAX`
- Produces:
  - `Attachment`에 `| { readonly kind: "uiTarget"; readonly id: string; readonly name: string; readonly target: UiTarget; readonly image: Extract<Attachment, { kind: "image" }> | null }` — `name`은 `pickChipOf` 글, `target.screenshot === (image !== null)`
  - `SentAttachment`의 uiTarget은 `image`를 `toSentAttachment(image)`(원본 base64 없이 축소본)로
  - `uiTargetsOf(attachments: readonly (Attachment | SentAttachment)[]): readonly Extract<…, { kind: "uiTarget" }>[]` (순서 = 칩 번호)
  - `uiRequestTextOf(text: string, attachments: readonly Attachment[]): string` — UI 대상이 없으면 `text` 그대로, 있으면 `buildUiRequest({ prompt: text, targets })`
  - `toUserMessage`: 이미지 = UI 대상 스크린샷(순서대로) 먼저, 그다음 `image` 첨부. 본문 처리는 그대로(감싸기는 `send`가 함)
  - `attachmentKey` uiTarget = `uiTarget:${url}:${종류·rect 반올림}:${note}` — 같은 대상·같은 메모면 기존 칩 강조(`mergeAttachments`), 메모가 다르면 새 칩
  - `resendable`: uiTarget도 뺌(글이 이미 요청 전체를 담음)
  - `attachmentMeta` uiTarget: `title` = 칩 글, `detail` = 메모 또는 `"스크린샷 없음"`/크기
- `use-chat-controller` `send`: 맨 앞에서 `const body = uiRequestTextOf(text, attachments)`, 이후 `text` 대신 `body`를 `toUserMessage`·`local.sent`·`holdMessage`·`unsentDraftOf`에 쓴다 — 말풍선(`userText`)과 기록이 모두 요청 블록이 되게. (V2 6장은 `toUserMessage` 안에서 감싸라고 했으나, `local.sent`는 `toUserMessage` 결과가 아닌 `text`를 말풍선에 쓰므로 그러면 보낸 직후 말풍선이 요청 블록이 아님 — 그래서 한 단계 앞에서 감쌈.)

- [ ] **Step 1: 실패하는 테스트** — `attachment.test.mts`

```ts
const a = uiTargetAttachment(T1, SHOT_A); // 테스트 도우미
const b = uiTargetAttachment(T2_NO_SHOT, null);
const message = toUserMessage(uiRequestTextOf("맞춰 주세요", [a, IMG, b]), [a, IMG, b]);
expect(message.images?.map((image) => image.data)).toEqual([SHOT_A.data, IMG.data]); // 대상 먼저
expect(message.text.split("\n")[0]).toBe("화면에서 고른 대상 2개를 고쳐 주세요.");
expect(uiRequestTextOf("그냥 글", [IMG])).toBe("그냥 글");
expect(attachmentKey(a)).toBe(attachmentKey({ ...a, id: "other" }));
expect(attachmentKey(a)).not.toBe(attachmentKey({ ...a, target: { ...a.target, note: "다른 메모" } }));
expect(toSentAttachment(a)).not.toHaveProperty("image.data");
expect(resendable([toSentAttachment(a)!])).toEqual([]);
```

- [ ] **Step 2: 실패 확인** — `npx vitest run src/shared/domain/attachment.test.mts` → FAIL
- [ ] **Step 3: 구현** — 타입 → 순수 함수 → `send` → 타입 검사가 가리키는 `switch` 분기(카드·미리보기는 Task 12에서 모양을 채우므로 여기서는 기존 이미지 카드처럼만)
- [ ] **Step 4: 통과 확인** — `npx vitest run src/shared/domain src/renderer/features/composer src/renderer/features/chat` PASS, `npm run typecheck`
- [ ] **Step 5: 커밋(승인 뒤)** — `[feat] UI 대상 첨부와 보낼 때 요청 글로 감싸기`

### Task 12: 컴포저 UI 대상 칩·보낸 타일 번호·미리보기 (UC-12) · 목업 25-06, 25-08

**Files:**
- Modify: `src/renderer/features/composer/AttachmentTray.tsx:126`(`AttachmentCard`)·`:391`(이미지 타일 분리)·`:284·306`, `src/renderer/features/composer/AttachmentPreview.tsx:59~96`, `src/renderer/styles/tokens.css`(`--ui-target-thumb: 40px`)
- Test: `src/renderer/features/composer/ui-target-chip.test.mts`(새, 순수 함수만)

**Interfaces:**
- Consumes: Task 11 `uiTargetsOf`
- Produces:
  - `uiTargetNumberOf(attachments: readonly (Attachment | SentAttachment)[], id: string): number | null` — UI 대상끼리의 1부터 번호(지우면 다시 매김)
  - 입력창 카드(V2 3.8): 40×40 썸네일(`rounded-md`, 없으면 `⌖` 아이콘 tertiary + 둘째 줄 "스크린샷 없음") · 첫 줄 번호 배지(16px 원, accent, `①`이 아닌 숫자 글) + 칩 글(callout 말줄임) · 둘째 줄 메모(caption secondary, 앞에 `rename` 아이콘 12px, 한 줄 말줄임). 메모 표시는 아이콘·글로만(상태 색 금지). 넘침 `+N`·`×`·Backspace·클릭/Space 미리보기는 기존 카드 동작 그대로.
  - 보낸 메시지(`mode="sent"`): UI 대상은 기존 64px 이미지 타일 줄에 섞어 그리고 왼쪽 위에 번호 배지.
  - `AttachmentPreview` uiTarget: 스크린샷 크게 + 칩 글·화면 주소·소스 + 메모.

- [ ] **Step 1: 실패하는 테스트**

```ts
expect(uiTargetNumberOf([FILE, A, IMG, B], B.id)).toBe(2);
expect(uiTargetNumberOf([FILE, B], B.id)).toBe(1);
expect(uiTargetNumberOf([FILE], FILE.id)).toBeNull();
```

- [ ] **Step 2: 실패 확인** → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — PASS, `npm run typecheck`, `npm run lint:css`
- [ ] **Step 5: 커밋(승인 뒤)** — `[feat] 컴포저 UI 대상 칩과 보낸 타일 번호`

### Task 13: 입력창 붙이기·키·안내 줄 (UC-11, UC-15) · 목업 25-05 ①~⑥, 25-06

**Files:**
- Modify: `src/renderer/features/preview/PickInput.tsx`, `src/renderer/features/preview/PreviewPane.tsx`(`sendPick`·새 `attachPick`·핀 구독), `preview-model.mts`(+ 테스트), `src/renderer/stores/selection-bridge.mts`, `src/renderer/app/ChatTabView.tsx:172~179`

**Interfaces:**
- Consumes: Task 11 `Attachment` uiTarget·`uiTargetsOf`, Task 10 `UI_TARGETS_MAX`, Task 7 `PinGroup`·`endedPins`, 기존 `captureRect`·`surface.capture`·`withThumbnail`·`screenshotAttachment`·`connectedCommands`·`requestComposerFocus`·`addAttachmentToChat`
- Produces:
  - `SelectionBridge`에 `uiTargets: number`(보이는 탭 컴포저의 UI 대상 수, 기본 0). `ChatTabView`는 `visible`일 때 `uiTargets: uiTargetsOf(attach.attachments).length`, 그리고 리뷰 탭(`reviewTab`, 253행)이면 `onAttach: null`.
  - `pickHintOf(input: { collected: number; running: boolean; attachable: boolean }): { readonly badge: string | null; readonly line: string; readonly attachDisabled: boolean }` — 0개 `line = "⏎ 보내기 · ⌘⏎ 대화에 붙이기"`; 1~4개 `badge = "대상 N개 모음 · ⌘⏎로 함께"`; 5개 `line = "대상은 한 번에 5개까지 · 먼저 보내거나 칩을 지우세요"`, `attachDisabled`; 응답 중이면 줄 끝에 `" · 응답 중이라 보내면 대기열"`; `attachable` false면 `attachDisabled`(툴팁 "이 대화는 리뷰 기록이라 붙일 수 없어요")
  - `PickInput` props 추가: `collected: number`, `attachable: boolean`, `onAttach: (note: string) => Promise<void>`. 키: `⏎`(Shift·조합 중 아님) 보내기(글 없으면 무시), `⌘⏎` 붙이기(글 없어도, `attachDisabled`면 무시). 버튼 `[📎]`(`IconButton icon="attach" label="대화에 붙이기"`) + `[↵]`. 안내 줄은 늘 보임(높이 96 유지). 경고 배지는 `Badge tone="warning"` caption. `focusKey`가 바뀔 때 글이 있었으면 안내 줄 첫머리 "앞 대상은 버렸어요"를 2초(토스트 없음).
  - `PreviewPane`:
    - `uiTargetOfPick(input: { pick: PickResult; url: string; viewport: Size; app?: { title: string }; note: string; image: ImageAttachment | null }): Attachment`(preview-model, 순수) — `name = pickChipOf`
    - `capturePick(): Promise<{ target; image } | null>` — 지금 `sendPick` 앞부분(캡처·축소본·url·viewport·app)을 뺀 공통 부분
    - `sendPick(prompt)` = `capturePick` → `uiTargetOfPick(note: "")` → `openChat()` → `commands.send(prompt, [attachment])` → `pickCleared` (요청 글은 Task 11의 `send`가 만듦, 1개·메모 없음이라 지금과 같은 글)
    - `attachPick(note)` = `capturePick` → `uiTargetOfPick(note)` → `addAttachmentToChat` → `dispatch({ type: "overlay", open: true, byUser: true })` → `pickCleared` → `requestAnimationFrame(requestComposerFocus)`. 핀은 만들지 않음.
    - 핀: Task 7의 "보내기 전 직접 넣기"를 지우고, 활성 탭 대화 구독에서 `next.queued`가 늘면 새 메시지의 `uiTargetsOf(attachments)` 중 지금 화면(`sameScreen(target.url, currentUrl)` — origin+pathname+search 비교)과 같은 것만 `{ text, pins: [{ id: attachment.id, rect }] }`로 넣고 `active`. 컴포저에서 보낸 칩과 입력창 보내기가 같은 길.
  - `sameScreen(a: string, b: string): boolean` (preview-model)

- [ ] **Step 1: 실패하는 테스트** — `preview-model.test.mts`

```ts
expect(pickHintOf({ collected: 0, running: false, attachable: true })).toEqual({ badge: null, line: "⏎ 보내기 · ⌘⏎ 대화에 붙이기", attachDisabled: false });
expect(pickHintOf({ collected: 2, running: false, attachable: true }).badge).toBe("대상 2개 모음 · ⌘⏎로 함께");
// 키 뜻은 모은 수와 상관없음: 5개면 붙이기만 막힘
expect(pickHintOf({ collected: 5, running: false, attachable: true })).toMatchObject({ attachDisabled: true, line: "대상은 한 번에 5개까지 · 먼저 보내거나 칩을 지우세요" });
expect(pickHintOf({ collected: 0, running: true, attachable: true }).line).toBe("⏎ 보내기 · ⌘⏎ 대화에 붙이기 · 응답 중이라 보내면 대기열");
expect(pickHintOf({ collected: 0, running: false, attachable: false }).attachDisabled).toBe(true);
expect(sameScreen("http://localhost:5173/login#a", "http://localhost:5173/login")).toBe(true);
expect(sameScreen("http://localhost:5173/login", "http://localhost:5173/signup")).toBe(false);
expect(uiTargetOfPick({ pick: AREA, url: U, viewport: V, note: "", image: null })).toMatchObject({ kind: "uiTarget", name: "320×160 영역 · 요소 2개", target: { screenshot: false } });
```

- [ ] **Step 2: 실패 확인** → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — `npx vitest run src/renderer/features/preview src/shared/domain` PASS, `npm run typecheck`
- [ ] **Step 5: 손으로 확인(25-05·25-06)** — 요소 2 + 영역 1(글 없이 `⌘⏎`)을 모아 컴포저에 글 쓰고 ⏎ → 말풍선이 요청 블록 "UI 선택 3개 · …", 타일 ①②③, 같은 화면 대상마다 핀 → 끝나면 초록. 모은 채 입력창 `⏎` → 그 대상만 보내지고 칩은 남음. 6번째 붙이기 막힘. 입력 중 다른 대상 클릭 → "앞 대상은 버렸어요" 2초. 리뷰 탭 활성 → `[📎]` 비활성. Electron 대상도 같은 흐름(화면 줄이 Electron 형식). 대상 1개·메모 없음 보내기 결과 글이 이전과 같음(기존 `ui-request` 테스트로 보장)
- [ ] **Step 6: 커밋(승인 뒤)** — `[feat] 고른 대상을 대화에 붙이기와 입력창 키 안내`

### Task 14: 칩 hover 하이라이트 (UC-14) · 목업 25-07

**Files:**
- Modify: `preview-model.mts`(+ 테스트), `src/renderer/features/composer/AttachmentTray.tsx`(uiTarget 카드 hover·포커스), `src/renderer/features/preview/PreviewPane.tsx`

**Interfaces:**
- Consumes: Task 7 pin `hint` 상태·`index`, Task 12 `uiTargetNumberOf`, Task 13 `sameScreen`
- Produces:
  - `PreviewState.hint: { readonly id: string; readonly url: string; readonly rect: Rect; readonly index: number } | null`, `PreviewAction` `{ type: "hint"; hint: PreviewState["hint"] }` — `toggle`로 나가면 `null`
  - `hintActionOf(hint: PreviewState["hint"], currentUrl: string | null): { readonly command: PageCommand | null; readonly tooltip: string }` — 같은 화면이면 `{ type: "pin", id: `hint-${id}`, rect, state: "hint", index }` + 툴팁 "붙일 때 위치", 아니면 `null` + `다른 화면 · ${경로}`
- 카드: uiTarget 카드 `onPointerEnter`/`onFocus` → 프리뷰 스토어에 `hint`(채팅 범위에서 불러도 작업 공간 스토어 — `createScoped`), `onPointerLeave`/`onBlur` → `null`. 툴팁 글은 카드가 `hintActionOf`의 `tooltip`으로(UI 모드가 아니면 툴팁·하이라이트 없음). PreviewPane은 `hint` 변화를 보고 이전 힌트 `clear` → 새 힌트 command.

- [ ] **Step 1: 실패하는 테스트**

```ts
const hint = { id: "a", url: "http://localhost:5173/login", rect: R, index: 2 };
expect(hintActionOf(hint, "http://localhost:5173/login")).toEqual({ command: { type: "pin", id: "hint-a", rect: R, state: "hint", index: 2 }, tooltip: "붙일 때 위치" });
expect(hintActionOf({ ...hint, url: "http://localhost:5173/signup" }, "http://localhost:5173/login")).toEqual({ command: null, tooltip: "다른 화면 · /signup" });
expect(previewReducer({ ...on, hint }, { type: "toggle", layout: L }).hint).toBeNull();
```

- [ ] **Step 2: 실패 확인** → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — PASS, `npm run typecheck`, `npm run build`
- [ ] **Step 5: 손으로 확인(25-07)** — 칩 ② hover → 프리뷰에 파랑 점선 + "2", 떠나면 사라짐. 다른 화면 칩은 툴팁만. 키보드 포커스로도 같음
- [ ] **Step 6: 커밋(승인 뒤)** — `[feat] UI 대상 칩 hover 시 프리뷰 위치 표시`

---

### Task 15: 마무리 — 전체 검사 · e2e 한 번 · 리뷰 한 번 · 문서

**Files:**
- Modify: `e2e/ui-mode.e2e.mts`, `docs/design/UI-MODE-CHAT-V2.md`(상태 "구현 완료" + 11장 구현 확인), `docs/design/UI-MODE-PREVIEW.md`(U5·U7이 C1·C16으로 바뀌었다는 한 줄)

시나리오(기존 `ui-mode.e2e.mts`의 테스트 서버·가짜 Agent Host 방식 그대로, 기본 투명 모드):
1. 폭 조절: 핸들 키 `←` 다섯 번 → 틀 폭 520px, 앱 재시작 없이 `view.overlayChatWidth === 520`(설정 읽기)
2. 팝오버 이어가기: 대화 두 개 만든 뒤 머리 ▾ → 두 번째 행 ⏎ → 그 대화 기록, 겹친 대화가 펼쳐져 있음
3. 두 대상 붙여 보내기: ⌘⇧C → 요소 클릭 → `⌘⏎` → ⌘⇧C → 다른 요소 → 메모 쓰고 `⌘⏎` → 컴포저 칩 2개 → 글 쓰고 ⏎ → 말풍선 요청 블록 "UI 선택 2개", 가짜 Host가 받은 메시지의 이미지 수 2

- [ ] **Step 1: e2e 작성**
- [ ] **Step 2: 전체 검사** — `npm run verify` → 모두 통과(typecheck·lint·lint:css·format:check·vitest·build·check:no-fake)
- [ ] **Step 3: e2e(한 번)** — `npm run e2e -- e2e/ui-mode.e2e.mts e2e/ui-mode-electron.e2e.mts e2e/chat-tabs.e2e.mts` → PASS
- [ ] **Step 4: 하위 에이전트 코드 리뷰(한 번)** — 이 브랜치 전체 diff를 `superpowers:requesting-code-review`로. 지적을 고친 뒤 Step 2만 다시
- [ ] **Step 5: 완료 기준 대조** — V2 7장 R1·R2·R3 완료 기준을 한 줄씩 손으로 확인하고 11장에 결과·확인 못 한 것 기록
- [ ] **Step 6: 커밋(승인 뒤)** — `[test] UI 모드 대화 v2 e2e와 구현 기록`

---

## Task 요약

| Task | 이름 | 단계 | UC | 목업 |
|---|---|---|---|---|
| 1 | 투과 클릭 통과 확인 | R1 | UC-03 전제 | 25-04 |
| 2 | 폭·높이·붙임 규칙과 저장 | R1 | UC-01, UC-02 | 25-01, 25-03 |
| 3 | 폭 핸들 + Workspace 연결 | R1 | UC-01 | 25-02, 25-03 |
| 4 | 선택 중 투과 + 입력창 z-30 | R1 | UC-03, UC-04 | 25-04, 25-05 |
| 5 | 겹친 대화 머리 한 줄 | R1 | UC-05 | 25-01, 25-11, 25-13 |
| 6 | 좁은 폭 표시 규칙 | R1 | UC-06 | 25-12, 25-13 |
| 7 | 자동 접힘 없앰·턴별 핀 | R1 | UC-07 | 25-11 |
| 8 | 이어가기 규칙 하나로 | R2 | UC-09, UC-10 | 25-10 |
| 9 | 대화 목록 팝오버 | R2 | UC-08 | 25-09 |
| 10 | 여러 대상 요청 글·파싱 | R3 | UC-13 | 25-08 |
| 11 | UI 대상 첨부와 보내기 | R3 | UC-12, UC-15 | 25-06, 25-08 |
| 12 | 컴포저 칩·보낸 타일 번호 | R3 | UC-12 | 25-06, 25-08 |
| 13 | 입력창 붙이기·키·안내 줄 | R3 | UC-11, UC-15 | 25-05, 25-06 |
| 14 | 칩 hover 하이라이트 | R3 | UC-14 | 25-07 |
| 15 | 검사·e2e·리뷰·문서 | 마무리 | 전체 | — |
