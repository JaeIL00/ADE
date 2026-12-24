# S16 · 작업 공간 뷰 A안 스파이크

- 날짜: 2026-10-20
- 설계: `docs/design/PARALLEL-WORKTREE-UX.md` 13.1 A안 · 14장 "P1 전 스파이크"
- 측정: `e2e/perf/workspace-views.e2e.mts` (`npm run build:e2e && npx playwright test e2e/perf/workspace-views.e2e.mts --workers=1`)
- 환경: Apple Silicon, Electron 44, e2e 빌드(투명 창, 가짜 Agent Host), fixture 프로젝트 + `git worktree` 3개

## 방법

창 하나(`BrowserWindow`, 기존 창 크롬 그대로)의 문서를 메인 체크아웃으로 두고, 작업 공간마다 `WebContentsView`를 `win.contentView.addChildView`로 붙여 지금 렌더러를 `?root=<worktree>&workspace=<id>`로 띄운다. 화면마다 `createSupervisor`로 agent·workspace·pty Host 세트를 따로 띄운다(실제 구현 `src/main/main-windows.mts`). 들어가기는 대상 뷰 `setVisible(true)` → 나머지 `setVisible(false)` → `webContents.focus()`.

- 메모리: 앱 프로세스 트리 전체 RSS 합(`ps`로 Electron 메인·렌더러·GPU·utility Host와 그 자식까지).
- 전환: `hub.enter()` 호출 → 대상 화면에서 `requestAnimationFrame` 두 번이 돌 때까지. 4개를 두 바퀴(8회).

## 결과

| 항목 | 측정값 | 합격선 | 판정 |
|---|---|---|---|
| 메모리 (작업 공간 1개, 프로젝트 연 직후) | 839~858 MB | — | 기준 |
| 메모리 (작업 공간 4개, 모두 프로젝트 열림) | 1,988~1,993 MB | ≤ 2,560 MB | **합격** |
| 전환 시간 중앙값 | 13~14 ms | ≤ 100 ms | **합격** |
| 전환 시간 최악 | 13~27 ms | — | 첫 전환만 약간 느림 |
| `BrowserWindow.fromWebContents(뷰)` | 그 창을 돌려줌 | 대화상자 부모 | 통과 |
| 메뉴 명령 전달 | `send()`가 보이는 화면으로 | — | 단위 테스트(`main-windows.test.mts`)로 확인 |

작업 공간 하나당 증가분은 약 380 MB(렌더러 + Host 3개 + TS 서버).

## 한계·후속

- 가짜 Agent Host라 실제 `claude` 프로세스(대화 실행 중 200~400 MB)는 빠져 있다. 4개 모두 응답 중이면 2.8~3.5 GB까지 갈 수 있어 P3의 **휴면**(10분 미사용 렌더러 해제)·**TS 서버 백그라운드 종료**·**동시 응답 한도 4**가 필요하다는 설계 판단을 그대로 유지한다.
- 레일은 별도 오버레이 뷰가 아니라 각 화면이 Main의 같은 상태(`workspaces.changed`)로 그린다. 오버레이 뷰의 z-order·포커스·드래그 문제를 피하고, 전환 시 한 프레임에 층 2 전체가 바뀌는 약속(6.0)을 지킨다.

## 결론

A안 채택(설계 Q8). P1을 이 구조로 진행한다.
