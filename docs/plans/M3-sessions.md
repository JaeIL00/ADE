# M3 대화 관리·첨부·스킬·백그라운드 작업 — 완료 기록

| 항목 | 내용 |
| --- | --- |
| 기간 | 2026-09-29 |
| 상태 | **완료** (이월 항목은 아래) |

## 출구 기준 결과

- **가짜 Agent Host E2E** (4개 추가, 전체 36개): 지난 대화 목록 → 이어가기(구분선 뒤 새 턴) → 이름 변경·보관·되돌리기 → ⌘N (`e2e/sessions.e2e.mts`), 클립 버튼·붙여넣기 첨부와 5MB 초과 거부 (`e2e/attachments.e2e.mts`), `/` 스킬 팔레트 키보드 선택·인자 안내·터미널 전용 제외 (`e2e/skills.e2e.mts`), 백그라운드 작업 목록·출력 보기·중지 (`e2e/jobs.e2e.mts`).
- **실제 데이터 점검**: 이 프로젝트의 실제 JSONL 3개를 `replaySession`으로 재구성(400개 메시지 65ms), 실제 `~/.claude` 스킬 스캔 176개 25ms.
- E2E는 `CLAUDE_CONFIG_DIR`을 테스트 폴더로 바꿔 실제 `~/.claude`를 읽지 않음.

## 태스크

| 태스크 | 커밋 | 메모 |
| --- | --- | --- |
| M3-01 대화 목록 명령 | e09f6fd | SDK `listSessions`·`getSessionInfo`, 첫 프롬프트 줄바꿈은 SDK가 공백으로 바꿈 |
| M3-02 부가 정보 저장 | 05dbaf9 | `sessions.json`(제목·보관·고정), 버전 없는 형식 이전, 원본 JSONL은 쓰지 않음 |
| M3-03 목록 UI·이어가기 | 49f3405 | JSONL은 한 API 메시지를 블록마다 한 줄로 저장 → 줄 uuid로 블록 id 분리, 지난 턴 id는 `past-N` |
| M3-04 첨부 | d5c7d87 | **계획 변경**: 준비는 Main(`attachments.prepare/pick`) — 프로젝트 밖 절대 경로라 Workspace Host(D7) 대신. uploads 폴더 전체를 `additionalDirectories`로 허용 |
| M3-05 스킬 팔레트 | 4d73fd1 | 머리말 파서 직접 구현(접힘 블록), 플러그인은 `플러그인:스킬`, 입력창은 textbox 역할 유지 |
| M3-06 백그라운드 작업 | 503f449 | `perTaskStopAffordance`로 Esc는 턴만 중단, 출력은 작업 id로만 조회(파일 끝 1MB) |

## 이월

- 세션 복제(분기, SS-06 P2), 대화 목록 ⌘F 포커스·검색어 하이라이트
- 이어가기 시 지난 턴 사용량(JSONL에 result 없음 → 0 표시 안 함), 지난 대화의 작업 목록은 복원하지 않음
- 첨부: 대화별 `uploads/<sessionId>/` 분리, `@` 파일 멘션 팔레트, TS 오류 칩(TS-07)
- 백그라운드 작업 "다시 시작"·터미널 탭 연결·실행 중 출력 스트리밍
- git E2E(G2) 간헐 실패 — 별도 태스크로 분리
