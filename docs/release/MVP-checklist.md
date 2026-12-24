# MVP 릴리스 점검 (M5-07)

- 점검일: 2026-09-29
- 대상: `Claude ADE-0.1.0-arm64.dmg` (ad-hoc 서명, [packaging.md](packaging.md))
- ✅ 자동 확인 완료 · ☐ 사용자 수동 확인 필요 (실제 계정·실제 저장소·실제 macOS 환경)

## 1. 자동 확인

| 항목 | 결과 | 근거 |
| --- | --- | --- |
| ✅ 정적 검사·단위 테스트·빌드 | typecheck·lint·format·679개 테스트·build·가짜 코드 미포함 | `npm run verify` |
| ✅ E2E (가짜 Agent Host) | 47개 통과 | `npm run e2e` |
| ✅ 성능 목표 (PRD 8) | 첫 화면 475ms, 1만 파일 트리 330ms, 파일 변경 반영 ≤292ms, 첫 토큰 앱 지연 19ms, 메시지 1,000개 스크롤 p95 14ms | [M5-results.md](../perf/M5-results.md) |
| ✅ 앱 종료 시 고아 프로세스 0개 | Host 3개·터미널 셸·셸 안 `sleep`까지 모두 종료 | `e2e/orphans.e2e.mts`, 패키지 앱 수동 실행 후 `pgrep` 0개 |
| ✅ 패키징 | codesign(ad-hoc) 통과, fuse 설정, asar에 가짜 코드 없음 | [packaging.md](packaging.md) |
| ✅ 보안 경계 | Renderer에 Node API 없음, 커밋 생성은 도구 없는 일회성 호출, PR 요청의 CLAUDE.md 발췌에서 토큰 가림 | `e2e/smoke.e2e.mts`, `pr-request.test.mts` |

## 2. 시나리오 (PRD 4.2)

| 시나리오 | 자동 (가짜 Agent Host E2E) | 수동 (실제 계정) |
| --- | --- | --- |
| **A** 구현 → 푸시: 프로젝트 열기 · 모델/effort · 스크린샷 첨부 · 승인 카드 diff · Git diff · 커밋 메시지 생성 · 커밋·푸시 | ✅ `chat`·`attachments`·`git`·`commit-message` | ☐ 실제 이미지 첨부 → 실제 Edit 승인 → 생성 메시지로 커밋·푸시 (커밋 생성은 실제 haiku 13초 확인됨) |
| **B** 이어가기: 대화 검색 → 열기 → 기록 복원 → 이어서 요청 (같은 sessionId) | ✅ `sessions` | ☐ 실제 어제 대화를 열어 이어서 요청 (실제 JSONL 재구성은 확인됨) |
| **C** 한도 관리: 80% 경고 → 모델·effort 낮추기 | ✅ `usage`·`chat`(설정 바) | ☐ 실제 rate_limit_event 값으로 상태 바 표시 확인 |
| **D** TS 진단: 낡은 오류 → TS 서버 재시작 → 밑줄 사라짐 | ✅ `diagnostics` | ☐ 실제 프로젝트(TS 7·6)에서 재시작 |
| **E** PR 만들기·고치기 | ✅ `pr` (가짜 `gh`를 e2e 빌드 전용 `ADE_E2E_BIN_DIR`로 Host PATH 맨 앞에 둠: PR 없음 → 만들기 요청, PR 카드, 로그인 안내) | ☐ 실제 GitHub 저장소에서 PR 만들기 → PR 카드 → 커밋 추가 후 PR 수정 |

## 3. 디자인 QA (DS 16장)

캡처: `npx playwright test e2e/qa-screens.e2e.mts` → `test-results/qa/{1024,1440}-{light,dark,contrast,tinted-dark,blur}.png`

| 항목 | 결과 |
| --- | --- |
| ✅ 라이트·다크·고대비·투명도 줄이기(tinted) 4가지 환경 | 캡처로 확인. 다크 캡처의 창 바깥 흰 영역은 네이티브 vibrancy가 페이지 캡처에 안 잡히는 것 (실제 창은 ☐ 눈으로 확인) |
| ✅ 하드코딩된 색·간격 없음 | lint(`better-tailwindcss/no-unknown-classes`)·stylelint가 토큰 외 값 차단 |
| ✅ 키보드만으로 동작·포커스 링 | 승인(⏎·⌘⏎·⌘⌫)·중단(Esc)·스킬 팔레트(↑↓⏎)·되감기(Esc Esc)·트리 E2E |
| ✅ 색 외 수단으로 상태 구분 | 위험도 R0~R3 아이콘·문구, 사용량 %·아이콘, 상태 점에 글자·숨김 텍스트 |
| ✅ 위험 동작이 10.4 위험도 체계 | discard·턴 되돌리기·되감기 R3 확인, 모든 `rm` R3 |
| ✅ 로딩·빈·오류·값 없음 상태 | 대화 목록·작업 탭·사용량("여유 있음")·PR 영역·첨부 거부 칩 |
| ✅ 버튼 동사·오류 문구에 다음 행동 | 오류는 "원인 + 다음 행동" 형식 (예: 커밋 메시지 생성 실패 → "직접 입력하거나 다시 시도하세요") |
| ✅ 창 비활성 시 액센트 무채색 | `1024-blur.png` (Primary 버튼 회색) |
| ✅ 1024px에서 레이아웃 유지 | **이번 점검에서 수정**: 상태 바의 디버그 항목(Host pid)·전체 경로 때문에 페이지가 가로로 넘치던 문제 → 끊긴 Host만 경고, CLI 상태 점(DS 11.14), 넘치면 잘라냄 |

## 4. 사용자 수동 점검 목록

- ☐ `.dmg`를 설치하고 우클릭 → 열기 (Gatekeeper 경고 한 번)
- ☐ 프로젝트 열기 → 터미널(node-pty)·파일 감시(@parcel/watcher)가 패키지 앱에서 동작
- ☐ 시나리오 A·B·C·D·E를 실제 계정으로 한 번씩
- ☐ 창을 가린 상태에서 승인 대기 → macOS 알림·Dock 배지 (처음에는 알림 허용 요청이 뜰 수 있음)
- ☐ 다크 모드·투명도 줄이기·대비 증가를 시스템 설정에서 켜고 실제 창 재질 확인

## 5. 이월 (MVP 이후)

- 코드 블록 구문 강조, 승인 카드 motion 도킹, `AskUserQuestion` 질문 카드, api_retry 카운트다운
- ⌘K 명령 팔레트, `@` 파일 멘션, 대화 복제(SS-06), 사용량 대시보드(US-05)
- 설정 창 모델 선택지를 `supportedModels()` 결과로, 되감은 메시지를 입력창에 되돌리기
- 대화별 `uploads/<sessionId>/`, 백그라운드 작업 다시 시작·실행 중 출력
- ~~git E2E(G2)·1만 파일 트리 1초 측정의 부하 시 간헐 실패~~ → 2026-09-30 해결, 아래 6장

## 6. 자동 검증 보강 (2026-09-30)

- **단위 테스트 추가**: `supervisor`(크래시 재시작·폭주 중단·포트 중개·자식 PID 정리), `ipc`(발신자·입력 검증, `fs.trash`·`cli.*`·`models.report`), `main-windows`(창별 Host 생성·정리), `native-state`, `stores/explorer`, `ipc/host-client`. `?modulePath` import는 `vitest.config.mts`의 대체 플러그인으로 테스트
- **커버리지**: `npm run test:coverage` (verify에는 넣지 않음). 측정값 구문 50.2 · 분기 47.0 · 함수 45.5 · 줄 50.5%, 하한선 48 · 45 · 43 · 48
- **간헐 실패 원인과 수정** (CPU 부하 8개 + workers 2로 재현)
  - G2: 앱이 백그라운드로 돌리는 `git status`가 `index.lock`을 선택적으로 잡아 동시에 실행한 커밋이 "다른 git 작업이 진행 중"으로 실패 → 모든 앱 git 호출에 `GIT_OPTIONAL_LOCKS=0` (실제 사용자에게도 생길 수 있던 버그)
  - `git check-ignore`만 `core.fsmonitor=false`가 빠져 전역 `core.fsmonitor=true` 환경에서 저장소마다 데몬이 남음. 단위 테스트의 임시 저장소도 같은 이유로 데몬 207개가 쌓여 있었음 → 앱 호출에 추가, vitest는 `GIT_CONFIG_*` 환경 변수로 전체 적용
  - 두 테스트 모두 본문은 통과하고 앱 종료만 30초를 넘기는 경우(부하 평균 60~80): E2E 하네스 `closeApp`이 10초 뒤 강제 종료하고 `[slow-quit]` 경고·주석을 남김. 부하가 없으면 종료 포함 약 2.3초
  - 결과: 수정 뒤 부하 상태 50회 실행 실패 0
- **Claude Code 업데이트 (앱 안)**: 설정 > Claude Code > 버전 > "업데이트" (`claude update`) → Agent Host가 CLI 경로를 다시 찾고 모델 목록을 새로 받음. 설정 창의 모델 선택지도 SDK 목록(`knownModels`)으로. 설정에서 직접 지정한 CLI 경로를 Agent Host가 무시하던 버그도 수정
- 번들 Agent SDK 0.3.280 → 0.3.285 (녹화 스냅샷 변화 없음)
- ☐ 사용자 확인: 실제 계정으로 SDK 0.3.285 대화 1회, 업데이트 버튼 실행 후 새 모델 표시

## 7. 장애 대비·관찰성·작은 개선 (2026-09-30)

- **앱 로그**: `<앱 데이터 폴더>/logs/main.log` (5MB 넘으면 `main.old.log`로 넘김), 도움말 > 로그 폴더 열기. Host 표준 출력·오류(`stdio: "pipe"`), Renderer 오류(Error Boundary·전역 `error`·`unhandledrejection` → `log.renderer`), IPC 핸들러 예외까지 한곳에
- **Main 전역 오류**: `uncaughtException`은 기록 + 1분에 한 번 대화상자(로그 폴더 열기), `unhandledRejection`은 기록, 보조 프로세스 비정상 종료 기록
- **IPC**: 핸들러가 던져도 `HANDLER_FAILED` 결과로 돌려줌, preload 전송 실패도 결과로 → Renderer의 `invoke`는 거부되지 않음
- **Renderer 크래시**: `render-process-gone`이면 창을 다시 불러옴(Host 유지). 1분 안에 4번째면 멈추고 대화상자(다시 불러오기·로그·창 닫기)
- **영역 오류 경계**: 사이드·대화·검토·하단 패널마다 `PanelBoundary` (오류 문구 + 다시 시도). React 오류 경계는 클래스로만 가능해 화살표 함수 규칙의 예외
- **Host 재시작 포기**: `host.crashed`에 `restarting` 추가. 멈추면 토스트 + 상태 바 "… 멈춤 · 다시 시작"(`host.restart`). Workspace Host가 멈추면 빈 창 대신 안내 화면
- **Workspace Host 재시작 뒤 재동기화 (버그 수정)**: 새 프로세스가 열린 프로젝트를 몰라 파일 트리·Git이 멈추던 문제 → 재연결되면 `workspace.open`을 다시 보내고 작업 화면을 새 캐시로
- **Host 종료 정리**: Host가 SIGTERM을 받으면 `exit` 리스너가 돌도록 정상 종료, TS 서버(tsserver·tsgo LSP) PID를 Main에 보고해 Host가 죽어도 supervisor가 정리. Agent Host의 claude CLI는 SDK가 띄우며 stdin이 닫히면 끝남(보고 안 함)
- **4순위**: CSP `form-action 'none'`, Host 미준비 시 MessagePort를 만들지 않음, 설정·대화 메타 파일 마이그레이션 체인(`migrateVersioned`, 단계가 없으면 백업 후 기본값), 스트리밍 조각은 마지막 턴부터 찾음(`Array.prototype.with`), 대화 목록 가상 스크롤, Git 변경 행 `content-visibility`, `App.tsx` 558줄 → 127줄(`app/Workspace.tsx`·`workspace-hooks.mts`·`project-window.mts`·`HostRecovery.tsx`)
- **E2E**: `recovery.e2e.mts` 6개(로그 파일·오류 경계·Renderer 크래시·Workspace 재동기화·재시작 포기 2종). e2e 전용 코드(`__adeHostPid`·`ade:crash`)는 `check:no-fake`가 일반 빌드에서 검사. 기존 간헐 실패 `layout` 스크롤 테스트(턴 시작 전 "보내기"를 보고 통과하던 경쟁 조건)도 수정
- 결과: 단위 테스트 898개, E2E 74개 통과
