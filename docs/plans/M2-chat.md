# M2 채팅 핵심 — 완료 기록

| 항목 | 내용 |
| --- | --- |
| 기간 | 2026-09-29 |
| 상태 | **완료** (이월 항목은 아래) |

## 출구 기준 결과

- **가짜 Agent Host E2E** (`e2e/chat.e2e.mts`, 6개): 메시지 → 스트리밍 응답, 긴 응답 중 Esc 중단, 도구 카드(Read 한 줄·Edit R1 diff), **키보드만으로** Edit 승인(⏎) → Bash 거부(⌘⌫ + 사유, 다음 응답에 반영) → Esc 중단, 설정 바(haiku effort 숨김·⇧Tab 순환·전체 허용 확인), 작업 목록.
- **실제 계정 수동 1회** (2026-09-29, haiku, 사용자 설정·훅 그대로): 사전 점검 통과 → 전송 → 3초 "hook 실행 중" → 34초 첫 응답 "ok" → 66초 턴 끝. 30초씩 걸린 부분은 사용자 SessionStart·Stop 훅(`sync-ccusage.sh`, M0-S1 메모)이며 화면에 진행 상태로 표시됨.

## 태스크

| 태스크 | 커밋 | 메모 |
| --- | --- | --- |
| M2-01 도메인 타입·모델 | 18f41e9 | 모델 목록은 `supportedModels()`로 동적 구성 (M0-S4) |
| M2-02 SDK 어댑터 | e63ed8c | fixture 12개 재생 스냅샷, 성공한 변경 도구만 touchedPaths |
| M2-03 위험도 | a092706, 2bfea12 | 모든 `rm`은 R3 (DS 10.4) |
| M2-04 ClaudeService | 56bd96c | 가짜 query 주입 테스트, 중단 뒤 반복자 예외 처리 |
| M2-05 승인 브리지 | 2a0a4b0 | 보호 브랜치는 Agent Host가 `git symbolic-ref`로 직접 조회 (피어 포트 미구현) |
| M2-06 가짜 Agent Host | 55e1968 | SDK query만 가짜로, 일반 빌드 미포함을 verify에서 검사 |
| M2-07 채팅 스토어 | d370c2c | 끝난 턴 참조 유지, 델타 프레임 묶음 |
| M2-08 대화 패널 | 276edc1 | 가상 스크롤, 마크다운 블록 캐시 |
| M2-09 도구 카드 | 8ba086f | 가벼운 줄 diff, 조회 3개 이상 묶음, 서브에이전트 하위 |
| M2-10 승인 카드 | 6b68570 | 승인 대기는 입력창 위 도크에 고정 (흐름 안 카드 + 스크롤 시 도킹 대신) |
| M2-11 설정 바 | 04952b3 | effort·thinking은 대화 중 바꾸면 다음 대화부터 |
| M2-12 작업 목록 | 9816e0c | |
| M2-13 사전 점검 | e60da25 | `claude auth status --json` |

## 이월

- 코드 블록 구문 강조(Shiki 공유 하이라이터), 메시지 1,000개 스크롤 성능 측정 (M5-06)
- 승인 카드 motion `layoutId` 도킹 전환 (DS 8.4) — 현재는 항상 도크
- `AskUserQuestion` 질문 카드(목업 QuestionCard), api_retry 카운트다운, 대화 목록·재개(세션 목록, M3)
- Agent ↔ Workspace 피어 포트 (보호 브랜치 조회를 Workspace로 옮길 때)
