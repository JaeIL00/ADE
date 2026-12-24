# M5-06 성능 측정 결과

- 측정일: 2026-09-28 (대화 항목 2026-09-29)
- 환경: Apple Silicon Mac, macOS 26 (Darwin 25.4), `build:e2e` 산출물(패키징 전, DevTools 없음), Playwright 워커 2개 병렬
- 재현: `npm run build:e2e && npx playwright test e2e/perf e2e/explorer.e2e.mts` → `test-results/perf/*.json`

| 항목 | 목표 (PRD 8, 5.2) | 결과 | 판정 | 테스트 |
| --- | --- | --- | --- | --- |
| 첫 화면 | 실행 후 3초 이내 | `ready-to-show` 277ms, 시작 화면 표시 475ms | 통과 | `e2e/perf/startup.e2e.mts` |
| 1만 파일 트리 | 첫 화면 1초 이내 | 폴더 펼친 뒤 첫 행 330ms, DOM 행 47개(가상 스크롤) | 통과 | `e2e/explorer.e2e.mts` |
| 파일 변경 반영 | 1초 이내 | 3회 188·292·188ms (네이티브 감시) | 통과 | `e2e/perf/memory.e2e.mts` |
| 메모리 (탭 20개 열고 닫기) | 닫힌 탭 모델 해제 (R6) | Monaco 모델 20 → 0, Renderer 206 → 254 → 260MB (닫은 뒤 +54MB, 기준 150MB 미만) | 통과 | `e2e/perf/memory.e2e.mts` |
| 첫 토큰 추가 지연 | CLI 대비 300ms 이내 | 앱 경로(⏎ → 첫 글자 표시) 중앙값 19ms (5회: 175·19·21·10·19, 첫 회는 대화 시작 포함) | 통과 | `e2e/perf/chat.e2e.mts` |
| 메시지 1,000개 스크롤 | 스크롤 유지 | 이어가기 70ms, 맨 위까지 518프레임 p95 14ms·최대 15ms, DOM 턴 8개(가상 스크롤) | 통과 | `e2e/perf/chat.e2e.mts` |

## 메모

- 첫 토큰: 가짜 Agent Host는 즉시 스트리밍하므로 측정값은 **앱이 더하는 지연**(IPC·프레임당 델타 묶음·렌더)입니다. SDK·CLI 자체 지연은 M0-S1에서 동일(SDK 33.5초 = CLI 33.4초, 사용자 훅 30초 포함)로 확인했습니다.

- 메모리: 탭을 닫은 직후에는 GC 전이라 사용량이 바로 줄지 않습니다. 판정은 **모델 해제(0개)** 를 기준으로 하고, 메모리 증가분은 기록만 합니다 (기준 150MB는 누수 감지용 상한).
- 패키징 앱(asar, 서명)에서의 첫 화면은 M5-05 이후 `.dmg` 설치본으로 한 번 더 측정합니다.
- 16.3 I16(폴링 모드에서 1만 파일 폴더를 펼치면 2초마다 lstat) 비용은 폴링 강제(`ADE_WATCH_POLLING=1`) 측정으로 별도 확인이 필요합니다.
