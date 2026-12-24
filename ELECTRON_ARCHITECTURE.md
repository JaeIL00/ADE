# Claude ADE Electron 아키텍처 설계서

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v0.2 |
| 작성일 | 2026-09-23 |
| 작성자 | Electron 엔지니어 (Claude) / 검토: Jay |
| 기준 문서 | [PRD.md](PRD.md) v0.2, [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) v0.2, [mockups/](mockups/README.md) |
| 대상 독자 | Claude ADE 개발팀 |
| 상태 | 설계 검토 중 |

---

## 0. 문서 범위

이 문서는 **"무엇으로, 어떤 구조로 만드는가"** 를 정합니다. 일정, 작업 순서, 담당자 같은 구현 계획은 다루지 않습니다 (별도 문서).

| 장 | 내용 |
| --- | --- |
| 1 | 핵심 결정 요약 |
| 2 | 기술 스택과 버전 (리서치 결과) |
| 3~5 | 프로세스 구조, 보안, IPC |
| 6 | 디렉터리 구조 |
| **7** | **TypeScript 설계** |
| **8** | **Tailwind CSS 설계 (디자인 토큰 연결)** |
| **9** | **UI 라이브러리 설계** |
| 10~14 | 상태 관리, macOS 통합, 도메인별 설계, 성능, 품질·패키징 |
| 15 | 오픈 이슈 |

규칙의 강도는 DESIGN_SYSTEM.md와 같은 표기(**반드시** / **권장** / **금지**)를 씁니다.

---

## 1. 핵심 결정 요약

| # | 결정 | 근거 |
| --- | --- | --- |
| A1 | **Electron 45 + electron-vite 6 + Vite 8** | 2026-10-22 메이저 업데이트. electron-vite 6이 Vite 8(rolldown)을 peer로 지원합니다 (이전: Electron 44 + electron-vite 5 + Vite 7). |
| A2 | **TypeScript 7 (타입 검사) + TypeScript 6 (도구용) 병행 설치** | TS 7.0은 JS API가 없어 typescript-eslint(peer `<6.1`)가 동작하지 않습니다. |
| A3 | **Tailwind CSS v4 (CSS-first), 기본 테마 전체 제거 후 디자인 토큰만 등록** | 토큰 밖의 색·간격을 클래스로 만들 수 없게 해 DESIGN_SYSTEM 15.5를 강제합니다. |
| A4 | **UI 프리미티브: Base UI (`@base-ui/react`) + shadcn/ui 레지스트리 코드를 복사해 토큰으로 다시 입힘** | 헤드리스이고, 2026-07부터 shadcn 기본값이며, 앱에 필요한 Menu·Combobox·Autocomplete·Meter·Toast·Toolbar를 한 패키지로 제공합니다. |
| A5 | **Main은 얇게 유지하고, 무거운 작업은 `utilityProcess` 3개(Agent·Workspace·PTY Host)로 분리** | 스트리밍, 파일 감시, 터미널 출력이 창 이벤트 루프를 막지 않고, 네이티브 모듈 충돌이 앱 전체를 죽이지 않습니다. |
| A6 | **Host 소유 기능은 Renderer ↔ Host `MessagePort`로 직접 통신 (명령·스트림 모두)** | Main을 거치는 중계와 이중 직렬화를 없애 첫 토큰 지연 +300ms 이내(PRD 8)를 지킵니다. Main은 창·네이티브·설정 명령만 처리합니다. |
| A7 | **모든 채널은 타입 계약 파일 + zod 런타임 검증** | 타입과 경계 검증을 한 곳에서 관리합니다. |
| A8 | **Renderer 상태: Zustand(클라이언트·스트림) + TanStack Query(Host 소유 자원)** | 이벤트로 캐시를 무효화하는 방식이 파일·Git 상태와 잘 맞습니다. |
| A9 | **Claude 실행 파일은 사용자가 설치한 `claude`를 기본으로 사용** | 터미널의 Claude Code와 같은 바이너리·설정·로그인 상태를 공유합니다 (PRD ST-01, 12.1). |
| A10 | **Monaco는 코어 에디터만 로드하고, 구문 강조는 Shiki, 진단은 프로젝트 TypeScript 서버에서 받음** | 번들이 작아지고, 채팅 코드 블록과 색이 같으며, "낡은 진단"의 원인인 Monaco 내장 TS 워커를 없앱니다. |

---

## 2. 기술 스택

### 2.1 버전 고정표

2026-09-23 기준 npm 최신 버전을 조사한 결과이며, 2026-10-22에 메이저 업데이트(Electron 45, electron-vite 6, Vite 8)를 반영했습니다. **반드시** `package.json`에 `~` 범위로 고정하고, 메이저 업그레이드는 이 문서를 먼저 갱신합니다.

| 영역 | 패키지 | 버전 | 비고 |
| --- | --- | --- | --- |
| 런타임 | `electron` | 45.0.x | Chromium 156, Node 24.22. **macOS 13 이상** (PRD 호환성과 일치). 45부터 sandbox preload는 `require("electron")`만 가능(`events`·`Buffer` 등 shim 제거) |
| 빌드 | `electron-vite` | 6.0.x | main / preload / renderer 통합 설정, HMR, `?modulePath` (utilityProcess 진입점) |
| 빌드 | `vite` | 8.3.x | rolldown 기반. preload 단일 파일은 `codeSplitting: false` (`inlineDynamicImports`는 폐지 예정) |
| 빌드 | `@vitejs/plugin-react` | 6.1.x | Vite 8 필요 |
| 패키징 | `electron-builder` · `@electron/fuses` | 26.15.x · 최신 | 코드 서명, 공증, fuse 설정 |
| 언어 | `typescript` (TS 7, 별칭) | 7.0.x | 타입 검사 전용 (7.2) |
| 언어 | `@typescript/typescript6` | 6.0.x | ESLint 등 API가 필요한 도구용 |
| UI | `react` / `react-dom` | 19.3.x | |
| 스타일 | `tailwindcss` / `@tailwindcss/vite` | 4.3.x | |
| 프리미티브 | `@base-ui/react` | 1.8.x | 단일 패키지, 트리 셰이킹 |
| 스타일 조합 | `class-variance-authority` · `clsx` · `tailwind-merge` | 0.7 · 2.1 · 3.7 | shadcn 코드와 같은 조합 |
| 아이콘 | `lucide-react` | 1.47.x | 목업은 `lucide@0.460` 기준 (15장 O4) |
| 상태 | `zustand` | 5.0.x | |
| 서버 상태 | `@tanstack/react-query` | 5.x | |
| 검증 | `zod` | 4.x | IPC 경계, 설정 파일 스키마 |
| 레이아웃 | `react-resizable-panels` | 4.x | 스플리터 (DESIGN_SYSTEM 10.5). v4는 px 단위 크기를 지원 |
| 가상 스크롤 | `@tanstack/react-virtual` | 3.x | 대화, 파일 트리, 대화 목록 |
| 에디터 | `monaco-editor` · `@monaco-editor/react` | 0.56 · 4.7 | 코어만 로드, CDN 로더 **금지** (12.3) |
| 구문 강조 | `shiki` · `@shikijs/monaco` | 4.4.x | JavaScript 정규식 엔진 사용 (4.2 CSP) |
| 마크다운 | `react-markdown` + `remark-gfm` | 10.x | |
| 터미널 | `@xterm/xterm` (+ fit, search, web-links, webgl 애드온) · `node-pty` | 6.0 · 1.2.0-beta.15 (정확히 고정) | node-pty는 네이티브 모듈. 1.1.0은 macOS에서 spawn마다 `/dev/ptmx` fd를 남겨 베타로 고정 (`src/hosts/pty/ptmx-leak.test.mts`). 베타가 모든 플랫폼 바이너리를 배포해 `electron-builder.yml`에서 darwin-arm64 외 제외 |
| Claude | `@anthropic-ai/claude-agent-sdk` | 0.3.x (정확히 고정) | PRD R3 |
| Git | `git` CLI 직접 실행 | — | 사용자 SSH·credential·hooks를 그대로 사용. 파서는 직접 작성 (12.2) |
| 파일 감시 | `@parcel/watcher` | 2.6.x | 네이티브 FSEvents, 1만 개 파일 규모 대응 |
| 로그 | `electron-log` | 5.x | 모든 프로세스 공통 |
| 테스트 | `vitest` · `@playwright/test` | 5.0 · 1.63 | Playwright `_electron` |
| 컴포넌트 카탈로그 | `storybook` | 10.x | DESIGN_SYSTEM 15.5 필수 |
| 린트 | `eslint` · `typescript-eslint` · `eslint-plugin-better-tailwindcss` · `stylelint` + `stylelint-declaration-strict-value` | 10 · 8.70 · 4.7 · 17 · 1.12 | |
| 포맷 | `prettier` + `prettier-plugin-tailwindcss` | — / 0.8 | 클래스 순서 자동 정렬 |

### 2.2 검토했지만 채택하지 않은 선택지

| 영역 | 후보 | 기각 이유 |
| --- | --- | --- |
| 빌드 | Vite 8 (Rolldown) | electron-vite 5가 아직 지원하지 않습니다. 지원 후 재검토합니다 (O3). |
| 빌드 | Electron Forge + Vite 플러그인 | preload·main HMR, utilityProcess 진입점, 격리 빌드를 직접 맞춰야 합니다. electron-vite가 더 단순합니다. |
| IPC | `electron-trpc` | 0.7에서 정체되어 있고, Host와 MessagePort로 직결하는 설계(A6)와 맞지 않습니다. |
| Git | `simple-git` | 필요한 명령이 `status --porcelain=v2`, `diff`, `commit`, `push` 정도라 래퍼의 이점이 작고, 출력 파서를 직접 두는 편이 테스트하기 쉽습니다. |
| 스타일 | CSS Modules, vanilla-extract | 요구사항이 Tailwind이고, 목업 토큰을 옮기기에도 Tailwind v4의 CSS 변수 방식이 더 가깝습니다. |
| UI | MUI, Mantine, HeroUI, Ant Design | 기본 테마가 있는 라이브러리로, DESIGN_SYSTEM 15.5에서 **금지**합니다. |
| 명령 팔레트 | `cmdk` | Base UI Autocomplete로 대체해 의존성을 하나 줄입니다. |
| 토스트 | `sonner` | Base UI Toast로 대체합니다. |
| 파일 감시 | chokidar 5 | 대규모 저장소에서는 `@parcel/watcher`(네이티브 FSEvents)가 CPU·메모리 면에서 유리합니다. |
| 에디터 | Monaco 전체 번들 (TS 언어 워커 포함) | 자동완성은 비목표(PRD 3.2)이고, 내장 TS 워커의 진단은 프로젝트 상태와 어긋나 TS-06 문제의 원인이 됩니다. |

---

## 3. 프로세스 아키텍처

### 3.1 구조

```mermaid
flowchart LR
  subgraph R["Renderer (React, sandbox)"]
    UI[UI · Zustand · TanStack Query]
  end
  subgraph P["Preload (CJS 번들)"]
    API["window.ade"]
  end
  subgraph M["Main (얇게 유지)"]
    WIN[창·메뉴·알림·네이티브 상태]
    MC[Main 명령: 대화상자·설정·창]
    SUP[Host 감독 + 포트 중개]
  end
  subgraph AH["Agent Host"]
    CS[ClaudeService · 커밋 메시지 생성]
  end
  subgraph WH["Workspace Host"]
    WS[파일·감시·Git·PR 조회<br/>TS 진단·대화 목록·사용량]
  end
  subgraph PH["PTY Host"]
    PTY[node-pty 세션]
  end

  UI --- API
  API -- "invoke / event" --- MC
  SUP -- "fork · 감시" --- AH
  SUP -- "fork · 감시" --- WH
  SUP -- "fork · 감시" --- PH
  API == "MessagePort" === AH
  API == "MessagePort" === WH
  API == "MessagePort" === PH
  CS --> CLI[["claude"]]
  WS --> EXT[["git · gh · tea · tsc"]]
```

### 3.2 프로세스별 책임

| 프로세스 | 책임 | 하지 않는 것 |
| --- | --- | --- |
| **Main** | 앱 수명주기, 단일 인스턴스 잠금, `BrowserWindow`, 네이티브 메뉴·알림·Dock 배지, 파일 대화상자, 창 포커스·강조색 전달, 앱 설정 저장, Host 생성·감시·재시작, MessagePort 중개 | 긴 연산, 스트림 중계, 파일·Git 작업 |
| **Agent Host** | Agent SDK `query()` 인스턴스 1개 유지(단일 세션), 스트리밍 입력 큐, `canUseTool` 승인 대기, interrupt, 모델·권한 모드 전환, 위험도(R0~R3) 계산, 커밋 메시지 일회성 호출 | UI 판단, 파일 쓰기 (claude가 직접 수행) |
| **Workspace Host** | 파일 트리·읽기·쓰기(경로 검증), 파일 감시, Git 명령, PR 조회(읽기 전용), TS 진단, 대화 목록·JSONL 사용량 집계 | 사용자 확인 없는 파괴 동작 |
| **PTY Host** | 터미널 세션 생성·입출력·크기 조절·종료, 백그라운드 작업 출력 보관 | 셸 명령 해석 |
| **Preload** | `contextBridge`로 `window.ade` 노출, MessagePort를 메인 월드로 전달, `webUtils.getPathForFile` 제공 | 비즈니스 로직 |
| **Renderer** | 화면 전체 | Node.js 접근 (불가능하게 설정) |

**Host 운영 원칙**

- Host 진입점은 electron-vite의 `?modulePath` import로 번들 경로를 얻어 `utilityProcess.fork()`로 실행합니다.
- **Host 간 포트는 쓰지 않습니다** (2026-10-22 제거): 받아 쓰는 Host가 없어 열린 채 버려졌습니다. 보호 브랜치(GT-14)는 Agent Host가 `git symbolic-ref` 한 줄을 직접 실행합니다.
- **지연 기동**: PTY Host는 처음 터미널을 열 때(Renderer가 연결할 때) 띄웁니다 (`createSupervisor`의 `lazy`).
- **보이기 제어**: Main은 들어간 작업 공간이 바뀔 때·Host가 (다시) 준비될 때 Workspace·Agent Host에 `visibility`를 보냅니다. Workspace Host는 감시·TS 서버를 줄이고, Agent Host는 응답·승인·질문·백그라운드 작업이 없으면 10분 뒤 claude CLI를 멈춥니다(다음 메시지에서 같은 대화로 이어서 시작, 이 대화의 세션 규칙이 있으면 멈추지 않음).
- **자식 프로세스 정리**: utilityProcess가 비정상 종료되면 그 자식(claude, pty 셸, tsc)은 고아 프로세스로 남습니다. 각 Host는 자식 PID를 생성·종료 때마다 Main에 보고하고(SDK가 띄우는 claude CLI는 Agent Host가 5초마다 `pgrep -P`로 자식 목록을 비교해 보고), Main은 Host의 `exit` 이벤트에서 남은 PID를 종료합니다.
- **재시작**: Main이 Host 종료를 감지하면 재시작하고 Renderer에 `host.crashed` 이벤트를 보냅니다. Agent Host 재시작 후에는 같은 `sessionId`로 `resume`할 수 있게 합니다 (PRD 8 안정성).
- **앱 종료**: Main은 Agent Host에 `interrupt`를 보내고 최대 2초 기다린 뒤 모든 Host와 남은 PID를 종료합니다.

### 3.3 실행 환경 변수 (PATH)

macOS에서 Finder·Dock으로 실행한 GUI 앱은 로그인 셸의 `PATH`를 물려받지 않습니다. 이대로 두면 `claude`, `git`, `gh`, `node`를 찾지 못합니다.

- Main은 시작할 때 `$SHELL -ilc` 로 구분 문자열 사이에 `env -0` 결과를 출력하게 해 로그인 환경을 한 번 읽고 캐시합니다. 대화형 셸의 인사말·프롬프트 출력이 섞여도 구분 문자열로 잘라냅니다. 시간 제한은 3초이고, 실패하면 `/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`을 씁니다.
- 모든 Host는 이 환경을 `utilityProcess.fork({ env })`로 받습니다. 터미널(TM-02), `claude` 경로 탐지(ST-01), Agent SDK의 `env` 옵션에 같은 값을 씁니다.

---

## 4. 보안 모델

PRD 8의 보안 요구사항을 Electron 설정으로 옮긴 것입니다. 아래 설정은 모두 **반드시** 지킵니다.

### 4.1 BrowserWindow

```typescript
// 보안 기본값이 적용된 webPreferences (main은 ESM이므로 import.meta.dirname 사용)
const secureWebPreferences: WebPreferences = {
  preload: join(import.meta.dirname, "../preload/index.cjs"),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  spellcheck: false,
};
```

- sandbox preload는 `require` 폴리필만 제공하므로 **preload는 단일 CJS 파일(`.cjs`)로 번들**합니다. 쓸 수 있는 모듈은 `contextBridge`, `ipcRenderer`, `webUtils`, `webFrame`, `nativeImage`, `crashReporter`와 Node의 `events`, `timers`, `url`뿐입니다. main과 Host는 ESM입니다.
- 프로덕션 Renderer는 `file://` 대신 `app://` 스킴에서 로드합니다. 앱 준비 전에 `protocol.registerSchemesAsPrivileged`로 `standard`, `secure` 권한을 등록하고, 준비 후 `protocol.handle`로 번들 폴더만 제공합니다.
- `session.setPermissionRequestHandler`와 `setPermissionCheckHandler`는 알림을 제외한 모든 권한(카메라, 마이크, 위치 등)을 거부합니다.
- `app.requestSingleInstanceLock()`으로 앱을 하나만 실행합니다. 두 번째 실행 시 기존 창을 앞으로 가져옵니다.

### 4.2 CSP

```
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';          # Monaco가 <style>을 주입함
img-src 'self' data: blob: ade-file:;      # 첨부 썸네일, 이미지 미리보기
font-src 'self' data:;                     # Monaco codicon
worker-src 'self' blob:;                   # Monaco 에디터 워커
connect-src 'self';
object-src 'none'; base-uri 'none'; frame-src 'none';
```

- Shiki는 기본 엔진(Oniguruma WASM) 대신 **JavaScript 정규식 엔진**(`createJavaScriptRegexEngine`)을 씁니다. 그래서 `script-src`에 `'wasm-unsafe-eval'`을 넣지 않아도 됩니다. JS 엔진이 처리하지 못하는 문법이 발견되면 그때 `'wasm-unsafe-eval'` 추가를 검토합니다.
- 개발 모드에서만 Vite HMR용 `ws://localhost:*`를 `connect-src`에 추가합니다.

### 4.3 탐색과 외부 링크

- `webContents.setWindowOpenHandler`는 항상 `deny`를 반환하고, `https:` URL과 **이 컴퓨터(루프백: localhost·127.0.0.1·[::1])의 `http:`** URL만 `shell.openExternal`로 기본 브라우저에서 엽니다(개발 서버 링크, `isOpenableExternal`). 외부 `http:`·`file:`·`javascript:`는 열지 않습니다.
- `will-navigate`는 앱 자신의 origin이 아니면 막습니다.
- 파일을 창에 떨어뜨려도 페이지가 이동하지 않도록 Renderer의 루트에서 `dragover`/`drop` 기본 동작을 막고, 첨부 처리(UP-01, FM-07)만 수행합니다.

### 4.4 IPC 경계

- `ipcMain.handle`은 `event.senderFrame`이 존재하고 그 **`origin`**이 앱 origin인지 확인합니다 (URL이 아니라 프레임을 제어하는 origin: `about:blank`·`blob:` 문서 대비, Electron 공식 권장 2026-09). prod는 `app://bundle`, dev는 `http://localhost:5183`.
- Host의 MessagePort는 Main이 앱 창에만 전달하므로 origin 검사가 필요 없습니다. 대신 **Host는 받은 모든 명령을 zod로 검증**합니다 (5.2). 검증 실패는 `IpcError { code: "INVALID_INPUT" }`으로 돌려줍니다.
- Preload가 포트를 메인 월드로 넘길 때 `window.postMessage(msg, window.location.origin, [port])`로 대상 origin을 지정합니다 (`"*"` 금지).
- **파일 경로 가드**: Workspace Host의 모든 파일 작업은 `realpath` 결과가 (열린 프로젝트 루트 ∪ 앱 데이터 폴더) 안에 있어야 합니다. 심볼릭 링크로 바깥을 가리키면 거부합니다.
- 로컬 이미지 미리보기(ED-04)와 첨부 썸네일은 `ade-file://` 커스텀 프로토콜로 제공하며, 같은 경로 가드를 거칩니다. Renderer에 임의 경로 읽기 API는 제공하지 않습니다. (구현: `src/main/protocol.mts` `handleFileScheme` — 요청 경로의 `realpath`가 **지금 창에 열린 프로젝트 루트**(realpath) 안이고 이미지 확장자일 때만 응답, 그 밖은 404. URL은 `ade-file://local<인코딩한 절대 경로>`, 공용 규칙은 `#shared/domain/image-file.mts`)
- 드래그한 파일의 경로는 `File.path`가 제거되었으므로 Preload의 `webUtils.getPathForFile(file)`로 얻습니다. 이 경로는 첨부 명령에만 쓰고, 경로 가드를 통과한 경우만 `@상대경로`로 참조합니다 (UP-04).

### 4.5 Electron Fuses

`@electron/fuses`로 패키징 시 다음을 설정합니다: `RunAsNode` 끔, `EnableNodeOptionsEnvironmentVariable` 끔, `EnableNodeCliInspectArguments` 끔, `OnlyLoadAppFromAsar` 켬, `EnableEmbeddedAsarIntegrityValidation` 켬, `EnableCookieEncryption` 켬.

- `RunAsNode`를 끄므로 Electron 실행 파일을 Node로 재사용하는 방식(`ELECTRON_RUN_AS_NODE`)은 쓸 수 없습니다. claude는 네이티브 바이너리로 실행하고(12.1), tsserver는 사용자 환경의 `node`로 실행합니다(12.3).
- fuse는 패키징 단계에서만 적용되므로, Playwright E2E(14.1)는 패키징 전 빌드로 실행합니다.

### 4.6 인증 정보

앱은 Claude·GitHub·Gitea 인증 토큰을 읽거나 저장하지 않습니다 (PRD 8, PR-06). Agent SDK를 호출할 때 `ANTHROPIC_API_KEY`를 주입하지 않고, `--bare` 모드를 쓰지 않습니다. Host에 넘기는 환경 변수에서도 `ANTHROPIC_API_KEY`는 제거합니다 (구독 로그인이 아닌 API 키 과금으로 바뀌는 것을 막기 위해).

---

## 5. IPC 설계

### 5.1 채널 종류

| 채널 | 방향 | 용도 | 예 |
| --- | --- | --- | --- |
| **Main 명령** (`ipcRenderer.invoke`) | Renderer → Main | Main이 소유한 기능 | `dialog.openFolder`, `settings.get`, `settings.update`, `window.setLayout`, `streams.connect` |
| **Main 이벤트** (`webContents.send`) | Main → Renderer | 드문 상태 변화 | `window.focusChanged`, `native.accentChanged`, `host.crashed`, `menu.command` |
| **Host 명령** (포트 위 요청-응답) | Renderer → Host | Host가 소유한 기능 | `git.commit`, `fs.readFile`, `session.list`, `ts.restart`, `pty.create` |
| **Host 스트림** (포트 위 이벤트) | Host → Renderer, 양방향 | 잦고 연속적인 데이터 | Claude 스트림 이벤트, 승인 요청·응답, 파일 변경 배치, 터미널 입출력, TS 진단 |

**포트 연결 순서**: Renderer가 `ade.invoke("streams.connect", { host: "agent" })` 호출 → Main이 `MessageChannelMain` 생성 → `port1`은 Host로(`child.postMessage(msg, [port1])`), `port2`는 Renderer로(`webContents.postMessage("host-port", msg, [port2])`) → Preload가 메인 월드로 전달(4.4). Host 명령은 포트 위에서 `requestId`로 응답을 짝짓는 작은 RPC 계층으로 처리합니다.

### 5.2 타입 계약 (단일 원천)

채널마다 계약 파일을 하나씩 둡니다. 핸들러 등록, Preload API, Renderer 클라이언트는 모두 계약에서 파생하므로, 채널 이름 오타나 타입 불일치는 컴파일 단계에서 드러납니다.

```
src/shared/ipc/
├── main.contract.mts       # Main 명령·이벤트
├── agent.contract.mts      # Agent Host 명령·스트림
├── workspace.contract.mts  # Workspace Host 명령·스트림
├── pty.contract.mts        # PTY Host 명령·스트림
└── rpc.mts                 # 포트 RPC 공통 타입 (요청 ID, Result, 취소)
```

```typescript
// Workspace Host 명령 계약: 이름 → 입력 스키마 + 출력 스키마
export const workspaceCommands = {
  "git.commit": {
    input: z.object({ message: z.string().min(1), amend: z.boolean().default(false) }),
    output: z.object({ hash: z.string(), hookOutput: z.string().optional() }),
  },
  "fs.readFile": {
    input: z.object({ path: ProjectPathSchema }),
    output: FileContentSchema,
  },
  // ...
} as const satisfies CommandMap;

export type WorkspaceCommand = keyof typeof workspaceCommands;
export type CommandInput<M extends CommandMap, C extends keyof M> = z.input<M[C]["input"]>;
export type CommandOutput<M extends CommandMap, C extends keyof M> = z.output<M[C]["output"]>;

// 모든 명령 결과는 예외 대신 Result로 전달
export type IpcResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: IpcError };
```

- 예외를 프로세스 경계 너머로 던지지 않습니다. 구조화 복제 과정에서 스택과 사용자 정의 필드를 잃기 때문입니다. **반드시** `IpcResult`로 돌려줍니다.
- Host 핸들러도 값 대신 `IpcResult<output>`을 반환합니다 (`src/hosts/rpc/server.mts`의 `Handlers<M>`). 도메인 오류(`FILE_CHANGED_EXTERNALLY` 등)는 `err(ipcError(code, message))`로, 예상하지 못한 예외만 서버가 `HANDLER_FAILED`로 바꿉니다.
- `IpcError.code`는 유니온 타입입니다 (`"INVALID_INPUT" | "PATH_OUTSIDE_WORKSPACE" | "GIT_PUSH_REJECTED" | "CLI_NOT_FOUND" | ...`). UI 문구(DESIGN_SYSTEM 13장: 원인 + 다음 행동)는 이 코드에 매핑합니다.
- 검증은 **입력 방향(Renderer → Main/Host)** 에만 합니다. Host → Renderer 이벤트는 신뢰하는 코드가 만든 값이므로 매번 검증하지 않습니다 (스트림 성능). 터미널 입력처럼 초당 수백 건인 메시지는 스키마 대신 `typeof` 검사만 합니다.

### 5.3 스트림 메시지

스트림 메시지는 `type` 필드로 구분하는 **판별 유니온**입니다. Agent SDK 원본 메시지(`SDKMessage`)를 Renderer로 그대로 보내지 않고, Agent Host에서 **앱 도메인 이벤트**로 변환합니다. SDK 형식이 바뀌어도(PRD R3) 변환 계층만 고치면 됩니다.

```typescript
// Agent Host → Renderer 도메인 이벤트
export type AgentEvent =
  | { type: "session.init"; sessionId: SessionId; model: string; tools: string[]; commands: SlashCommand[]; mcp: McpStatus[] }
  | { type: "text.delta"; turnId: TurnId; blockId: BlockId; text: string }
  | { type: "thinking.delta"; turnId: TurnId; blockId: BlockId; text: string }
  | { type: "tool.start"; turnId: TurnId; toolUseId: ToolUseId; parentToolUseId?: ToolUseId; tool: ToolCall }
  | { type: "tool.result"; toolUseId: ToolUseId; result: ToolResult }
  | { type: "approval.request"; requestId: RequestId; tool: ToolCall; risk: RiskLevel; protectedBranch?: string }
  | { type: "todo.update"; items: TodoItem[] }
  | { type: "api.retry"; attempt: number; delayMs: number }
  | { type: "rateLimit"; info: RateLimitInfo; receivedAt: number }
  | { type: "turn.end"; turnId: TurnId; usage: TurnUsage; costUsd: number; touchedPaths: ProjectPath[] }
  | { type: "error"; error: IpcError };
```

- 알 수 없는 SDK 메시지 유형은 변환 단계에서 버리고 로그만 남깁니다 (PRD 8 유지보수).
- `risk`(R0~R3, DESIGN_SYSTEM 10.4)는 Agent Host가 도구 이름과 명령 패턴으로 계산합니다. UI에서 다시 판단하지 않습니다.
- 턴 변경 요약(CH-12)의 `+/−` 통계는 Agent Host가 계산하지 않습니다. Renderer가 `turn.end`의 `touchedPaths`로 Workspace Host에 `git.diffStat`을 요청합니다. Git 상태의 원천을 Workspace Host 하나로 유지하기 위해서입니다.

---

## 6. 디렉터리 구조

```
claude-ade/
├── electron.vite.config.mts
├── electron-builder.yml
├── package.json                # "imports": { "#shared/*": "./src/shared/*" }
├── tsconfig.json               # 에디터용: references만 가짐
├── tsconfig.base.json
├── tsconfig.node.json          # main + hosts + preload
├── tsconfig.web.json           # renderer
├── resources/                  # 앱 아이콘, entitlements.mac.plist
└── src/
    ├── shared/                 # 모든 프로세스가 공유 (DOM·Node API 사용 금지)
    │   ├── ipc/                # 5.2 계약
    │   ├── domain/             # 브랜드 ID, ToolCall, GitStatus, 모델 매트릭스 …
    │   ├── shortcuts.mts       # DESIGN_SYSTEM 14장 단축키 단일 원천
    │   └── result.mts          # Result·assertNever 유틸
    ├── main/
    │   ├── index.mts           # 진입점
    │   ├── window.mts          # BrowserWindow 생성 (11.1)
    │   ├── menu.mts            # 네이티브 메뉴 (shortcuts.mts에서 생성)
    │   ├── native-state.mts    # 포커스·강조색 → Renderer
    │   ├── ipc.mts             # Main 명령 핸들러 + 검증
    │   ├── hosts/supervisor.mts# utilityProcess 생성·감시·재시작·PID 정리·포트 중개
    │   ├── shell-env.mts       # 3.3 로그인 환경 읽기
    │   └── store.mts           # JSON 파일 저장 (config.json, sessions.json)
    ├── hosts/
    │   ├── rpc/                # 포트 RPC 서버 (계약 기반 디스패치 + zod 검증)
    │   ├── agent/              # claude-service.mts, sdk-adapter.mts, risk.mts, commit-message.mts
    │   ├── workspace/          # fs, watcher, git, pr, diagnostics, sessions, usage
    │   └── pty/
    ├── preload/
    │   └── index.mts           # → index.cjs로 번들
    └── renderer/
        ├── index.html
        ├── main.tsx
        ├── env.d.mts           # window.ade 타입 선언
        ├── styles/
        │   ├── tokens.css      # mockups/shared/tokens.css 이식 (8.2 규칙에 따라 일부 이동)
        │   ├── theme.css       # Tailwind 진입점: @theme·variant·utility (8장)
        │   └── a11y.css        # DESIGN_SYSTEM 12.1
        ├── theme/              # monaco-theme.mts, xterm-theme.mts, icons.tsx
        ├── ipc/                # 계약 기반 클라이언트 (Main invoke, Host 포트 RPC)
        ├── components/
        │   ├── ui/             # 9장 스타일 입힌 프리미티브 (Button, Menu, Dialog …)
        │   └── layout/         # AppShell, Pane, Splitter
        ├── features/           # 목업 파셜과 1:1 (9.2)
        │   ├── titlebar/  activitybar/  explorer/  editor/  chat/
        │   ├── composer/  git/  terminal/  sessions/  usage/  settings/  diagnostics/
        ├── stores/             # Zustand 슬라이스 (.mts)
        ├── queries/            # TanStack Query 훅 (.mts)
        ├── hooks/              # 공통 훅 (.mts)
        └── lib/                # cn.mts, format.mts 등 순수 함수
```

- `features/*`의 경계는 목업의 `data-component` 이름과 `shared/partials.js` 주석(`<x-titlebar>` → `TitleBar.tsx` 등)을 그대로 따릅니다. 목업 Inspect 패널의 ❖ 배지 이름이 곧 컴포넌트 파일 이름입니다.
- `src/shared`는 어떤 프로세스에서도 import할 수 있어야 하므로 DOM·Node API를 **금지**합니다 (7.4의 tsconfig로 강제).

---

## 7. TypeScript 설계

### 7.1 결정

| 항목 | 결정 |
| --- | --- |
| 컴파일러 | **TypeScript 7.0** (Go 네이티브)으로 타입 검사. 6.0 대비 약 10배 빠릅니다. |
| 도구용 | **TypeScript 6.0**을 함께 설치. typescript-eslint 8.x는 `typescript <6.1`만 지원하고, TS 7.0에는 JS API가 없습니다 (7.1 예정). |
| 트랜스파일 | Vite가 타입을 제거만 합니다. `tsc`는 산출물을 만들지 않습니다 (`noEmit`). |
| 파일 확장자 | `.tsx`(React 컴포넌트), `.mts`(그 외 모든 모듈). `.ts`는 **금지**. |
| 모듈 | 전 프로세스 ESM. preload만 빌드 결과를 CJS로 출력합니다 (4.1). |

### 7.2 TS 7 / TS 6 병행 설치

TypeScript 공식 안내에 따라 npm 별칭을 씁니다.

```json
{
  "devDependencies": {
    "@typescript/native": "npm:typescript@~7.0.2",
    "typescript": "npm:@typescript/typescript6@~6.0.2"
  },
  "scripts": {
    "typecheck:node": "tsc --noEmit -p tsconfig.node.json --composite false",
    "typecheck:web": "tsc --noEmit -p tsconfig.web.json --composite false",
    "typecheck": "npm run typecheck:node && npm run typecheck:web"
  }
}
```

- `tsc`는 TS 7, `tsc6`는 TS 6 실행 파일입니다. CI와 에디터의 타입 검사 기준은 **TS 7**입니다.
- `typescript` 이름으로 import하는 도구(typescript-eslint 등)는 TS 6을 받습니다. 따라서 tsconfig는 **TS 6과 TS 7 모두에서 유효한 옵션만** 씁니다.
- `tsc -b`(빌드 모드)는 쓰지 않습니다. 참조된 프로젝트는 `composite`가 필요하고 `composite`는 출력(emit)을 요구해 `noEmit`과 함께 쓸 수 없기 때문입니다. 설정 파일별로 `--composite false`를 주어 검사합니다 (electron-vite 공식 템플릿과 같은 방식).
- TS 7.1에서 API가 나오고 typescript-eslint가 지원하면 별칭을 없앱니다 (O2).

### 7.3 TS 7 변경 사항에 따른 제약

| 항목 | TS 7 상태 | 우리 설정 |
| --- | --- | --- |
| `baseUrl` | 제거 | 경로 별칭은 package.json `imports`(`#shared/*`)만 사용. TS(`bundler` 해석)·Vite·Node가 모두 이해합니다. |
| `moduleResolution: node/node10/classic` | 제거 | `bundler` |
| `target: es5`, `downlevelIteration` | 제거 | `es2024` |
| `esModuleInterop` | 항상 true | 명시 불필요 |
| `types` | 기본값이 `[]` (자동 탐색 안 함) | 설정 파일마다 필요한 타입만 명시 (7.4) |
| `strict` | 기본 true | 명시 유지 (TS 6과 동작을 맞추기 위해) |

### 7.4 tsconfig 구성

설정을 Node 계열과 Web(Renderer)으로 나누고 `lib`·`types`를 다르게 줍니다. **Renderer에서 `node:fs`를 import하면 타입 오류**가 나도록 만드는 것이 목적입니다.

```jsonc
// tsconfig.base.json
{
  "compilerOptions": {
    "target": "es2024",
    "module": "esnext",
    "moduleResolution": "bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "erasableSyntaxOnly": true,          // enum·namespace·파라미터 프로퍼티 금지
    "allowImportingTsExtensions": true,  // 상대 import에 .mts/.tsx 명시
    "noEmit": true,
    "composite": true,                   // 에디터의 references 인식용. 검사 스크립트에서는 끔
    "skipLibCheck": true
  }
}
```

| 설정 파일 | include | `lib` | `types` |
| --- | --- | --- | --- |
| `tsconfig.node.json` | `src/main`, `src/hosts`, `src/preload`, `src/shared`, `electron.vite.config.mts` | `es2024` | `["node"]` |
| `tsconfig.web.json` | `src/renderer`, `src/shared` | `es2024`, `dom`, `dom.iterable` | `["vite/client"]` (Node 타입 없음) |

- `src/shared`는 두 설정 모두에 포함되므로, Node나 DOM 타입에 의존하면 한쪽에서 오류가 납니다. 공유 코드의 순수성이 자동으로 지켜집니다.
- 상대 import는 확장자까지 씁니다 (`import { cn } from "./cn.mts"`). `bundler` 해석에서 확장자 없는 경로는 `.mts`를 찾지 않기 때문입니다.
- `exactOptionalPropertyTypes`에서는 선택 속성에 `undefined`를 직접 넣을 수 없습니다. SDK 옵션처럼 값이 없을 수 있는 경우는 조건부 스프레드(`...(id ? { resume: id } : {})`)로 씁니다.

### 7.5 코딩 규칙 (팀 공통 + 타입 설계)

| 규칙 | 강도 | 설명 |
| --- | --- | --- |
| 화살표 함수만 사용 | 반드시 | `function` 키워드 금지 (ESLint `func-style: ["error", "expression"]`, `prefer-arrow-callback`) |
| 명령형 반복문 금지 | 반드시 | `for`, `while` 금지. 고차 함수 사용 (`no-restricted-syntax`) |
| 불변 업데이트 | 반드시 | 상태 타입은 `Readonly<>`·`ReadonlyArray<>`, 스프레드로 새 값 반환 |
| 주석은 한국어 | 반드시 | 무엇·왜만 간결하게 |
| `type` 우선 | 권장 | 선언 병합이 필요한 경우(전역 `Window` 확장)만 `interface` |
| `enum` 금지 | 반드시 | `as const` 객체 + 유니온 (`erasableSyntaxOnly`) |
| 브랜드 타입 | 반드시 | `SessionId`, `TurnId`, `ToolUseId`, `RequestId`, `ProjectPath`는 브랜드 문자열. ID 혼용을 컴파일 단계에서 막습니다. `ProjectPath`는 프로젝트 루트 기준 POSIX 상대 경로(루트 = `""`)이며 Renderer는 절대 경로를 다루지 않습니다 (D7). |
| 판별 유니온 + 완전성 검사 | 반드시 | 스트림 이벤트, 도구 호출, Git 상태, 위험도는 `type` 판별자로 분기하고 `default`에서 `assertNever` |
| `any` 금지 | 반드시 | 외부 데이터는 `unknown`으로 받아 zod로 좁힙니다 |
| `satisfies` 활용 | 권장 | 설정 상수, 아이콘 사전, IPC 계약에 사용해 리터럴 타입을 유지 |
| 예외 대신 Result | 권장 | 경계(IPC, Git, 파일)에서는 `Result<T, E>` 반환. 컴포넌트에서 try/catch 금지 |

```typescript
// 도메인 ID 브랜드 타입
type Brand<T, B extends string> = T & { readonly __brand: B };
export type SessionId = Brand<string, "SessionId">;
export type ProjectPath = Brand<string, "ProjectPath">;

// 판별 유니온 완전성 검사
export const assertNever = (value: never): never => {
  throw new Error(`처리하지 않은 경우: ${JSON.stringify(value)}`);
};
```

### 7.6 SDK 타입 격리 (부패 방지 계층)

- `@anthropic-ai/claude-agent-sdk`의 타입과 값은 **`src/hosts/agent/` 안에서만** import합니다 (ESLint `no-restricted-imports`).
- `sdk-adapter.mts`가 `SDKMessage` → `AgentEvent`(5.3), 앱의 `ChatConfig` → SDK `Options`를 변환합니다. PRD 7.3의 `toSdkOptions` 예시는 이 파일로 들어갑니다.
- 모델·effort·thinking 지원 매트릭스(PRD R4)는 `shared/domain/models.mts`의 타입 지정 상수로 관리하고, `system/init` 정보로 갱신합니다.

---

## 8. Tailwind CSS 설계

### 8.1 목표

1. DESIGN_SYSTEM의 **토큰 이름이 곧 클래스 이름**이 되게 합니다. 목업 Inspect 패널에서 본 토큰을 바로 클래스로 쓸 수 있어야 합니다.
2. Tailwind 기본 팔레트·간격·그림자를 **전부 제거**해, 토큰 밖의 값은 클래스로 만들 수 없게 합니다 (DESIGN_SYSTEM 3.1 "hex 금지", 5.1 "목록에 없는 값 금지").
3. 라이트·다크·고대비·창 비활성·Tinted 재질은 **CSS 변수만 바꿔서** 동작하게 합니다. 컴포넌트에 `dark:` 클래스를 쓰지 않습니다.

### 8.2 토큰 파이프라인

```
mockups/shared/tokens.css ──이식──▶ renderer/styles/tokens.css   (테마에 따라 값이 바뀌는 토큰 + 간격)
                                          │ var(--accent) …
                                          ▼
                                  renderer/styles/theme.css
                                  ├ @theme          ← 기본 테마 제거 (--*: initial)
                                  ├ @theme static   ← 테마 무관 토큰의 원천 (반경·글꼴·타입 스케일·easing)
                                  ├ @theme inline   ← tokens.css 변수를 Tailwind 네임스페이스에 연결
                                  ├ @custom-variant ← 창 비활성, Tinted 등
                                  └ @utility        ← 재질(glass)·그림자·드래그 영역
                                          │
                   ┌──────────────────────┼──────────────────────┐
                   ▼                      ▼                      ▼
             React 클래스          Monaco 테마 (readToken)   xterm 테마 (readToken)
```

**원천(source of truth) 규칙**

| 토큰 종류 | 원천 파일 | 이유 |
| --- | --- | --- |
| 색, 그림자, 유리 틴트 (테마 의존) | `tokens.css` | `[data-theme]`, `[data-contrast]`, `[data-window-focus]`, `[data-material]` 선택자로 값이 바뀝니다. |
| 간격, 바 높이, 컨트롤 높이, 레이아웃 치수, 모션 시간 | `tokens.css` | DS 이름(`--space-*`, `--inset-*`, `--bar-*`, `--duration-*`)을 손으로 쓴 CSS와 Monaco 설정에서도 참조합니다. Tailwind에는 `inline`으로 연결합니다. |
| 반경, 글꼴 패밀리, 타입 스케일, easing | `theme.css`의 `@theme static` | Tailwind 네임스페이스(`--radius-*`, `--font-*`, `--ease-*`)와 **이름이 같습니다.** 두 곳에서 정의하면 `--radius-sm: var(--radius-sm)` 같은 순환 참조가 생기므로 원천을 Tailwind로 옮기고, **tokens.css에서는 삭제**합니다. `static`으로 선언해 사용하지 않아도 CSS 변수가 항상 출력되게 합니다. |

**`inline`을 쓰는 이유**: `@theme inline`으로 연결하면 유틸리티가 `var(--color-surface)`가 아니라 `var(--bg-surface)`를 직접 참조합니다. 그래서 목업처럼 프레임·영역 단위로 `data-theme`을 바꿔도 하위 요소의 색이 올바르게 바뀝니다.

### 8.3 `theme.css` 골격

```css
/* Tailwind 진입점: 기본 테마 없이 디자인 토큰만 등록 */
@import "tailwindcss" source(none);
@source "../**/*.{tsx,mts}";

@import "./tokens.css";
@import "./a11y.css";

/* ── 1. 기본 테마 전체 제거 ───────────────────────── */
@theme {
  --*: initial;
}

/* ── 2. 테마 무관 토큰 (원천) ─────────────────────── */
@theme static {
  /* 반경 (DESIGN_SYSTEM 6.1) */
  --radius-xs: 4px;
  --radius-sm: 6px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-pane: 12px;
  --radius-xl: 16px;
  --radius-composer: 20px;
  --radius-full: 9999px;

  /* 글꼴 패밀리 (4.1) — 웹 폰트 로딩 금지 */
  --font-ui: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Apple SD Gothic Neo", sans-serif;
  --font-display: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Apple SD Gothic Neo", sans-serif;
  --font-mono: "SF Mono", ui-monospace, Menlo, "D2Coding", monospace;

  /* 타입 스케일 (4.2): DS의 --font-body → 클래스 text-body */
  --text-large-title: 26px;  --text-large-title--line-height: 32px;  --text-large-title--font-weight: 700;
  --text-title-1: 20px;      --text-title-1--line-height: 26px;      --text-title-1--font-weight: 600;
  --text-title-2: 15px;      --text-title-2--line-height: 20px;      --text-title-2--font-weight: 600;
  --text-headline: 13px;     --text-headline--line-height: 18px;     --text-headline--font-weight: 600;
  --text-body: 13px;         --text-body--line-height: 20px;
  --text-chat: 14px;         --text-chat--line-height: 22px;
  --text-callout: 12px;      --text-callout--line-height: 16px;
  --text-caption: 11px;      --text-caption--line-height: 14px;      --text-caption--font-weight: 500;
  --text-code: 12.5px;       --text-code--line-height: 19px;
  --text-terminal: 12.5px;   --text-terminal--line-height: 17px;

  --font-weight-regular: 400;
  --font-weight-medium: 500;
  --font-weight-semibold: 600;
  --font-weight-bold: 700;

  /* 모션 easing (8.2) */
  --ease-standard: cubic-bezier(0.2, 0, 0, 1);
  --ease-spring: cubic-bezier(0.34, 1.36, 0.64, 1);
  --ease-exit: cubic-bezier(0.4, 0, 1, 1);

  /* 창 너비 기준 (10.2 반응형). Electron에서는 뷰포트 = 창 */
  --breakpoint-compact: 1024px;
  --breakpoint-regular: 1280px;
  --breakpoint-wide: 1440px;

  /* 기본값: preflight와 transition-* 유틸리티가 참조 */
  --default-font-family: var(--font-ui);
  --default-mono-font-family: var(--font-mono);
  --default-transition-duration: 80ms;               /* --duration-instant */
  --default-transition-timing-function: cubic-bezier(0.2, 0, 0, 1);
}

/* ── 3. 테마 의존 토큰 연결 (값은 tokens.css) ───────── */
@theme inline {
  /* 배경·표면 */
  --color-window: var(--bg-window);
  --color-surface: var(--bg-surface);
  --color-surface-raised: var(--bg-surface-raised);
  --color-surface-sunken: var(--bg-surface-sunken);
  --color-hover: var(--bg-hover);
  --color-pressed: var(--bg-pressed);
  --color-selected-inactive: var(--bg-selected-inactive);
  --color-separator: var(--separator);
  --color-separator-strong: var(--separator-strong);

  /* 글자: text-fg, text-fg-secondary … */
  --color-fg: var(--text-primary);
  --color-fg-secondary: var(--text-secondary);
  --color-fg-tertiary: var(--text-tertiary);
  --color-link: var(--text-link);

  /* 액센트·상태 */
  --color-accent: var(--accent);
  --color-accent-hover: var(--accent-hover);
  --color-accent-subtle: var(--accent-subtle);
  --color-on-accent: var(--on-accent);
  --color-on-danger: var(--on-danger);
  --color-success: var(--success);
  --color-success-subtle: var(--success-subtle);
  --color-warning: var(--warning);
  --color-warning-subtle: var(--warning-subtle);
  --color-danger: var(--danger);
  --color-danger-subtle: var(--danger-subtle);
  --color-info: var(--info);
  --color-info-subtle: var(--info-subtle);

  /* Git·diff */
  --color-git-modified: var(--git-modified);
  --color-git-added: var(--git-added);
  --color-git-untracked: var(--git-untracked);
  --color-git-deleted: var(--git-deleted);
  --color-git-renamed: var(--git-renamed);
  --color-git-conflict: var(--git-conflict);
  --color-diff-add: var(--diff-add-bg);
  --color-diff-add-word: var(--diff-add-word);
  --color-diff-del: var(--diff-del-bg);
  --color-diff-del-word: var(--diff-del-word);

  /* 간격: DS 숫자 체계 그대로 (p-4 = 8px. Tailwind 관례와 다름에 주의) */
  --spacing-0: var(--space-0);
  --spacing-1: var(--space-1);
  --spacing-2: var(--space-2);
  --spacing-3: var(--space-3);
  --spacing-4: var(--space-4);
  --spacing-5: var(--space-5);
  --spacing-6: var(--space-6);
  --spacing-7: var(--space-7);
  --spacing-8: var(--space-8);
  --spacing-9: var(--space-9);
  --spacing-10: var(--space-10);

  /* 의미 간격 (5.2) — 컴포넌트는 이쪽을 먼저 사용 */
  --spacing-inset-panel: var(--inset-panel);
  --spacing-inset-content: var(--inset-content);
  --spacing-inset-card: var(--inset-card);
  --spacing-inset-dialog: var(--inset-dialog);
  --spacing-inset-page: var(--inset-page);
  --spacing-stack-xs: var(--stack-xs);
  --spacing-stack-sm: var(--stack-sm);
  --spacing-stack-md: var(--stack-md);
  --spacing-stack-lg: var(--stack-lg);
  --spacing-stack-xl: var(--stack-xl);
  --spacing-pane-gap: var(--pane-gap);

  /* 바·컨트롤 높이 (5.3, 5.4) */
  --spacing-bar-lg: var(--bar-lg);
  --spacing-bar-md: var(--bar-md);
  --spacing-bar-sm: var(--bar-sm);
  --spacing-control-mini: var(--control-mini);
  --spacing-control-sm: var(--control-sm);
  --spacing-control-md: var(--control-md);
  --spacing-control-lg: var(--control-lg);
  --spacing-content-max: var(--content-max);
}
```

**tokens.css 이식 시 변경 사항**

| 변경 | 내용 |
| --- | --- |
| 삭제 | `--radius-*`, `--font-ui`, `--font-display`, `--font-mono`, `--ease-*` (theme.css로 원천 이동) |
| 추가 | `--on-danger: #FFFFFF` (라이트·다크 공통). DS 11.1의 Destructive 버튼 글자색입니다. `--on-accent`는 다크 모드에서 어두운 색이라 위험 버튼에 쓸 수 없습니다. |
| 유지 | 나머지 전부. 목업과 같은 이름을 유지해야 Inspect 패널의 토큰과 1:1로 대응합니다. |

### 8.4 variant

`dark:`는 **정의하지 않습니다**. 색이 토큰으로 바뀌므로 컴포넌트가 테마를 알 필요가 없습니다. 테마별로 **모양**이 달라야 하는 드문 경우에만 아래 variant를 씁니다.

```css
/* 상태 선택자 variant */
@custom-variant theme-dark (&:where([data-theme=dark], [data-theme=dark] *));
@custom-variant window-blur (&:where([data-window-focus=blur], [data-window-focus=blur] *));
@custom-variant tinted (&:where([data-material=tinted], [data-material=tinted] *));
```

- 컴포넌트 상태 스타일은 Base UI가 붙이는 데이터 속성을 **대괄호 없는 형태**로 씁니다: `data-open:`, `data-highlighted:`, `data-disabled:`, `data-checked:`, `data-starting-style:`, `data-ending-style:`. 대괄호 형태(`data-[open]:`)는 8.8 린트에서 임의 값과 함께 막습니다.
- 포커스 링은 `focus-visible:` 하나만 씁니다 (DESIGN_SYSTEM 11.0).

### 8.5 재질·그림자·창 영역 유틸리티

유리 재질처럼 여러 속성이 묶여야 의미가 있는 것은 `@utility`로 한 이름에 묶습니다. 컴포넌트에서 `backdrop-*`를 조합하는 것은 **금지**합니다 (L3 위에 L3를 겹치는 실수를 막기 위해).

```css
/* 재질 계층 (DESIGN_SYSTEM 7.1) */
@utility glass-l1 {
  background: var(--glass-tint);
  backdrop-filter: blur(24px) saturate(180%);
}
@utility glass-l3 {
  background: var(--glass-tint-strong);
  backdrop-filter: blur(32px) saturate(180%);
  box-shadow: var(--glass-edge), var(--glass-highlight), var(--shadow-lg);
}
@utility surface-l2 { background: var(--bg-surface); }
@utility modal-l4 {
  background: var(--bg-surface-raised);
  box-shadow: var(--shadow-xl);
}

/* 그림자: Tailwind shadow 네임스페이스와 이름 충돌을 피해 elevation-* 사용 */
@utility elevation-sm { box-shadow: var(--shadow-sm); }
@utility elevation-md { box-shadow: var(--shadow-md); }
@utility elevation-lg { box-shadow: var(--shadow-lg); }
@utility elevation-xl { box-shadow: var(--shadow-xl); }

/* 타이틀 바 드래그 영역 */
@utility app-drag { -webkit-app-region: drag; }
@utility app-no-drag { -webkit-app-region: no-drag; }

/* 숫자 정렬 (사용량·비용) */
@utility numeric { font-variant-numeric: tabular-nums; }
```

`data-material="tinted"`이거나 시스템 "투명도 줄이기"(`prefers-reduced-transparency`)가 켜지면 tokens.css·a11y.css가 `--glass-tint`를 불투명 값으로 바꾸고 `.glass-l1, .glass-l3`의 `backdrop-filter`를 끕니다.

### 8.6 DS 토큰 → 클래스 대응표 (요약)

| DESIGN_SYSTEM 토큰 | 클래스 예 |
| --- | --- |
| `--bg-surface` / `--bg-surface-sunken` | `bg-surface` / `bg-surface-sunken` |
| `--text-secondary` | `text-fg-secondary` |
| `--accent-subtle` | `bg-accent-subtle` |
| `--separator` | `border-separator` |
| `--inset-panel` | `px-inset-panel` |
| `--stack-md` | `gap-stack-md`, `space-y-stack-md` |
| `--bar-md` | `h-bar-md` |
| `--control-sm` | `h-control-sm` |
| `--radius-pane` | `rounded-pane` |
| `--font-body` | `text-body` |
| `--font-code` | `font-mono text-code` |
| `--shadow-md` | `elevation-md` |
| L3 Floating Glass | `glass-l3` |
| `--duration-fast` + `--ease-standard` | `duration-(--duration-fast) ease-standard` |

- 크기를 조절하는 패널 너비처럼 **런타임에 바뀌는 값**은 CSS 변수로 넣고 변수 참조 문법을 씁니다: `style={{ "--side-w": "240px" }}` + `w-(--side-w)`.
- 대괄호 임의 값(`p-[13px]`, `bg-[#fff]`)은 **금지**입니다 (8.8 린트).

### 8.7 클래스 조합: `cn` + `cva`

shadcn 레지스트리 코드와 같은 방식(`cva` + `cn`)을 씁니다. 단, 테마 이름을 바꿨으므로 **`tailwind-merge`를 반드시 확장**해야 합니다. 확장하지 않으면 `text-body`(글자 크기)를 글자 색으로 오인해 `text-fg`와 충돌한다고 보고 하나를 지우고, `px-inset-panel` 같은 의미 간격은 병합 대상으로 인식하지 못합니다.

```typescript
// 커스텀 테마를 인식하는 tailwind-merge
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      spacing: [
        "inset-panel", "inset-content", "inset-card", "inset-dialog", "inset-page",
        "stack-xs", "stack-sm", "stack-md", "stack-lg", "stack-xl", "pane-gap",
        "bar-lg", "bar-md", "bar-sm", "control-mini", "control-sm", "control-md", "control-lg", "content-max",
      ],
      radius: ["pane", "composer"],
      text: ["large-title", "title-1", "title-2", "headline", "body", "chat", "callout", "caption", "code", "terminal"],
      font: ["ui", "display", "mono"],
      ease: ["standard", "spring", "exit"],
    },
    classGroups: {
      elevation: ["elevation-sm", "elevation-md", "elevation-lg", "elevation-xl"],
      material: ["glass-l1", "glass-l3", "surface-l2", "modal-l4"],
    },
  },
});

// 클래스 병합 유틸
export const cn = (...inputs: ClassValue[]): string => twMerge(clsx(inputs));
```

```typescript
// 버튼 변형 (DESIGN_SYSTEM 11.1)
export const buttonVariants = cva(
  "inline-flex items-center gap-2 rounded-md font-ui text-body transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-disabled:opacity-40",
  {
    variants: {
      variant: {
        primary: "bg-accent text-on-accent hover:bg-accent-hover",
        secondary: "border border-separator-strong bg-surface-raised text-fg elevation-sm hover:bg-hover",
        plain: "text-fg hover:bg-hover active:bg-pressed",
        destructive: "bg-danger text-on-danger",
        destructivePlain: "text-danger hover:bg-danger-subtle",
      },
      size: {
        sm: "h-control-sm px-4",
        md: "h-control-md px-4",
        lg: "h-control-lg px-5",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);
```

### 8.8 린트로 강제하기

| 도구 | 규칙 | 막는 것 |
| --- | --- | --- |
| `eslint-plugin-better-tailwindcss` (`entryPoint: src/renderer/styles/theme.css`) | `no-unknown-classes` (error) | 테마에 없는 클래스 (`p-13`, `text-gray-500` 등 — 기본 테마를 지웠으므로 모두 미등록) |
| 〃 | `no-restricted-classes` (error): `\[`, `^dark:`, `^backdrop-`, `^shadow-` | 대괄호 임의 값·variant, `dark:`, 재질 직접 조합, 기본 그림자 |
| 〃 | `no-conflicting-classes`, `no-duplicate-classes` | 충돌 클래스 |
| `prettier-plugin-tailwindcss` | `tailwindStylesheet: "src/renderer/styles/theme.css"` | 클래스 순서 통일 |
| `stylelint` + `stylelint-declaration-strict-value` | `color`, `background*`, `border-color`, `box-shadow`, `border-radius`, `gap`, `padding*`, `margin*`는 `var()`만 허용 | 손으로 쓴 CSS의 hex·px (tokens.css, theme.css 제외) |

---

## 9. UI 라이브러리 설계

### 9.1 선택: Base UI + shadcn/ui 레지스트리

| 후보 | 평가 | 결과 |
| --- | --- | --- |
| **Base UI** (`@base-ui/react` 1.8) | 헤드리스. MUI가 Radix·Floating UI 제작자들과 함께 만든 라이브러리입니다. 2026-07부터 shadcn/ui의 기본값입니다. **Menu, Combobox, Autocomplete, Meter, Toast, Toolbar, Toggle Group, Number Field**를 한 패키지에서 제공하고 트리 셰이킹됩니다. `render` prop으로 조합해 `asChild`의 부작용이 없습니다. | **채택** |
| Radix UI (`radix-ui` 1.6) | 검증된 헤드리스 라이브러리이고 shadcn에서도 계속 지원합니다. 다만 Combobox·Autocomplete·Meter가 없어 별도 구현이나 추가 라이브러리가 필요합니다. | 대안 |
| React Aria Components (1.21) | 접근성과 키보드 동작이 가장 정교합니다. 다만 API 표면이 크고 render-props className 방식이라 Tailwind 레지스트리 생태계가 상대적으로 작습니다. | 대안 |
| shadcn/ui | 라이브러리가 아니라 **복사해 오는 코드**입니다. 프리미티브 위에 Tailwind 스타일을 입힌 시작점으로 씁니다. | **시작 코드로 채택** |

> **O1 확정: Base UI** (`@base-ui/react`, 환경 구성 단계에서 설치). DESIGN_SYSTEM 15.5도 Base UI로 갱신했습니다.

### 9.2 계층 구조

```
① @base-ui/react            헤드리스: 상태·포커스·키보드·ARIA·포털·위치 계산
        │
② components/ui/*.tsx       스타일 입힌 프리미티브: shadcn 레지스트리 코드를 가져와
        │                   클래스를 전부 8장 토큰 클래스로 교체 (Button, Menu, Dialog, Sheet …)
        │
③ features/**/*.tsx         도메인 컴포넌트: 목업 data-component 이름과 1:1
                            (ApprovalCard, ToolCard, ConfigBar, CommitComposer …)
```

| 규칙 | 강도 |
| --- | --- |
| `features/`는 `@base-ui/react`를 직접 import하지 않고 `components/ui/`만 씁니다. | 반드시 |
| `components/ui/`는 도메인 타입(`ToolCall` 등)을 모릅니다. | 반드시 |
| shadcn CLI로 가져온 코드에 원본 기본 스타일(`bg-background`, `text-muted-foreground` 등)을 남기지 않습니다. 기본 테마를 지웠으므로 린트(8.8)가 잡아냅니다. | 반드시 |
| `components.json`의 style은 Base UI 계열로 설정하고, CSS 경로는 `theme.css`를 가리킵니다. | 반드시 |
| 앱 루트 컨테이너에 `isolation: isolate`를 주어, Base UI 포털 팝업이 z-index 경쟁 없이 위에 뜨게 합니다. | 반드시 |
| 모든 `ui` 컴포넌트는 11.0의 6가지 상태를 라이트·다크 두 벌로 Storybook에 등록합니다. | 반드시 |

### 9.3 프리미티브 대응표

목업(`mockups/*.html`)의 `data-component`를 기준으로, 어떤 프리미티브 위에 만드는지 정합니다.

| 목업 컴포넌트 | `components/ui` | 기반 | 비고 |
| --- | --- | --- | --- |
| Button, CommitSplitButton | `Button`, `SplitButton` | `Button` + `Menu` | 11.1 변형 |
| ConfigBar의 모델·effort·권한 모드 선택 | `PopupMenu` | `Menu` (`Menu.RadioGroup`) | 미지원 effort는 `disabled` + Tooltip (CF-02) |
| ThinkingMenu, Toggle | `Switch` | `Switch` | 끌 수 없는 모델은 잠금 상태 (CF-03) |
| Segmented, LayoutPresetPicker | `Segmented` | `ToggleGroup` | |
| Tooltip | `Tooltip` | `Tooltip` (+ `Tooltip.Provider` 지연 그룹) | 아이콘 버튼 필수 (DS 9.1) |
| Popover, UsageLimitPopover, ContextCostPopover | `Popover` | `Popover` | L3 `glass-l3` |
| ConfirmDialog, UnsavedChangesDialog | `AlertDialog` | `AlertDialog` | R3, 기본 포커스 "취소" |
| TrustSheet, RewindSheet, PullRequestSheet, SetUpstreamSheet | `Sheet` | `Dialog` | 타이틀 바 아래에서 내려오는 커스텀 전환 |
| Toast | `Toast` | `Toast` | 상태 바 위, 4초, hover 시 유지 |
| ToolCard, ThinkingBlock, TodoList, Git Staged·Changes 섹션 | `Disclosure` | `Collapsible` | DS 8.4 높이 전환 |
| BottomPanel 탭, SettingsNav | `Tabs` | `Tabs` | |
| EditorTabs | `EditorTabs` (자체) | `Tabs` + 닫기·미저장 표시 | |
| TitleBar 캡슐 그룹, DiffToolbar | `ToolbarGroup` | `Toolbar` | 방향키로 이동하는 roving focus |
| StatusBar 사용률 막대, ctx 게이지, 작업 진행 미터 | `Meter` | `Meter` | 값 없음 상태 별도 (DS 11.14) |
| CommitMessageInput, SearchField, Textarea | `Field`, `Input`, `Textarea` | `Field`, `Input` | |
| RewindOptions | `RadioGroup` | `RadioGroup` | |
| 설정: Slider, 글꼴 크기, Select | `Slider`, `NumberField`, `Select` | `Slider`, `NumberField`, `Select` | |
| QuickOpen(⌘P), 명령 팔레트(⌘K) | `CommandPalette` | `Dialog` + `Autocomplete` | cmdk 대체 |
| SkillPalette(`/`), `@` 파일 멘션 | `TriggerMenu` (자체) | — | textarea 안의 트리거 문자에 반응하는 자동완성은 기성 프리미티브와 맞지 않아 직접 구현합니다 (`aria-activedescendant` 리스트박스). 위치 계산만 공용 Popover 앵커를 씁니다. |
| ContextMenu, SessionContextMenu, TerminalTabMenu | — | **네이티브** `Menu.popup()` | 우클릭 메뉴는 macOS 네이티브 메뉴로 띄웁니다 (접근성·외관을 OS가 제공). 목업은 항목 구성의 기준으로만 씁니다 (O7). |
| 앱 메뉴 바 | — | **네이티브** `Menu.setApplicationMenu` | Menubar 프리미티브 사용 금지 |

스크롤: macOS Chromium은 시스템 오버레이 스크롤바를 따르므로 `ScrollArea`는 쓰지 않고 네이티브 스크롤을 씁니다. 스크롤바 색이 필요하면 Tailwind 4.3의 `scrollbar-thumb-*`를 씁니다.

### 9.4 전문 컴포넌트

프리미티브 라이브러리가 다루지 않는 영역입니다.

| 영역 | 라이브러리 | 설계 포인트 |
| --- | --- | --- |
| 패널 레이아웃·스플리터 (LY-01~05) | `react-resizable-panels` 4 (`Group`·`Panel`·`Separator`) | 크기는 **px 단위**로 지정해 DS 10.1의 최소·기본 크기를 그대로 씁니다. `Separator`를 6px `--pane-gap` 히트 영역으로 커스텀. `collapsible` + `collapsedThreshold`로 최소 크기의 50%에서 스냅, 더블클릭 복원, 방향키 16px·⇧ 64px 조절(Separator 키 처리). 레이아웃은 `onLayoutChanged`에서 프로젝트별 `config.json`에 저장하고 `defaultLayout`으로 복원 (LY-03) |
| 코드 편집·diff (ED-*, GT-03) | Monaco 코어 | 12.3 참고 |
| 구문 강조 | Shiki + `@shikijs/monaco` | 채팅 코드 블록과 Monaco가 **같은 하이라이터·같은 테마**(`claude-ade-light/dark`)를 씁니다. DS 3.8 "색이 다르면 버그"를 구조적으로 보장합니다. |
| 터미널 (TM-*) | xterm.js 6 | 테마는 `xterm-theme.mts`가 토큰에서 생성 (DS 15.3), 스크롤백 5,000줄 제한 (PRD R6) |
| 마크다운 | `react-markdown` + `remark-gfm` | 스트리밍 중에는 **완료된 블록은 메모이즈하고 마지막 블록만 다시 파싱** (13장) |
| 가상 스크롤 | `@tanstack/react-virtual` | 대화(가변 높이, 1,000개 이상), 파일 트리(1만 개), 대화 목록 |
| 아이콘 | `lucide-react` | 9.5 참고 |
| 모션 | CSS 전환만 | `transition-*` + 토큰. `motion` 라이브러리는 쓰는 곳이 없어 2026-10-22 의존성에서 제거 |
| 차트 (US-05, P1) | 결정 보류 | O5 |

### 9.5 아이콘 사전을 타입으로 강제

DESIGN_SYSTEM 9.1 "한 개념 = 한 아이콘"을 코드 리뷰가 아니라 **타입**으로 지킵니다. 컴포넌트는 아이콘 이름이 아니라 **개념 이름**을 받습니다.

```typescript
// 아이콘 사전 (DESIGN_SYSTEM 9.4): 개념 → Lucide 아이콘
export const ICONS = {
  explorer: FilesIcon,
  git: GitBranchIcon,
  sessions: MessagesSquareIcon,
  newChat: MessageSquarePlusIcon,
  model: CpuIcon,
  effort: SignalIcon,
  aiGenerate: SparklesIcon,
  rewind: HistoryIcon,
  discard: Undo2Icon,
  restart: RefreshCwIcon,
  warning: TriangleAlertIcon,
  blocked: OctagonAlertIcon,
  permissionMode: ShieldIcon,
  approvalNeeded: ShieldAlertIcon,
  // ...
} as const satisfies Record<string, LucideIcon>;

export type IconConcept = keyof typeof ICONS;

type IconProps = { concept: IconConcept; size?: 12 | 16 | 20; className?: string };

// 사전에 있는 개념만 렌더링하는 아이콘 컴포넌트
export const Icon: React.FC<IconProps> = ({ concept, size = 16, className }) => {
  const Glyph = ICONS[concept];
  return <Glyph size={size} strokeWidth={1.5} aria-hidden className={className} />;
};
```

- `lucide-react`를 `features/`에서 직접 import하는 것은 **금지**합니다 (`no-restricted-imports`). 새 아이콘은 사전에 먼저 추가합니다 (DS 9.1 원칙 1).
- 금지 아이콘(`square-pen`, `sparkle`, `circle-alert`, 브랜드 로고)은 사전에 들어가지 않도록 리뷰 체크리스트에 둡니다.
- 크기는 DS 9.2의 3단계(12·16·20)만 타입으로 허용합니다.

---

## 10. 상태 관리와 데이터 흐름

### 10.1 상태 소유권

| 상태 | 소유 | 도구 |
| --- | --- | --- |
| 대화 스트림(메시지·블록·도구 카드·승인 대기), 작업 목록, 입력창 초안·첨부 | Renderer | Zustand `chatStore` |
| 레이아웃(패널 크기·접힘), 열린 에디터 탭, 활성 액티비티 | Renderer (프로젝트별 저장은 Main) | Zustand `layoutStore` |
| 외관 상태(테마·대비·재질·창 포커스·강조색) | Renderer (11.2) | Zustand `appearanceStore` → `<html data-*>` |
| 파일 트리, Git 상태·diff, 대화 목록, 설정, PR 상태, 사용량 집계 | Host / Main | TanStack Query (조회) + 스트림 이벤트로 무효화 |
| 한도 사용률(`rateLimit`), TS 진단 | Host 스트림 | Zustand (마지막 수신 시각 포함, DS P5) |

### 10.2 규칙

- Zustand 스토어는 슬라이스별 파일(`stores/chat.mts` 등)로 나누고, 업데이트는 순수 함수(`(state, event) => newState`)로 작성해 단위 테스트합니다.
- 스트림 이벤트 → 스토어 반영은 `applyAgentEvent` 리듀서 하나로 모읍니다. `switch (event.type)` + `assertNever`로 새 이벤트 누락을 컴파일 단계에서 잡습니다.
- 파일 변경 이벤트(Workspace Host가 100ms 단위로 묶어 보냄)는 `queryClient.invalidateQueries({ queryKey: ["git", "status"] })`, `["fs", "tree", dir]`로 연결합니다. 폴링은 **금지**합니다.
- 컴포넌트는 스토어 전체가 아니라 선택자(`useChatStore((s) => s.turns[id])`)로 구독합니다. 스트리밍 중 다른 턴이 다시 렌더링되지 않게 하기 위해서입니다.

---

## 11. macOS 네이티브 통합

### 11.1 창

```typescript
// macOS 27 창 크롬에 맞춘 BrowserWindow (DESIGN_SYSTEM 15.4)
const createMainWindow = (): BrowserWindow =>
  new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,                        // ready-to-show에서 표시 (빈 화면 깜빡임 방지)
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 16, y: 13 },
    vibrancy: "sidebar",                // L0 Window Glass
    visualEffectState: "followWindow",
    backgroundColor: "#00000000",
    webPreferences: secureWebPreferences,
  });
```

- L0(액티비티 바·사이드 패널) 영역은 `body`와 해당 영역 배경을 투명하게 두어 vibrancy가 비치게 합니다. L2 패널은 불투명 `bg-surface`입니다.
- 타이틀 바는 `app-drag`, 그 안의 버튼·검색 필드는 `app-no-drag`입니다.
- 창 위치·크기는 `config.json`에 저장하고 복원합니다.

### 11.2 외관 상태 → HTML 속성

tokens.css는 `<html>`의 데이터 속성으로 테마를 바꿉니다. 속성 값의 출처는 다음과 같습니다.

| 속성 | 출처 | 비고 |
| --- | --- | --- |
| `data-theme` | 앱 설정(라이트/다크/시스템) → Main이 **`nativeTheme.themeSource`** 설정 → Renderer가 `matchMedia("(prefers-color-scheme: dark)")`로 반영 | `themeSource`를 쓰면 vibrancy, 신호등 버튼, 네이티브 메뉴·대화상자, 스크롤바까지 함께 바뀝니다. |
| `data-contrast="more"` | Renderer의 `matchMedia("(prefers-contrast: more)")` | 시스템 "대비 증가" |
| `data-material` | 앱 설정(Clear/Standard/Tinted). 시스템 `prefers-reduced-transparency: reduce`이면 `tinted` 강제 | Chromium 152는 두 미디어 쿼리를 모두 지원하므로 Main에서 값을 읽어 보낼 필요가 없습니다. |
| `data-window-focus` | Main의 `BrowserWindow` `focus`/`blur` 이벤트 | DOM의 blur는 DevTools·팝업 포커스에도 반응하므로 창 이벤트를 원천으로 씁니다. |
| `style="--accent: …"` | "시스템 강조 색 사용" 설정 시 Main의 `systemPreferences.getAccentColor()`. 변경은 `subscribeNotification("AppleColorPreferencesChangedNotification")`으로 감지 | DS 3.2, DS 17장 D1 |

`prefers-reduced-motion`은 CSS 미디어 쿼리만 씁니다 (a11y.css).

### 11.3 메뉴와 단축키

- DESIGN_SYSTEM 14장의 단축키는 `src/shared/shortcuts.mts` **한 곳**에서 정의합니다. 여기서 네이티브 앱 메뉴의 accelerator, ⌘K 명령 팔레트 목록, 툴팁·메뉴의 키캡 표시를 모두 생성합니다.
- 전역 단축키(`⌘N`, `⌘O`, `⌘J`, `⌘B`, `⌘,`)는 앱 메뉴 accelerator로 처리하고, Main이 `menu.command` 이벤트로 Renderer에 전달합니다.
- 맥락 단축키(`Esc`, `⇧Tab`, `⏎`, `⌘⏎`, `Esc Esc`)는 Renderer의 포커스 영역별 키 핸들러가 처리합니다.

### 11.4 알림과 Dock

- 승인 대기(PM-03) 중에 창이 비활성이면 `Notification`을 보내고 `app.dock.setBadge`로 대기 수를 표시합니다. 알림을 클릭하면 창을 활성화하고 승인 카드로 스크롤합니다.
- 한도 경고(US-02)도 같은 경로로 보냅니다.

---

## 12. 도메인별 설계

### 12.1 Claude 세션 (Agent Host)

**실행 파일**

| 우선순위 | 실행 파일 | 설정 |
| --- | --- | --- |
| 1 (기본) | 사용자가 설치한 `claude` (3.3의 PATH로 탐지, ST-01에서 수동 지정 가능) | `pathToClaudeCodeExecutable` |
| 2 (대체) | SDK가 선택적 의존성으로 포함하는 플랫폼별 네이티브 바이너리 | 기본값 |

- 사용자 설치본을 기본으로 하는 이유: 터미널의 `claude`와 **같은 바이너리**여야 로그인(키체인)·설정·플러그인이 그대로 동작하고, 다른 서명의 바이너리가 키체인 항목에 접근할 때 생길 수 있는 확인 창을 피할 수 있습니다 (O9).
- 시작할 때 CLI 버전을 읽어 SDK가 지원하는 최소 버전과 비교하고, 범위를 벗어나면 상태 바 CLI 점을 `--warning`으로 표시합니다 (PRD R3).
- SDK `env` 옵션에는 3.3의 로그인 환경에서 `ANTHROPIC_API_KEY`를 뺀 값을 넘깁니다.

**세션**

- **단일 세션**: `query()` 인스턴스는 한 번에 하나입니다. 대화를 전환하면 `interrupt()` → 종료 → 새 인스턴스 생성 순서로 처리합니다 (PRD 7.3).
- **스트리밍 입력**: `prompt`에 `AsyncIterable<SDKUserMessage>`를 넘기고, 후속 메시지는 내부 큐에 넣습니다. 턴 실행 중 입력은 Renderer에 "대기 N"으로 보여줍니다 (CH-06).
- **승인 브리지**: `canUseTool`이 호출되면 `RequestId`를 만들고 `approval.request`를 스트림으로 보낸 뒤, 같은 ID의 `approval.respond`가 올 때까지 Promise로 기다립니다. 콜백의 `AbortSignal`이 중단되면 대기 중인 승인 카드를 닫고 Renderer에 알립니다.
- **보호 브랜치(GT-14)**: 첫 Edit/Write 승인 요청 전에 Agent Host가 `git symbolic-ref --short HEAD`로 현재 브랜치를 읽고, 보호 브랜치면 `approval.request`에 `protectedBranch`를 붙입니다.
- **체크포인트·되감기(CH-13)**: SDK의 `enableFileCheckpointing`을 켜고, 사용자 메시지 ID를 체크포인트로 씁니다 (O8).
- **커밋 메시지(CM-02)**: 메인 세션과 분리된 일회성 `query()`로 실행합니다. 도구 비활성, `persistSession: false`, `outputFormat: { type: "json_schema" }`(`title`, `body`)를 씁니다. 메인 세션과 동시에 실행될 수 있습니다.
- **PR(PR-03)**: 앱은 구조화된 요청 문장을 만들어 **메인 세션의 입력 큐**에 넣습니다. 결과 URL은 `tool.result`에서 추출해 PR 카드를 갱신합니다 (PR-07).

### 12.2 파일·Git (Workspace Host)

- 파일 감시는 `@parcel/watcher`로 프로젝트 루트 하나를 구독하고, `.git` 내부(단, `HEAD`·`index`·`refs`는 Git 상태 갱신용으로 감시), `node_modules`, `.gitignore` 패턴을 제외합니다. 이벤트는 100ms 단위로 묶어 보냅니다 (FM-03 "1초 이내").
- Git은 `execFile("git", ["-c", "core.quotepath=false", "-c", "core.fsmonitor=false", ...args], { cwd, env })`로 실행하며 셸을 거치지 않습니다 (`fsmonitor=false`: 사용자 전역 설정이 켜져 있어도 저장소마다 데몬을 띄우지 않음, IMPLEMENTATION_PLAN 16.3 I8). untracked는 `--untracked-files=all`로 폴더 안 파일까지 개별 경로로 받습니다. 상태는 `git status --porcelain=v2 -z --branch`를 파싱합니다. 출력 파서는 순수 함수로 두고 단위 테스트합니다.
- 인증이 필요한 명령(push, pull)은 사용자의 credential helper·SSH agent를 그대로 쓰며, `GIT_TERMINAL_PROMPT=0`으로 설정해 입력 대기로 멈추지 않게 합니다. 인증 실패는 `IpcError`로 원인과 다음 행동을 안내합니다.
- PR 조회는 `gh pr view --json` / `tea` / Gitea MCP 탐지 결과를 **읽기 전용**으로만 사용합니다 (PRD 5.6.1 설계 결정).

### 12.3 에디터와 TypeScript 진단

**Monaco 로딩**

- `@monaco-editor/react`는 기본값이 CDN 로더입니다. **반드시** `loader.config({ monaco })`로 로컬 번들을 쓰게 합니다 (CSP 4.2).
- Monaco는 **코어 에디터 API만** 로드합니다 (`monaco-editor/esm/vs/editor/editor.api`). TypeScript·JSON·CSS 언어 워커는 포함하지 않고, diff 계산에 필요한 **에디터 워커 하나만** Vite `?worker`로 번들합니다.
  - 구문 강조: `@shikijs/monaco`로 Shiki 토크나이저를 연결합니다 (9.4).
  - 진단: 아래 DiagnosticsService가 계산한 결과를 `monaco.editor.setModelMarkers`로 넣습니다.
  - 효과: 번들 크기 감소, 채팅 코드 블록과 같은 색, 프로젝트 상태와 다른 진단을 내는 원인(내장 TS 워커)이 없어짐.
- Monaco 청크는 검토 패널을 처음 열 때 동적 import로 불러옵니다 (시작 3초 목표).
- 닫은 탭의 `ITextModel`은 즉시 `dispose()`합니다 (PRD R6).

**DiagnosticsService (TS-01~07)**

프로젝트가 쓰는 TypeScript 버전에 따라 서버 방식이 다르므로 어댑터 두 개를 둡니다.

| 프로젝트 TS 버전 | 실행 방식 | 프로토콜 |
| --- | --- | --- |
| **7.x 이상** | `<project>/node_modules/.bin/tsc --lsp --stdio` | 표준 LSP. 서버 capability에 따라 push(`publishDiagnostics`) 또는 pull(`textDocument/diagnostic`) 사용 |
| **6.x 이하** | 로그인 환경의 `node`로 `<project>/node_modules/typescript/lib/tsserver.js` 실행 | tsserver 프로토콜 (`geterr` → `semanticDiag`·`syntaxDiag`) |
| 프로젝트에 TS 없음 | 앱에 번들한 TS 7 | LSP |

```typescript
// 진단 제공자 공통 인터페이스
type DiagnosticsProvider = {
  start: (root: ProjectPath) => Promise<Result<ServerInfo, DiagError>>;
  openFile: (path: ProjectPath, text: string) => void;
  changeFile: (path: ProjectPath, text: string) => void;
  closeFile: (path: ProjectPath) => void;
  restart: () => Promise<Result<ServerInfo, DiagError>>;   // TS-04
  onDiagnostics: (listener: (batch: DiagnosticsBatch) => void) => Unsubscribe;
  dispose: () => Promise<void>;
};
```

- TS 6 이하 프로젝트에서 `node`를 찾지 못하면 문제 패널에 원인과 조치를 안내합니다 (fuse로 `RunAsNode`를 껐으므로 Electron으로 대신 실행하지 않습니다).
- 재시작(TS-04) 중에는 Renderer가 기존 마커를 흐리게 표시하고, 새 배치가 오면 교체합니다.
- 자동 재시작(TS-05)은 파일 감시 이벤트(`package.json`, lock 파일, `tsconfig*.json`, `node_modules` 변경)로 판단합니다.
- 낡은 진단 감지(TS-06)는 "마지막 파일 변경 시각"과 "마지막 진단 수신 시각"을 비교하는 순수 함수로 구현합니다.

### 12.4 터미널 (PTY Host)

- `node-pty`로 사용자 로그인 셸(`$SHELL -l`)을 프로젝트 루트에서 실행하고, 3.3의 환경을 넘깁니다.
- 출력은 PTY Host에서 16ms 단위로 묶어 보냅니다. 탭마다 포트를 따로 두지 않고, 하나의 포트에서 `terminalId`로 구분합니다.
- 백그라운드 작업(CH-14)의 출력도 PTY Host가 링 버퍼(최대 1MB)로 보관해, "출력 보기"를 누르면 이어서 보여줍니다.

### 12.5 앱 데이터

| 파일 | 스키마 | 비고 |
| --- | --- | --- |
| `config.json` | zod `AppConfigSchema` + `version` 필드 | 최근 프로젝트, 프로젝트별 설정·레이아웃, 창 상태 |
| `sessions.json` | zod `SessionMetaSchema` | 제목, 보관, 고정 (대화 원본은 JSONL 그대로) |
| `usage-cache.json` | zod | 증분 집계 오프셋 포함 |
| `uploads/<sessionId>/` | — | 첨부 원본 (UP-03) |

- `src/main/store.mts`가 JSON 파일을 직접 읽고 씁니다(`version` 필드로 스키마 이전). 읽을 때 zod 검증에 실패하면 백업 후 기본값으로 복구합니다.
- Renderer는 저장소에 직접 접근하지 않고 `settings.get` / `settings.update` Main 명령만 씁니다.

---

## 13. 성능 설계

PRD 8의 성능 요구사항을 구조로 옮긴 것입니다.

| 요구사항 | 설계 |
| --- | --- |
| 첫 화면 3초 이내 | `show: false` + `ready-to-show`. Monaco·xterm·Shiki는 지연 로드. Host는 창 표시 뒤에 생성. 웹 폰트 없음. Monaco는 코어만 로드 (12.3) |
| 첫 토큰 추가 지연 300ms 이내 | Agent Host ↔ Renderer MessagePort 직결 (Main 중계 없음). `text.delta`는 Renderer에서 `requestAnimationFrame` 단위로 모아 한 번에 반영 |
| 긴 대화 스크롤 | `@tanstack/react-virtual` 가변 높이 + 측정 캐시. 완료된 턴은 `React.memo` + 불변 참조로 다시 렌더링하지 않음 |
| 스트리밍 마크다운 | 메시지를 블록 단위로 나눠 완료 블록은 파싱 결과를 캐시하고 마지막 블록만 다시 파싱. 코드 블록 강조는 블록이 닫힌 뒤 적용 (스트리밍 중에는 일반 텍스트) |
| 1만 파일 트리 1초 이내 | 폴더를 펼칠 때만 한 단계씩 읽기(lazy). 가상 스크롤. Git 상태는 한 번의 `status` 호출 결과를 맵으로 조인 |
| 메모리 (R6) | 닫은 탭 모델 해제, xterm 스크롤백 5,000줄, 백그라운드 작업 출력 1MB 링 버퍼, 오래된 턴의 thinking 원문은 펼칠 때 로드 |

---

## 14. 품질 도구와 패키징

### 14.1 품질 도구

| 도구 | 범위 |
| --- | --- |
| `tsc` (TS 7) | 7.2의 `typecheck` 스크립트 |
| ESLint 10 + typescript-eslint (TS 6 기반) | 7.5 코딩 규칙, import 경계(`features` → `@base-ui/react`·`lucide-react`, SDK는 `hosts/agent` 밖 금지), React Hooks 규칙, Tailwind 규칙(8.8) |
| Stylelint | 손으로 쓴 CSS의 토큰 강제 |
| Vitest | 순수 함수: 스트림 리듀서, SDK 어댑터, Git 파서, 위험도 계산, 경로 가드, 낡은 진단 판정, shell-env 파서 |
| Playwright (`_electron.launch`) | 패키징 전 빌드로 실행 (4.5). 앱 실행 → 프로젝트 열기 → 레이아웃·테마 전환 등 E2E. Claude 호출은 Agent Host를 가짜 구현으로 바꿔 실행 |
| Storybook 10 | `components/ui` 전체, 라이트·다크·창 비활성·Tinted 데코레이터 (DS 16장 QA) |

### 14.2 패키징 (electron-builder)

| 항목 | 설정 |
| --- | --- |
| 대상 | macOS `dmg` + `zip`, `arm64`와 `x64` 별도 빌드 (네이티브 모듈 때문에 universal 병합보다 단순) |
| 네이티브 모듈·바이너리 | `node-pty`, `@parcel/watcher`, SDK 플랫폼 바이너리(12.1 대체 경로), 번들 TS 7: `asarUnpack` + `npmRebuild`. 모두 앱 서명 대상에 포함 |
| 서명·공증 | Developer ID, `hardenedRuntime: true`, `notarize` (notarytool). entitlements는 `com.apple.security.cs.allow-jit`만 기본 허용하고, 나머지는 필요할 때 근거와 함께 추가 |
| Fuses | 4.5 |
| 자동 업데이트 | 사용하지 않음 (개인 도구, 배포하지 않음 — PRD R1) |

---

## 15. 오픈 이슈

| # | 질문 | 제안 |
| --- | --- | --- |
| O1 | UI 프리미티브를 Base UI로 할지, DESIGN_SYSTEM 15.5에 적힌 Radix로 할지 | **확정: Base UI**. Combobox·Autocomplete·Meter·Toast를 추가 의존성 없이 쓸 수 있습니다. |
| O2 | TS 7.1(API 제공) 이후 TS 6 별칭을 언제 제거할지 | typescript-eslint가 TS 7을 공식 지원하는 버전이 나오면 제거합니다. |
| O3 | Vite 8 전환 시점 | **완료 (2026-10-22)**: electron-vite 6 + Vite 8. |
| O4 | 목업의 Lucide 0.460 아이콘 이름이 `lucide-react` 1.x에서 모두 유지되는지 | 아이콘 사전(9.5)을 작성할 때 DS 9.4의 이름을 전부 대조하고, 바뀐 이름은 DS에 반영합니다. |
| O5 | 사용량 대시보드(US-05, P1) 차트 라이브러리 | P1 착수 시 결정합니다. 토큰을 SVG에 직접 적용할 수 있는 가벼운 선택지(직접 SVG 또는 visx)를 우선 검토합니다. |
| O6 | React Compiler 도입 여부 | 스트리밍 리렌더 비용을 줄일 수 있어 **권장**합니다. `@vitejs/plugin-react` 5.2와의 설정 호환성을 확인한 뒤 결정합니다. |
| O7 | 우클릭 메뉴를 네이티브로 할지, 목업처럼 커스텀 메뉴로 할지 (9.3) | 네이티브를 제안합니다 ("웹 페이지 느낌이 나면 실패", DS 1.3). 아이콘이 꼭 필요한 메뉴만 예외로 둡니다. |
| O8 | SDK 파일 체크포인트로 되감기(CH-13)의 "코드만 / 대화만 / 둘 다"를 모두 처리할 수 있는지 | PRD M0 기술 검증 항목에 추가합니다. 부족하면 Workspace Host가 턴 시작 시 변경 대상 파일의 스냅샷을 앱 데이터 폴더에 보관합니다. |
| O9 | SDK 번들 바이너리(대체 경로)가 사용자 키체인의 Claude 로그인 정보를 확인 창 없이 읽을 수 있는지 | PRD M0에서 확인합니다. 확인 창이 뜨면 대체 경로를 없애고 사용자 설치본만 지원합니다. |
| O10 | 커밋 메시지 생성에서 PRD CM-02의 `maxTurns: 1`과 구조화 출력(`outputFormat`)이 함께 동작하는지 | PRD M0에서 확인합니다. 구조화 출력이 추가 턴을 요구하면 `maxTurns`를 그 최소값으로 올립니다. |

---

## 16. 참고 자료

- [Electron 44 릴리스 블로그](https://www.electronjs.org/blog/electron-44-0) · [v44.0.0 릴리스 노트](https://releases.electronjs.org/release/v44.0.0)
- [Electron Security Checklist](https://www.electronjs.org/docs/latest/tutorial/security) · [Process Sandboxing](https://www.electronjs.org/docs/latest/tutorial/sandbox) · [MessagePorts in Electron](https://www.electronjs.org/docs/latest/tutorial/message-ports) · [utilityProcess](https://www.electronjs.org/docs/latest/api/utility-process) · [webUtils](https://www.electronjs.org/docs/latest/api/web-utils) · [nativeTheme](https://www.electronjs.org/docs/latest/api/native-theme)
- [electron-vite Guide](https://electron-vite.org/guide/)
- [Announcing TypeScript 7.0](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/) · [TypeScript 7.0 RC (Visual Studio Magazine)](https://visualstudiomagazine.com/articles/2026/06/22/typescript-7-0-rc-moves-microsofts-go-rewrite-into-the-mainline-compiler.aspx)
- [TypeScript 7 네이티브 LSP `tsc --lsp --stdio` (opencode PR #43443)](https://github.com/anomalyco/opencode/pull/43443)
- [Tailwind CSS: Theme variables](https://tailwindcss.com/docs/theme) · [Font size (`--text-*--font-weight`)](https://tailwindcss.com/docs/font-size) · [Functions and directives](https://tailwindcss.com/docs/functions-and-directives) · [v4.3.3 릴리스](https://github.com/tailwindlabs/tailwindcss/releases/tag/v4.3.3)
- [shadcn/ui 변경 이력: July 2026 — Base UI as the Default](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default)
- [Base UI Quick start](https://base-ui.com/react/overview/quick-start)
- [How the Shadcnblocks registry decides between Radix UI, Base UI and React Aria](https://www.shadcnblocks.com/blog/how-the-registry-picks-radix-or-base-ui)
- [react-resizable-panels](https://github.com/bvaughn/react-resizable-panels)
- [Claude Agent SDK TypeScript reference](https://code.claude.com/docs/en/agent-sdk/typescript)
