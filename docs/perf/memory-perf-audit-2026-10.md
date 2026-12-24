# 메모리 누수·성능 점검 (2026-10-21)

Electron 리팩토링 점검의 후속 조사. 웹 리서치(공식 문서·이슈·패키지 소스)와 main·Host·Renderer 코드 점검을 대조했다.
`docs/plans/perf-improvement.md`, `docs/perf/*.md`에 이미 있는 항목(PF0~PF6, 긴 대화 창 200/150, PTY 흐름 제어, 탭 Monaco 모델 해제 등)은 제외했다.

- **직접 확인**: 코드를 읽거나 재현해서 확인
- **보고**: 점검 에이전트가 코드로 확인했다고 보고, 이 문서 작성 때 다시 재현하지는 않음
- **추정**: 측정이 필요함

## 이번에 적용한 것

- Electron `~44.4.4` → `~44.9.3` (같은 44 라인: 보안 백포트, utilityProcess 종료 직전 stdout·`parentPort` 메시지 유실 수정, MessagePortMain 수명 수정 포함)
- 범위 안 패치 업데이트 (`npm update`): react·react-dom 19.3.1, vite 7.3.7, vitest 5.0.5, zod 4.6.7, prettier 3.9.10, @tanstack/react-virtual 3.14.21(virtual-core 3.19.6, `elementsCache` 누수 수정 포함) 등
- npm audit 22건 → 16건 (운영 의존성 0건, 남은 것은 electron-builder 계열 빌드 도구)
- 메이저 업데이트는 보류: Electron 45(오늘 출시), electron-vite 6, vite 8, @vitejs/plugin-react 6, electron-store 12, motion 14, @types/node 26(런타임 Node 24와 맞지 않음)

## 우선순위 높음

### 1. node-pty 1.1.0 `/dev/ptmx` fd 누수 — 직접 확인(재현) · **해결 (2026-10-22)**
- 터미널을 하나 띄울 때마다 PTY master fd가 하나씩 닫히지 않는다. 20회 spawn/exit → ptmx fd 0 → 20.
- `kern.tty.ptmx_max`(기본 511)는 시스템 전체 한도라, 앱을 오래 켜 두면 macOS의 다른 터미널까지 `forkpty` 실패.
- `1.2.0-beta.15`에서는 같은 재현이 0 → 0 (격리 폴더에서 확인). npm `latest`는 아직 1.1.0.
- 조치: `node-pty@1.2.0-beta.15`로 정확히 고정. API는 호환(`resize`에 선택 인자 `pixelSize` 추가뿐).
- 회귀 테스트: `src/hosts/pty/ptmx-leak.test.mts` (20회 spawn/exit 뒤 ptmx fd 증가 0, 1.1.0에서는 20으로 실패 확인).
- 패키징: 베타가 모든 플랫폼 바이너리를 배포해(Windows conpty 약 25MB) `electron-builder.yml` `files`에서 darwin-arm64 외 제외.
- 출처: https://github.com/microsoft/node-pty/pull/882, https://github.com/microsoft/node-pty/pull/931

### 2. 작업 공간마다 Host 3개 + `claude` CLI가 계속 남음 — 보고
- 작업 공간에 한 번 들어가면 utilityProcess 3개가 보관·삭제·창 닫기 때까지 유지(`main-windows.mts` `ensureSlot`·`closeSlot`).
- 뒤로 간 작업 공간에 `visibility`는 workspace Host에만 보냄 → agent Host의 스트리밍 입력 모드 CLI(대기 중 약 250MB)는 계속 대기.
- 그리드를 한 번 열면 `App.tsx` `seenAfter`가 모든 워크트리 Workspace를 마운트 → Host 연결 요청 → 전부 기동, 그리드를 닫아도 유지.
- 조치: 뒤에 있고 응답·승인 대기가 없는 작업 공간은 N분 뒤 세션 정지(resume로 재개), pty Host 지연 생성, `seen` LRU 상한, 그리드 칸은 Main의 `agent-status` 요약으로 그림.

### 3. Agent SDK 쿼리를 `close()`하지 않음 — 직접 확인 · **해결 (2026-10-22, PID 보고는 남음)**
- `claude-service.mts`는 `queue.close()`·`interrupt()`만 부름. `stopSession` 시간 초과, `loadModels` 프로브(제한 시간 없음, 동시 호출 시 중복 프로브)에서 CLI가 남을 수 있음.
- SDK 문서: `close()`가 "terminate the underlying process".
- agent Host는 CLI PID를 Main에 보고하지 않아(`trackChild` 없음) Host가 SIGKILL·OOM으로 죽으면 CLI가 고아로 남음.
- 조치: 이전 세션 정리(`stopSession`) 끝에 항상 `close()`, 그 뒤 늦게 오는 이벤트·중단 예외는 새 대화에 내보내지 않음. `loadModels`는 진행 중 확인 쿼리를 공유하고 30초 제한 시간 뒤 `close()`. 커밋 메시지·작업 공간 이름 일회성 쿼리도 끝나면 `close()`.
- 남은 것: `spawnClaudeCodeProcess`로 CLI PID를 Main에 보고 (Host가 강제 종료될 때 고아 방지).

### 4. 숨긴 창에서 델타 묶음이 쌓이고, 블록이 번갈아 오면 O(k²) — 직접 확인 · **해결 (2026-10-22)**
- `ipc/delta-batcher.mts`는 `requestAnimationFrame`으로 flush. 창을 최소화하거나 가리면 rAF가 멈춰 delta가 쌓임.
- `merged`가 `[...acc.slice(0, -1), …]`로 매 단계 누적 배열을 복사. 비용은 조각 수 × 묶음 수라, 한 블록이 길게 이어지는 보통 스트림에서는 거의 선형이고 블록이 계속 바뀔 때만 이차(4만 조각 번갈아: 2,266ms). 처음 추정보다 영향이 작음.
- e2e는 `backgroundThrottling: false`라 perf 테스트로 보이지 않음.
- 조치: 지역 가변 누적(ADR 0002)으로 선형화(같은 입력 67ms), 다음 프레임과 100ms 타이머 중 먼저 오는 쪽에 내보냄(`createFrameScheduler`). 테스트: `delta-batcher.test.mts`.

### 5. 터미널마다 WebGL 컨텍스트, 상한 없음 — 직접 확인
- `xterm-setup.mts`가 터미널마다 `WebglAddon`. 숨긴 탭·숨긴 작업 공간의 터미널도 마운트 유지.
- Chromium은 렌더러당 활성 WebGL 16개 한도 → 넘으면 오래된 것부터 손실, `onContextLoss`에서 dispose되어 DOM 렌더러로 조용히 강등.
- 조치: 들어간 작업 공간의 활성 탭에만 WebGL, 숨기면 dispose·보이면 다시 붙임, 손실 횟수 로그.

## 우선순위 중간

### 6. 작업 공간 전환 경합으로 보이는 화면에 "뒤에 있음" 타이머가 남음 — 직접 확인
- `hosts/workspace/background.mts` `setVisible`이 직렬화되지 않음. `hide()`가 `await pauseWatcher()` 하는 사이 `setVisible(true)`가 오면, `show()` 뒤에 `hide`가 이어서 타이머를 검.
- 결과: 보이는 작업 공간에서 2분 뒤 TS 서버 종료(진단 사라짐), 30초마다 `git.changed{head:true}`.
- `startWatching`도 같은 구조라 watcher가 겹쳐 생길 수 있음(보고).
- 조치: Promise 체인으로 직렬화하고 `await` 뒤 `state.visible` 재확인.

### 7. diff 모델 URI에 작업 공간 구분 없음 + 이전 모델 미해제 — 직접 확인(URI)
- `MonacoDiffEditor.tsx:226-227` `diff-original:///${side}/${path}`.
- 두 워크트리에서 같은 경로 diff를 열면 같은 모델을 공유(내용이 섞이거나, 한쪽 닫을 때 다른 쪽 모델 dispose).
- `@monaco-editor/react` 4.7 DiffEditor는 경로가 바뀌어도 이전 모델을 dispose하지 않음(보고, 패키지 소스) → staged/unstaged 전환마다 누적.
- 조치: `@ws/<id>` 접두사, `key`로 다시 마운트하거나 이전 URI 모델 dispose, 인라인 `options`를 상수로.

### 8. 보관·삭제한 워크트리의 Monaco 모델이 남음 — 보고
- 모델 정리는 탭 닫기 때뿐. `dropScope`는 스코프 Map만 지움.
- 조치: `dropScope` 때 `file:///@ws/<id>/`로 시작하는 모델 모두 dispose.

### 9. 대화 기록 JSONL을 페이지마다 처음부터 다시 파싱 — 보고
- `sessions.replay`·`sessions.prompts`·`chat.start`가 매번 SDK `getSessionMessages`(전체 읽기·파싱). 이어가기 1회에 전체 파싱 2번, 이전 대화 더 불러오기·프롬프트 이동마다 반복(14MB 기준 회당 0.2~0.4초 agent Host 정지).
- 조치: `(sessionId, mtime, size)` 키 LRU(1~2개)에 파싱·`replaySession` 결과 보관.

### 10. 숨긴 작업 공간도 스트리밍 조각마다 채팅 전체를 다시 그림 — 보고
- ScopeFrame은 `hidden`+`inert`로 가릴 뿐 마운트 유지. 그리드에서는 `ChatCell`이 한 번 더 그림.
- 조치: React 19 `<Activity mode="hidden">`로 ChatPanel·EditorArea·GitPanel만 감쌈(Host 구독 훅과 TerminalPanel은 바깥에).

### 11. 도구 결과 이미지를 원본 base64로 보관 — 보고
- `ToolImages.tsx`가 원본 data URL로 그림. 스크린샷 많은 세션에서 JS 힙 수백 MB 가능(추정).
- 조치: 256px 축소본만 턴에 남기고 원본은 미리보기 때 다시 읽음.

### 12. 사용량 스캐너 캐시 무한 증가 + 전 파일 동시 읽기 — 직접 확인
- `usage-scan.mts` 캐시에서 지운 파일·기간 밖 항목을 빼지 않고, agent Host마다 따로 있음. 캐시에 없는 파일을 `Promise.all`로 동시에 `readFile`.
- 조치: 동시 읽기 8개 제한, 이번 목록에 없는 경로는 캐시에서 삭제, 스캔은 한 곳에서.

## 우선순위 낮음

- **재시작 타이머가 `stop()`을 무시** (직접 확인): `supervisor.mts` 크래시 후 500ms `setTimeout(spawn)`이 `flags.stopping`을 다시 보지 않음 → 그 사이 창을 닫으면 고아 Host.
- **쓰지 않는 Host 간 포트** (직접 확인): `sendPeerPorts`가 포트를 보내지만 `onPeer`를 넘기는 Host가 없음 → `linkPeers` 제거.
- **Renderer 다시 불러오기 후 터미널 셸 고아** (보고): 새 문서가 이전 `terminalId`를 모름 → 연결 0개가 일정 시간 지속되면 `killAll`, 또는 `pty.list`로 재연결.
- **응답 중 대화 목록 반복 재조회** (추정): `session-watch` 300ms 디바운스 + 모든 worktree 세션 파일 head/tail 읽기.
- **Shiki 하이라이터 2개** (보고): 채팅·Monaco가 같은 문법을 각자 컴파일, 테마 전환마다 `shikiToMonaco` 재호출.
- **코드 블록 마운트마다 전체 토큰화** (보고): `(lang, code)` LRU, 접힌 상태는 보이는 줄만.
- **`useHostClient` 재연결 겹침** (추정): 세대 번호로 낡은 연결 close.
- **`runGit` 제한 시간 없음** (보고): git이 멈추면 Git 패널 갱신이 영구 정지.
- **Main 동기 로그 쓰기** (보고): electron-log `file.sync` 기본 true + Host 출력 한 줄마다 기록.
- **preload Main 이벤트 리스너 팬아웃** (보고): 구독마다 `ipcRenderer.on` → 리스너 하나 + JS Set 분배.
- **쓰지 않는 의존성** (직접 확인): `motion`은 `src`에서 import 0건.

## 시작 성능

- `app://` 스킴에 `codeCache: true` 권한 추가 실험 (`standard: true`라 바로 적용 가능, `perf-improvement.md` 8번 "한 줄 실험").
- Electron 44 기본 포함: 메인 시작 스냅샷, sandbox 렌더러 V8 코드 캐시, preload 선적재. opt-in: `--enable-features=SpareRendererForSitePerProcess`.

## 누수 회귀 테스트 도구

- CDP `Memory.prepareForLeakDetection` → `Memory.getDOMCountersForLeakDetection`(documents·nodes·jsEventListeners)로 "작업 공간 열기/닫기·diff 전환·터미널 열기/닫기 N회" 뒤 평탄한지 단언.
- 힙 스냅샷: Playwright CDP `HeapProfiler.takeHeapSnapshot` + `addHeapSnapshotChunk` 수집 → memlab `find-leaks --baseline --target --final`.
- Host: `app.getAppMetrics()`의 `serviceName`별 `workingSetSize`(KB), macOS는 `footprint <pid>`로 보조 확인.
- 프로세스: pty Host `lsof | grep -c ptmx`, agent Host 아래 `pgrep -P <pid> claude` 개수.

## 2차 처리 결과 (2026-10-22)

| 항목 | 상태 | 내용 |
| --- | --- | --- |
| Electron 점검: 심볼릭 링크로 실행 차단 우회 | 해결 | `fs.openDefault`·`fs.openInBrowser`가 realpath 이름으로 검사. 실행 형식에 `mobileconfig`·`dmg`·`jnlp`·`afploc` 등 추가 |
| Electron 점검: IPC 발신자 검증 | 해결 | `senderFrame.origin` 비교 (실제 Electron에서 `app://bundle` 확인) |
| Electron 점검: 알림 실패 기록 | 해결 | `Notification` `failed` 리스너 → 로그 |
| Electron 점검: 프로토콜 | 해결 | 잘못된 `%`는 404, `app` 스킴 `codeCache: true` |
| 2. Host 3개 + CLI 상주 | 해결 (설계 범위 안) | 뒤 작업 공간의 유휴 CLI 10분 뒤 정지(`idle-park.mts`, `claude-service.park`), pty Host 지연 기동. 화면 언마운트는 하지 않음 (설계 v0.4 유지) |
| 3. CLI PID 보고 | 해결 | Agent Host가 5초마다 자식 목록 비교 보고 (`scanChildren`). SDK 기본 실행(stderr 수집)은 그대로 |
| 5. WebGL 상한 | 해결 | 들어간 작업 공간의 활성 탭만 WebGL (`gpu-toggle.mts`), 손실 시 다시 보일 때 다시 붙임 |
| 6. 전환 경합 | 해결 | `setVisible`·감시 시작/멈춤 직렬화 |
| 7. diff 모델 | 해결 | URI에 작업 공간 구분, 경로가 바뀌면 다시 마운트, 옵션 고정 |
| 8. 보관 작업 공간 Monaco 모델 | 해결 | `disposeWorkspaceModels` |
| 9. JSONL 다시 파싱 | 해결 | `(파일 시각:크기)` LRU 2개 + 화면 변환 캐시 |
| 10. 숨긴 작업 공간 렌더 | 부분 해결 | `ChatPanel`이 숨긴 동안 마지막 턴을 유지(조각마다 다시 그리지 않음). `<Activity>`는 편집기 다시 만들기·전환 100ms 목표 위험으로 보류 |
| 11. 도구 결과 이미지 | 보류 | 원본을 다시 읽을 곳이 없어(MCP 스크린샷 등) 축소본만 남기면 크게 보기 화질 저하. 측정 후 결정 |
| 12. 사용량 스캐너 | 해결 | 8개씩 읽기, 사라진 파일 캐시 삭제 |
| 재시작 타이머·Host 간 포트 | 해결 | stop 뒤 재시작 취소, Host 간 포트 제거 |
| 새로고침 뒤 고아 셸 | 해결 | 화면이 모두 떠난 순간의 셸을 다시 연결되면 바로, 아니면 30초 뒤 정리 (`createOrphanReaper`) |
| Shiki 2개 | 부분 해결 | `shikiToMonaco`는 한 번만 (setTheme 감싸기·토큰 제공자 누적 방지). 하이라이터 통합은 CSS 변수 테마가 Monaco에 등록될 위험으로 보류 |
| 코드 블록 토큰화 | 해결 | `(언어, 코드)` LRU 64개, 색 없는 결과는 캐시하지 않음 |
| `useHostClient` 재연결 경합 | 해결 | 시도 세대 번호 |
| `runGit` 제한 시간 | 해결 | 로컬 2분, 네트워크 10분 |
| 동기 로그 쓰기 | 보류 | 크래시 직전 로그 유실·e2e 로그 확인 불안정 위험이 이득보다 큼 |
| preload 리스너 팬아웃 | 해결 | `ipcRenderer` 리스너 하나 + Set 분배 |
| 턴별 변경 경로 | 해결 | 중복 제거·잘린 턴 정리 |
| Git 변경 목록 | 해결 (가상화 대신) | 섹션마다 500행 + "더 보기" (행 포커스 로직이 DOM 순서에 의존해 가상화는 보류) |
| 프레임 버퍼 누적 | 해결 | `createFrameReader` (8MB를 4KB 조각으로: 선형), 감시 버퍼 `push` |
| 쓰지 않는 의존성 | 해결 | `motion`·`electron-store` 제거 (앱 548MB → 510MB) |

메이저 업데이트: Electron 45.0.0, electron-vite 6.0.0, Vite 8.3.5, `@vitejs/plugin-react` 6.1.2. `@types/node`는 런타임(Node 24)에 맞춰 24 유지. `@anthropic-ai/claude-agent-sdk`(0.3.285 → 0.3.306)는 이번 범위 밖.
