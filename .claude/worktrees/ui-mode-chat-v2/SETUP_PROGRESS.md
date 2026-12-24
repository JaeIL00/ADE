# 환경 구성 진행 상황

기준: [ELECTRON_ARCHITECTURE.md](ELECTRON_ARCHITECTURE.md) v0.2. 루프 실행마다 첫 번째 미완료 단계를 수행하고 체크합니다.

- [x] 1. `package.json` 생성 + 핵심 의존성 설치 (electron 44, electron-vite 5, vite 7, react 19, TS 7/6 별칭) — 2.1, 7.2
- [x] 2. tsconfig 4종 (`base`/`node`/`web`/루트 references) — 7.3, 7.4
- [x] 3. `electron.vite.config.mts` (main/preload CJS/renderer, React·Tailwind 플러그인) — 4.1, 6
- [x] 4. 최소 소스 골격: `src/shared`(result, brand), `src/main/index.mts`(보안 BrowserWindow), `src/preload/index.mts`, `src/renderer`(index.html, main.tsx, env.d.mts) — 4, 6, 11.1
- [x] 5. Tailwind 토큰 파이프라인: `tokens.css` 이식, `theme.css`, `a11y.css`, `lib/cn.mts` — 8장
- [x] 6. UI·상태 의존성 설치 (base-ui, cva/clsx/tailwind-merge, lucide, zustand, tanstack query, zod …) — 2.1
- [x] 7. `npm run typecheck` + `electron-vite build` 통과 확인
- [x] 8. ESLint 10 + typescript-eslint + better-tailwindcss, Prettier, Stylelint 설정 — 7.5, 8.8
- [x] 9. Vitest 설정 + 샘플 순수 함수 테스트 — 14.1
- [x] 10. Host 의존성 설치(@anthropic-ai/claude-agent-sdk 0.3.x 정확 고정, electron-store, electron-log, node-pty, @parcel/watcher + 네이티브 재빌드) + Host 골격: `hosts/supervisor.mts`, `shell-env.mts`, IPC 계약(`shared/ipc/rpc.mts`) — 3, 5
- [x] 11. `.claude/launch.json` 개발 서버 등록 + `npm run dev` 실행 확인
- [x] 12. electron-builder.yml, fuses, entitlements (패키징 설정만, 서명 제외) — 4.5, 14.2

## 로그

- **1단계 완료**: electron 44.4.4, electron-vite 5.0.0, vite 7.3.6, react 19.3, `tsc` = TS 7.0.2, `tsc6` = TS 6.0.3, `.gitignore` 추가.
  - ⚠️ **문서 불일치**: `@vitejs/plugin-react` 6.1.x는 peer로 `vite ^8`을 요구해 Vite 7(A1)과 충돌합니다. `~5.2.0`(Vite 4~8 지원)으로 설치했습니다. ELECTRON_ARCHITECTURE 2.1 표 갱신이 필요합니다.
- **2단계 완료**: `tsconfig.base/node/web.json` + 루트 references 작성. `src/shared/result.mts`(Result·ok·err·assertNever) 추가. `npm run typecheck`(TS 7)와 `tsc6`(TS 6) 모두 통과.
  - `composite: true`와 함께 쓰려고 `tsBuildInfoFile`을 `node_modules/.cache/`로 지정했습니다 (에디터 references 인식용).
- **3단계 완료**: `electron.vite.config.mts` 작성. tailwindcss / @tailwindcss/vite 4.3.3 설치 (Vite 7 지원 확인). `typecheck:node` 통과.
  - electron-vite 기본 진입점 탐색은 `.mts`를 찾지 않으므로(`js/ts/mjs/cjs`만) main·preload·renderer 진입점을 `rollupOptions.input`으로 명시했습니다.
  - preload: `format: "cjs"`, `entryFileNames: "[name].cjs"`, `externalizeDeps: false`, `inlineDynamicImports`로 단일 CJS 파일 출력.
  - `#shared` 별칭을 Vite `resolve.alias`에도 등록 (package.json `imports`와 동일). 실제 빌드 검증은 4단계 소스 작성 후 진행.
- **4단계 완료**: 소스 골격 작성, `npm run typecheck` 및 `electron-vite build` 통과, 빌드 앱 6초 실행 시 CSP·스크립트 오류 없음.
  - `shared/domain/brand.mts`: 브랜드 ID 타입 (7.5)
  - `main/`: `index.mts`(단일 인스턴스·부트스트랩), `window.mts`(보안 webPreferences·hiddenInset·vibrancy), `security.mts`(권한 거부·새 창 차단·외부 탐색 차단), `protocol.mts`(`app://bundle` 스킴 + 경로 가드 + CSP 헤더), `csp.mts`(4.2 CSP 생성 순수 함수)
  - `preload/index.mts`: `window.ade` = `{ platform, getPathForFile }` → `out/preload/index.cjs` (단일 CJS 확인)
  - `renderer/`: `index.html`, `main.tsx`, `App.tsx`(루트 `isolation: isolate`), `env.d.mts`(`Window.ade` 타입)
  - 개발 모드 CSP는 React Refresh 프리앰블 때문에 `script-src 'unsafe-inline'`과 `connect-src ws://localhost:*`를 추가합니다 (4.2는 ws만 언급). 프로덕션은 문서 그대로.
  - 참고: electron-vite는 기본적으로 renderer를 minify하지 않아 번들이 641KB입니다. 7단계에서 `build.minify` 적용 여부를 결정합니다.
- **5단계 완료**: 토큰 파이프라인 구성, typecheck·build 통과.
  - `styles/tokens.css`: 목업 이식. `--radius-*`·`--font-ui/display/mono`·`--ease-*` 삭제, `--on-danger` 추가 (변수 diff로 확인).
  - `styles/theme.css`: 문서 8.3 골격 + 8.4 variant + 8.5 유틸리티를 그대로 옮기고, base 레이어(`html, body` 투명 배경·기본 글자색, 11.1) 추가.
  - `styles/a11y.css`: 투명도 줄이기·Tinted 블러 제거·동작 줄이기. DS 12.1의 `prefers-contrast` 미디어 쿼리는 넣지 않았습니다 (11.2에 따라 Renderer가 `data-contrast`로 반영하고, DS 원문은 라이트 값만 있어 다크에서 틀림).
  - `lib/cn.mts`: `extendTailwindMerge` 확장. `clsx` 2.1 / `tailwind-merge` 3.7 설치. 병합 케이스 6개 수동 확인 (`text-body`+`text-fg` 공존, 의미 간격·elevation·material·radius 병합).
  - 빌드 CSS 확인: 토큰 클래스가 `var(--inset-content)`처럼 원본 변수를 직접 참조(`inline`), 기본 팔레트 클래스 0개.
- **6단계 완료**: Renderer 라이브러리 설치. 20개 패키지 import를 TS 7로 타입 검사해 통과 확인 (임시 파일은 삭제).
  - @base-ui/react 1.8.0, class-variance-authority 0.7.1, lucide-react 1.47.0, zustand 5.0.15, @tanstack/react-query 5.103, zod 4.6.5, react-resizable-panels 4.13, @tanstack/react-virtual 3.14, motion 13.4, monaco-editor 0.56.0, @monaco-editor/react 4.7.0, shiki·@shikijs/monaco 4.4.3, react-markdown 10.1, remark-gfm 4.0, @xterm/xterm 6.0.0 + fit·search·web-links·webgl 애드온.
  - ⚠️ **보안**: monaco-editor 0.56.0이 `dompurify@3.4.8`(XSS 권고 4건)을 정확히 고정합니다. `audit fix --force`는 Monaco를 0.53으로 내리므로 쓰지 않고, `overrides.dompurify = ~3.4.15`로 패치 버전을 강제했습니다 → `0 vulnerabilities`.
  - Main·Host 의존성(Agent SDK, electron-store, electron-log, node-pty, @parcel/watcher)은 네이티브 재빌드가 필요해 10단계로 이동했습니다.
- **7단계 완료**: `npm run typecheck`(TS 7) exit 0, `tsc6` 통과, `npm run build` exit 0.
  - Renderer에 `build.minify: true` 적용 → 번들 746KB → 252KB. main·preload는 스택 추적 가독성을 위해 압축하지 않음.
  - 빌드 앱 실행 검증 (CDP, `--remote-debugging-port`):
    - `app://bundle/index.html` 로드, `<h1>` 렌더링, `window.ade.platform = "darwin"`
    - sandbox: `require`·`process` 모두 `undefined`
    - 토큰: `--accent #c6613f`, `--radius-pane 12px`(@theme static 출력), `p-inset-content` → 16px
    - CSP: 응답 헤더에 4.2 정책 포함, 인라인 `<script>` 주입 시 `script-src-elem` 위반으로 차단 (CDP `Runtime.evaluate`의 eval은 DevTools 예외라 검증 수단이 아님)
- **8단계 완료**: `lint`·`lint:css`·`format`·`format:check` 스크립트 추가. ESLint·Stylelint·Prettier·typecheck·build 모두 통과.
  - 설치: eslint 10.11, @eslint/js 10.0, typescript-eslint 8.70 (TS 6 별칭 사용 확인), eslint-plugin-better-tailwindcss 4.7, eslint-plugin-react-hooks 7.1, globals, jiti(`.mts` 설정 로딩), prettier 3.9 + prettier-plugin-tailwindcss 0.8.1, stylelint 17.15 + config-standard 40 + declaration-strict-value 1.12.
  - `eslint.config.mts`: 화살표 함수만·for/while/enum 금지(7.5), `consistent-type-definitions: type`(env.d.mts만 예외), SDK는 `hosts/agent`만(7.6), Renderer의 `node:*`·`electron` 금지, `features`의 `@base-ui/react`·`lucide-react` 금지(9.2, 9.5), React Hooks, Tailwind 규칙(8.8).
  - 위반 샘플 파일로 21건 전부 검출 확인 후 삭제 (import 경계 3, enum, function 2, for, 미등록 클래스 5, 대괄호·dark:·backdrop-·shadow-, 중복, 충돌). Stylelint도 hex·px 검출 확인.
  - ⚠️ **문서 불일치**: better-tailwindcss 4.x에서 `no-unregistered-classes` → **`no-unknown-classes`**로 이름이 바뀌었습니다. 8.8 표 갱신 필요.
  - `no-restricted-classes` 패턴은 variant가 붙은 경우(`hover:shadow-lg`)도 잡도록 `(^|:)shadow-`처럼 확장했습니다.
  - 팀 규칙(if 대신 삼항·단축 평가)과 맞추려 `no-unused-expressions`에 `allowShortCircuit`·`allowTernary`를 켰습니다.
  - Prettier `printWidth: 120`. `tokens.css`·`theme.css`는 문서·목업과 형태를 맞추려 포맷 대상에서 제외, `.omc/`·`.claude/`도 제외.
- **9단계 완료**: vitest 5.0.1 설치 (peer vite ^6.4‖^7‖^8 확인), `vitest.config.mts`(node 환경, `#shared` 별칭, `src/**/*.test.{mts,tsx}`), `test`·`test:watch` 스크립트 추가. `vitest.config.mts`를 `tsconfig.node.json` include에 추가.
  - 샘플 테스트 3파일 13건 통과: `shared/result.test.mts`, `main/csp.test.mts`(프로덕션·개발 CSP, wasm-unsafe-eval 없음), `renderer/lib/cn.test.mts`(커스텀 테마 병합 6건 + 조건부).
  - 기대값을 일부러 틀리게 바꿔 실패가 검출되는 것 확인 후 원복. typecheck·ESLint·Prettier 통과.
- **10단계 완료**: Host 의존성 + Host 골격. typecheck(TS 7·6)·ESLint·테스트 5파일 24건·build 통과. 빌드 앱 스모크 테스트 통과.
  - 설치: `@anthropic-ai/claude-agent-sdk` **0.3.280 정확 고정** (peer `@anthropic-ai/sdk` 0.128, `@modelcontextprotocol/sdk` 1.30 자동 설치, zod 4.6.5 하나로 dedupe), electron-store 11.0.2, electron-log 5.4.4, node-pty 1.1.0, @parcel/watcher 2.6.0.
  - 네이티브 모듈은 둘 다 N-API 기반 사전 빌드라 **Electron 재빌드 불필요**. Electron Node(24.21, ABI 149)에서 `node-pty` spawn과 `@parcel/watcher` 로드 확인.
  - ⚠️ node-pty 1.1.0 사전 빌드의 `spawn-helper`에 실행 권한이 없어 `posix_spawnp failed`가 납니다. `postinstall`에서 `chmod +x`로 해결.
  - `shared/ipc/`: `rpc.mts`(HostName, IpcError·IpcResult, CommandMap, RPC 메시지, Main↔Host 제어 메시지), `host.contract.mts`(공통 `host.ping`), `agent/workspace/pty.contract.mts`, `main.contract.mts`(`streams.connect`, `host.crashed` 이벤트).
  - `main/shell-env.mts`(3.3): `$SHELL -ilc` + 표식 사이 `env -0` 파싱, 3초 제한, 실패 시 기본 PATH, `ANTHROPIC_API_KEY` 제거. 테스트 5건.
  - `main/hosts/supervisor.mts`: `?modulePath`로 Host 3개 fork, 창 `ready-to-show` 후 시작(13장), 자식 PID 보고·종료 시 정리, 비정상 종료 시 재시작(10초 안에 3회 넘으면 중단) + `host.crashed` 전송, Agent↔Workspace 포트 연결, Renderer 포트 중개, `will-quit`에서 정지.
  - `main/ipc.mts`: 발신 프레임 origin 검사 + zod 검증, 감독자 준비 전 요청은 대기.
  - `main/origin.mts`: ⚠️ Node `URL`은 `app:`을 특수 스킴으로 보지 않아 `.origin`이 `"null"`입니다. 이 때문에 정상 요청이 `FORBIDDEN_SENDER`로 거부되고, `will-navigate` 검사도 같은 버그가 있었습니다. `protocol//host`로 계산하는 `originOf`로 교체. 테스트 6건.
  - `hosts/rpc/`: `server.mts`(계약 기반 디스패치, zod 검증, 예외 → `HANDLER_FAILED`), `host.mts`(parentPort 포트 수신, 자식 PID 보고). `hosts/{agent,workspace,pty}/index.mts`: `host.ping`만 구현.
  - preload: `invoke`(Main 계약 타입), `onMainEvent`, Host 포트를 `window.postMessage(msg, origin, ports)`로 전달. tsconfig.node에 DOM이 없어 `window`의 필요한 멤버만 로컬 선언했습니다 (`lib: dom`을 넣으면 shared 순수성 검사가 깨짐).
  - renderer: `ipc/host-client.mts`(포트 수신 대기, requestId RPC), `useHostPing.mts` + App에 Host 상태 표시.
  - 스모크 테스트: 세 Host ping 응답(pid 표시), workspace Host `kill -9` 후 새 pid로 재시작, agent Host 환경의 PATH가 로그인 셸 값(nvm·homebrew 포함).
  - 알려진 한계: `streams.connect` 실패 시 `waitForPort`의 message 리스너가 남습니다. 실제 채팅 기능을 붙일 때 타임아웃·재연결(`host.crashed` 수신 시)과 함께 처리합니다.
- **11단계 완료**: `.claude/launch.json`에 `app-dev` 등록(`npm run dev:debug`, 포트 5183). 개발 모드 Electron 창에서 Host 3개 연결·HMR·CSP 확인.
  - 포트: 5173은 다른 프로젝트(`next-x-ray-application`)의 electron-vite dev가 사용 중이라 **5183 + `strictPort`**로 고정.
  - `dev:debug` = `ADE_WATCH_POLLING=1 electron-vite dev --remoteDebuggingPort 9333` (CDP로 Electron 창 검증용). `dev`는 그대로.
  - 브라우저 미리보기 패널(preload 없음)에서도 화면이 깨지지 않도록 `lib/runtime.mts`의 `hasAdeBridge()`로 분기 → "브라우저 미리보기: Host 없음" 표시.
  - 개발 CSP 헤더 적용, 외부 스크립트 `script-src-elem` 차단 확인.
  - ⚠️ **HMR 미동작 원인**: 이 기기에서 디렉터리 감시(FSEvents)가 `EMFILE`로 비동기 실패합니다 (단일 파일 kqueue 감시는 정상). 다른 앱들이 시스템 FSEvents 스트림을 소진한 상태로 보이며, Vite(chokidar)는 오류 없이 변경을 놓칩니다. `ADE_WATCH_POLLING=1`이면 `server.watch.usePolling`(300ms)을 켜도록 설정했고, 이 상태에서 새로고침 없이 HMR 반영 확인. 기본 `npm run dev`는 네이티브 감시 유지.
  - 참고: Workspace Host가 쓸 `@parcel/watcher`(FSEvents)도 같은 기기 상태에서 영향을 받을 수 있습니다. Workspace Host 파일 감시 구현 시 EMFILE 처리·폴링 대체를 함께 설계해야 합니다.
- **12단계 완료**: electron-builder 26.15.3, @electron/fuses 2.1.3 설치. `electron-builder.yml`, `resources/entitlements.mac.plist`(allow-jit만) 작성. `pack`·`pack:local`·`dist:mac` 스크립트 추가.
  - **의존성 정리**: electron-builder는 `dependencies`를 앱에 복사하므로, Renderer 번들에 이미 포함되는 패키지 23개(react, base-ui, monaco, xterm 등)를 `devDependencies`로 이동. `dependencies`에는 Main·Host 런타임 외부 모듈만 남김 (SDK, electron-store, electron-log, node-pty, @parcel/watcher, zod). → asar 12MB.
  - fuses는 electron-builder 내장 `electronFuses`로 적용. `@electron/fuses read`로 문서 4.5의 6개 + `GrantFileProtocolExtraPrivileges` 끔(app:// 전용이라 불필요, 문서에 없는 추가) 확인. 패키징 앱에서 `ELECTRON_RUN_AS_NODE=1` 무시됨 확인.
  - `asarUnpack`: node-pty, @parcel/watcher-*, SDK 플랫폼 바이너리. `npmRebuild: false` (N-API 사전 빌드).
  - 서명·공증: `notarize: false`, Developer ID 준비 후 활성화. ⚠️ ad-hoc 서명 + `hardenedRuntime: true`는 Team ID가 없어 라이브러리 검증이 Electron Framework 로드를 거부합니다. 배포 entitlements에 `disable-library-validation`을 넣지 않고, 로컬 확인용 `pack:local`에서만 `hardenedRuntime=false`로 덮어씁니다.
  - 로컬 패키징(`pack:local`, arm64 `--dir`) 실행 확인: `app://bundle/index.html` 로드, Host 3개 ping, sandbox 유지.
  - ⚠️ **단일 인스턴스 충돌**: 개발 모드와 설치본이 같은 userData(`claude-ade`)를 써서 동시에 실행하면 나중 것이 즉시 종료됐습니다. 개발 모드는 `claude-ade-dev` 폴더를 쓰도록 분리 → 동시 실행 확인.
  - 참고 1: 앱 크기 510MB 중 **207MB가 SDK 번들 `claude` 바이너리**(12.1 대체 경로)입니다. O9 결과에 따라 대체 경로를 없애면 `asarUnpack`과 함께 제외할 수 있습니다.
  - 참고 2: x64 빌드에는 `@anthropic-ai/claude-agent-sdk-darwin-x64`, `@parcel/watcher-darwin-x64` 선택 의존성이 필요한데 arm64 기기에는 설치되지 않습니다. x64 패키징은 `npm install --cpu=x64 --os=darwin` 후 또는 x64 기기/CI에서 해야 합니다.
  - 앱 아이콘 미설정(기본 Electron 아이콘), package.json `author` 없음 경고는 남아 있습니다.

## 이후 추가 (구현 단계)

- **M1-07 (2026-09-28)**: `@playwright/test` 1.63.0, `storybook`·`@storybook/react-vite` 10.6.0 설치 (IMPLEMENTATION_PLAN 16.1 U5). 스크립트 `build:e2e`·`e2e`·`storybook`·`build-storybook`·`typecheck:e2e` 추가. Playwright는 `_electron`만 쓰므로 브라우저 다운로드 불필요. `.claude/launch.json`에 `storybook`(6006) 등록.

## 완료

12단계 모두 완료 (2026-09-23). 문서 갱신이 필요한 불일치는 로그의 ⚠️ 항목 참고.
