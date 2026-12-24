# Claude ADE 현재 기능 목록 (작업 트리 기준, 2026-12-01)

> 조사 방식: 작업 트리(HEAD caa6f91 + 커밋 안 된 변경 포함)를 읽기 전용으로 확인. 앱·e2e는 실행하지 않음. 그래서 "구현됨"은 "코드와 호출 경로가 있음"이라는 뜻이고 "실제로 돌려 확인함"이 아님.
> 인용 표기: `파일:줄`. 앞 경로가 `renderer/`, `hosts/`, `main/`, `shared/`면 모두 `/Users/jay/Desktop/project/claude-ade/src/` 아래. `docs/`·`e2e/`·`mockups/`는 저장소 루트 아래. `memory/`는 `/Users/jay/.claude/projects/-Users-jay-Desktop-project-claude-ade/memory/`.
> "없음"의 검색: `src`의 `.mts·.tsx·.ts`(테스트·`fake/`·`vendor/` 제외)를 정규식으로 검색. `검색 /정규식/ → n` 형식으로 적음.
> 문서와 코드가 어긋나는 곳이 많음. 특히 **11-12 v2(작업 틀·`TaskFrame`)는 11-27 v3(작업 계획표)로 대체되어 코드에서 삭제됨**. `memory/`와 `ade-task-process.md` §8~10의 "구현됨"을 그대로 믿으면 안 됨. 아래 "문서와 코드가 어긋나는 것" 표 참고.

## 1. 영역별로 실제 제공하는 것은 무엇인가

### Takeaway
단일 대화 앱이 아니라 **작업 공간(worktree) 여러 개 × 대화 탭 여러 개**를 동시에 돌리고, 그 위에 계획표(목표·단계·검증·리뷰·병합)와 병합 원장을 얹은 앱이다. 편집기·Git·PR·사용량·권한은 폭넓게 구현돼 있고, 확장 관리(MCP·훅·에이전트·플러그인)와 자동화(예약·CI 고치기·이슈 입력), 앱 미리보기 쪽은 비어 있다.

### Cited Findings

**대화 (renderer/features/chat, hosts/agent)**
- 스트리밍 응답, 도구 카드(위험도 R0~R3), diff, thinking 블록, Todo/Task 목록 고정, API 재시도 안내, 압축 구분선, 턴 메타(시간·토큰), 응답 복사, ⌘F 대화 안 찾기, 긴 대화 숨김(창)·프롬프트 목록·고정 프롬프트 머리 — [이벤트 목록 shared/domain/agent.mts:79-254], [찾기 renderer/features/chat/ChatFind.tsx:21], [e2e/chat-history-window.e2e.mts:50-113], [e2e/chat-sticky-prompt.e2e.mts:30]
- 승인 카드: 이번만 / 이 대화에서 항상 / 거부+사유, R3는 "항상" 없음(Host에서도 suggestions 제거), 보호 브랜치 첫 편집 경고, 덮어쓰기 안내 — [hosts/agent/approval-bridge.mts:86-111], [renderer/features/chat/ApprovalCard.tsx:200-247]
- 질문 카드(AskUserQuestion): 단계별 답·직접 입력·메모(annotations)·건너뛰기 — [hosts/agent/approval-bridge.mts:113-165], [shared/ipc/agent.contract.mts:82-94]
- 되감기: **화면에서는 대화만** 되감음(파일 유지). Host는 code/conversation/both와 dryRun 미리보기를 지원하지만 화면에서 부르는 곳은 `mode:"conversation"` 하나 — [renderer/features/chat/use-chat-controller.mts:366-375], [renderer/features/chat/RewindSheet.tsx:11], [hosts/agent/claude-service.mts:474-534]
- 보낸 메시지 수정 후 다시 보내기(이미지 첨부는 빠짐) — [renderer/features/chat/use-chat-controller.mts:378-398]
- 턴 변경 요약 카드: 파일별 검토, 차례 검토(n/m), 모두 stage, 이 턴 되돌리기, [변경 설명], [커밋…] — [renderer/features/chat/TurnChangeSummary.tsx:31-87], [renderer/features/editor/TurnReviewBar.tsx:8]
- 간결히 보기(⌘⇧.) — [shared/shortcuts.mts:163]
- 도구 결과 이미지 축소본·원본 보기 — [renderer/features/chat/ToolImages.tsx:31]
- Bash 카드 "터미널에서 다시 실행", 백그라운드로 보내기 — [renderer/features/chat/ToolCard.tsx:255], [hosts/agent/claude-service.mts:674]
- 훅 결과 줄(통과·막음·느린 훅) — [renderer/features/chat/ToolCard.tsx:150-153]
- 유휴 CLI 10분 뒤 정지 후 다음 메시지에서 이어감 — [hosts/agent/idle-park.mts:4-5], [hosts/agent/claude-service.mts:629-644]

**입력창 (composer)**
- 첨부: 이미지(base64, png·jpeg·gif·webp), 프로젝트 파일(@경로), 프로젝트 밖 파일(uploads 복사, PDF 포함), 폴더, 선택 코드, 큰 붙여넣기 텍스트, 진단, 터미널 출력, 커밋 훅 실패 출력 — [main/attachments.mts:18-50], [shared/domain/attachment.mts:20-67]
- 보고 있는 파일·선택 줄 제안 첨부, 키보드로 칩 다루기, 미리보기 — [e2e/attachments.e2e.mts:89-290]
- `/` 스킬 팔레트(맨 앞·글 중간), `@` 파일 멘션, `#` 메모리 모드. `/permissions` `/clear` `/resume`은 앱 화면으로 — [shared/domain/skill.mts:52-62], [renderer/features/composer/Composer.tsx:132]
- 설정 바: 모델·effort·thinking·권한 모드·ponytail 레벨 — [renderer/features/composer/ConfigBar.tsx:270-367]
- 대기 메시지 표시(최대 3줄) — [renderer/features/composer/queued-lines.mts:5-29]

**대화 탭 (chat-tabs)**: 탭마다 Agent Host와 CLI 프로세스, 끌어서 순서, 닫으면 Host 정리 — [e2e/chat-tabs.e2e.mts:46], [shared/ipc/main.contract.mts:419-424]

**대화 목록 (sessions)**: 날짜 묶음, 제목·첫 프롬프트 검색, 이름 변경·고정·보관, 분기(fork), JSONL Finder 보기, ID 복사, 바깥(터미널) 변경 감지 — [renderer/features/sessions/session-list-model.mts:26-34], [hosts/agent/sessions.mts:61-80], [hosts/agent/index.mts:58-70]

**작업 공간 (workspaces, main/workspaces.mts·workspace-hub.mts)**
- 만들기 시트(설명 → Haiku가 영어 slug, 브랜치·기준 fetch·복사 파일·설정 스크립트), 보관/삭제/복원, 메모, 이름, 기준 반영(merge/rebase), 기준에 병합(no-ff/squash), 새 창으로 떼어내기, 외부 worktree 인식 — [shared/ipc/main.contract.mts:336-471], [main/workspaces.mts:38-110]
- 레일·⌃Tab 전환기·⌃1~9·다음 주의 이동, 실시간 대화 그리드(칸에서 승인·질문) — [shared/shortcuts.mts:31-45], [renderer/features/workspaces/ChatCell.tsx:74-77]
- 동시 응답 한도 1~8(기본 4)과 차례 대기, 같은 파일 겹침 표시, 포트 겹침 표시, 병렬 사용량 경고 — [shared/domain/config.mts:92-97], [renderer/features/workspaces/OverlapMark.tsx:13], [renderer/features/workspaces/WorkspaceCard.tsx:88-125], [renderer/features/workspaces/ParallelUsageWarning.tsx:10]
- 다른 작업 공간의 **커밋된 파일 위치만** ⌘P에서 알려 주고 들어가서 엶 — [shared/ipc/main.contract.mts:450-459]

**작업 계획표 (plan, v3, 미커밋)**
- 목표·단계(최대 12)·확정 사항, Haiku 초안(3~7단계), 채팅을 단계에 붙이기(맥락을 시스템 프롬프트나 다음 메시지로 전달), Claude의 `ade-step` 제안을 사람이 수락 — [shared/domain/plan.mts:70-97, 279-328], [hosts/agent/plan-draft.mts:84-98]
- 검증: Host가 검사 명령을 직접 실행(명령당 10분, 출력 끝 4,000자, 작업 트리 지문에 묶음), 실패를 Claude에게 보내기 — [hosts/workspace/checks.mts:5-86], [renderer/features/plan/PlanVerifyRow.tsx:47-109]
- 리뷰: 버튼으로 시작, 뒤에서 새 리뷰 채팅, 스킬마다 한 턴, 지적 판정(고치기/기각/나중), 고칠 것을 고른 채팅으로, 기각 사유 PR 댓글 — [renderer/features/plan/plan-review.mts:184-370]
- 모델 제안 리뷰 스킬(Haiku, 0~2개) — [hosts/agent/review-skills.mts:94-104], [renderer/app/Workspace.tsx:657-673]
- 병합 시트: 검사 없음·실패·낡음·중요 지적·미커밋이면 막고 사유로 우회, 고위험 파일은 직접 열어야 함 — [shared/domain/merge-gate.mts:30-90], [renderer/features/plan/use-merge-sheet.mts:25-104]
- 병합 원장(최대 200건), 반복 지적 2회면 규칙 PR 제안, 병합 뒤 7일 되돌림 감시, 되돌리기 요청, 사고 5건을 다음 리뷰에 전달 — [shared/domain/task-ledger.mts:8-13, 104-176], [renderer/features/plan/PlanClosedBar.tsx:36-110]
- 계획과 원장은 앱 `localStorage`에 저장(창 사이 실시간 공유 없음) — [renderer/stores/plans.mts:6-8], [renderer/stores/ledger.mts:5-7]

**Git (git)**: stage/unstage/discard(파일·hunk), diff 탭(좌우·인라인), 거터, 커밋(Host 명령에 amend 옵션은 있으나 화면은 늘 `amend: false` [renderer/features/git/use-git-actions.mts:105])·AI 메시지·Co-Authored-By, 푸시/게시, ff-only pull, 브랜치 목록·전환·생성, 최근 커밋·커밋별 diff, 브랜치 비교, 트리 보기, 충돌을 새 대화로, 커서 줄 blame 작성자 — [shared/ipc/workspace.contract.mts:95-271], [renderer/features/git/BlameStatusItem.tsx:14]

**PR·리뷰**: GitHub(`gh`)·Gitea(`tea`) PR 조회, 만들기/수정(Claude에게 요청), 60초마다 상태 재조회 [renderer/queries/fs.mts:144], 체크 통과/실패 이름, 리뷰 상태, 병합 전 점검, ADE 병합 버튼(GitHub만), 우회 댓글 — [hosts/workspace/pr.mts:15-165]. 계획이 없을 때의 리뷰 흐름(리뷰→확인→수정, 회차·중요 지적 기록) — [renderer/features/chat/ReviewFlowBar.tsx:48], [shared/domain/review-record.mts]

**편집기 (editor)**: Monaco 편집·저장, 외부 변경 충돌 비교, 미리보기 탭, 마크다운(소스/분할/블록 편집)·SVG·이미지 미리보기, 38개 언어 강조, TS 진단, ⌘클릭 정의(TS/JS), F8·⌃G, 선택 코드를 채팅에 첨부 — [renderer/features/editor/monaco-loader.mts:21-61], [renderer/features/editor/use-go-to-definition.mts:71], [e2e/editor.e2e.mts]
**진단 (diagnostics)**: TS 7 LSP / TS 6 tsserver / 번들 TS, 재시작, 자동 재시작, 낡은 진단 감지, Claude에게 고치게 하기 — [hosts/workspace/diagnostics/select.mts:118-160], [renderer/features/diagnostics/ProblemsTab.tsx:55]
**터미널 (terminal, hosts/pty)**: 여러 탭, 이름·복제·종료 원인, 경로 ⌘클릭, 선택 출력 첨부 — [hosts/pty/sessions.mts], [e2e/terminal.e2e.mts]
**탐색기·검색·팔레트**: 파일 조작·드래그·다중 선택, 고정 문자열 코드 검색(대소문자 옵션만), 팔레트 접두어 `@`파일 `>`명령 `#`대화 — [shared/ipc/workspace.contract.mts:49-53], [shared/domain/palette.mts:6]
**사용량 (usage)**: 5시간·주간 막대, 경고·모델 전환 제안, 한도 도달 시 보내기만 막음, 컨텍스트 구성, 대시보드(7/30일·모델별·프로젝트별·작업 습관) — [shared/ipc/agent.contract.mts:120-131], [renderer/features/usage/ModelSwitchNotice.tsx:16], [renderer/features/usage/ContextCost.tsx:66-167]
**권한 (permissions)**: 규칙 시트(허용·확인·거부, 프로젝트·로컬·사용자) 보기·추가·해제·되돌리기 — [renderer/features/permissions/PermissionRulesSheet.tsx:90], [renderer/features/permissions/AddRuleForm.tsx:8-25]
**설정 (settings)**: 전역/저장소/작업 공간 3범위, 14개 항목. 시스템 프롬프트 덧붙임·출력 스타일·모델 숨김 포함 — [renderer/features/settings/settings-model.mts:57-70], [shared/domain/config.mts:72-152]
**알림 (notify)**: 창 비활성 시 승인·사용량·완료 알림, Dock 배지 — [main/notify.mts:28-70], [renderer/features/notify/use-notifications.mts:83]
**리소스 (resources)**: 상태 바 대화 N/M·메모리, 쉬는 대화 닫기 — [renderer/features/resources/ResourceStatusItem.tsx:31]
**리버스 SSH (rssh)**: `~/.ssh/config`의 ProxyJump 기기 목록·온라인 판정·ssh 창, 그 서버를 다루는 로컬 Claude 대화(시스템 프롬프트로 대상 전달) — [shared/domain/rssh.mts:1-28], [renderer/features/rssh/RsshPanel.tsx:311]
**ponytail**: 레벨 캡슐, 작업 띠(재사용·비용·테스트), 작업별 CSV 원장, 보드 HTML — [main/ponytail.mts:16-20], [shared/ipc/main.contract.mts:48-66]
**작업 흐름 띠 (skill-flow)**: 구상·명세·구현·리뷰·마무리·기타 단계별 설치된 mattpocock/ponytail 스킬을 입력창에 넣음 — [renderer/features/skill-flow/skill-flow.mts:22-90]
**대화 개요 (overview)**: 컨텍스트 구성, 백그라운드 작업, 결과물 파일 — [renderer/features/overview/OverviewPanel.tsx:77-316]
**Main**: 단일 인스턴스, 여러 창, Host 감독(크래시 재시작·폭주 중단), 로그, 신뢰 확인(훅·MCP·권한), CLI 탐지·업데이트 — [main/index.mts:178, 513], [main/hosts/supervisor.mts], [main/cli-info.mts]

### Inferences
- 화면이 부르지 않는 Host 기능이 있다: 파일 되감기(code/both)와 되감기 미리보기. `renderer/`에서 `chat.rewindPreview`를 부르는 코드는 0건 [검색 /rewindPreview|chat\.rewind"/ → renderer에는 `chat.rewind` 1건, `chat.rewindPreview` 0건].
- `TaskReview` 관련 파일이 `features/task`(MergeSheet, ReviewPanels)에 남은 것은 v2 잔재가 아니라 v3가 재사용하는 것이다 [renderer/features/plan/use-merge-sheet.mts:10].

### Gaps
- 실제 실행 확인은 하지 않음(지시). v3 계획표는 전부 미커밋이고, 계획서의 체크박스는 모두 `[ ]`라 완료 여부를 문서로는 알 수 없음 [docs/plans/2026-11-27-ade-task-plan-impl.md:105-529]. 코드 파일은 모두 존재.

## 2. 후보 기능을 하나씩 확인하면 (구현됨 / 일부 / 없음)

### Takeaway
완전히 없는 큰 묶음: 앱 안 브라우저·요소 선택, 음성, diff 줄 댓글, 예약·반복, 이슈 입력, CI 고치기 전용 흐름·PR 리뷰 댓글 읽기, best-of-n, 대화 본문 전체 검색·내보내기, 프롬프트 보관함, 확장 관리 UI, TS 밖의 언어 서버, 디버거, 테스트 러너 UI, 인라인 편집·자동완성, 딥링크·CLI 실행기, 단축키 바꾸기, 자동 업데이트, 원격 제어·클라우드.

### Cited Findings

**미리보기·실행 환경**

| 후보 | 상태 | 근거 |
|---|---|---|
| 앱 안 브라우저·앱 미리보기 | 없음 | 검색 `/webview\|WebContentsView\|BrowserView\|<iframe/` → 0. HTML과 localhost 링크는 **기본 브라우저**로 엶 [shared/ipc/main.contract.mts:267-268], [renderer/features/chat/Markdown.tsx:10] |
| 페이지 요소 선택 | 없음 | 검색 `/elementFromPoint\|inspectElement\|element picker\|요소 선택/` → 0 |
| 개발 서버 감지 | 일부 | 백그라운드 Bash 출력에서 주소 링크 [renderer/features/bottom-panel/use-job-url.mts:8-17], 터미널 출력에서 포트 [renderer/features/terminal/TerminalPanel.tsx:256], [shared/domain/dev-ports.mts:14] |
| 개발 서버 실행(앱이 정의·시작) | 없음 | 검색 `/teardown\|archiveScript\|runScript\|정리 스크립트/` → 0. 실행 명령 설정 항목 없음 [shared/domain/workspace.mts:71-94] |
| worktree setup 스크립트 | 구현됨 | [main/setup-script.mts:24-40], 진행·건너뛰기·다시 실행 [shared/ipc/main.contract.mts:394-397] |
| worktree teardown/보관 스크립트 | 없음 | 위 teardown 검색 0. 제거는 `git worktree remove`만 [hosts/workspace/git/worktree.mts:127] |
| env 파일 복사 | 구현됨 | glob 복사 [main/workspaces.mts:190-222], 설정 [shared/domain/workspace.mts:82] |
| 포트 할당 | 일부 | 빈 포트를 고르지 않고 `ADE_WORKSPACE_INDEX`만 설정 스크립트와 작업 공간 Host 환경에 넘김 [main/setup-script.mts:46-49], [main/workspace-hub.mts:393, 847-854], [main/main-windows.mts:173]. 겹치면 ⚠ 표시 [renderer/features/workspaces/WorkspaceCard.tsx:125]. 검색 `/allocatePort\|freePort\|getPort\(\|PORT=\|findPort/` → 0 |
| 스크린샷 시각 검증(앱이 찍어 비교) | 없음 | 검색 `/capturePage\|screenshot\|스크린샷/` → 5건 모두 붙여넣기·도구 결과 표시. 코드에 촬영·비교 없음 |

**입력**

| 후보 | 상태 | 근거 |
|---|---|---|
| 이미지·파일 붙여넣기/드래그 | 구현됨 | [shared/ipc/agent.contract.mts:21-29], [main/attachments.mts:18-50], [e2e/attachments.e2e.mts:182] |
| PDF 첨부 | 일부 | 일반 파일로 복사해 경로만 전달 [main/attachments.mts:40-45]. document 블록 없음: SDK 메시지는 이미지+텍스트뿐 [hosts/agent/input-queue.mts:7-20]. PDF 미리보기 없음(`pdf` 검색 1건, 이름표) [renderer/features/editor/file-guard-model.mts:7] |
| 음성 입력 | 없음 | 검색 `/SpeechRecognition\|getUserMedia\|dictation\|음성\|마이크\|microphone/` → 2건, 모두 "마이크로태스크" |
| 프롬프트 보관함·스니펫 | 없음 | 검색 `/[sS]nippet\|프롬프트 보관\|saved prompt\|프롬프트 라이브러리/` → 0. 가까운 것은 skill-flow 띠 |
| 입력 기록(↑로 이전 프롬프트) | 없음 | 검색 `/promptHistory\|입력 기록\|이전 프롬프트/` 해당 0. 프롬프트 목록(이동용)은 있음 [renderer/features/chat/PromptNavigator.tsx] |
| `!` bash 모드 (PRD CH-16) | 없음 | 검색 `/bash 모드\|startsWith\("!"\)\|"!"/` → 아이콘 주석·Git 배지뿐. `#`만 구현 [renderer/features/composer/Composer.tsx:132] |
| 프롬프트 대기열 | 일부 | 대기 표시만. 대기 중 수정·취소·순서 바꾸기 없음 [renderer/features/composer/queued-lines.mts]. `workspaces.cancelTurn`은 동시 응답 한도 대기용 [renderer/features/workspaces/use-turn-gate.mts:96]. 취소는 "SDK가 바로 가져가 되돌릴 수 없음"이라며 제외한 기록 있음 [docs/plans/design-polish-r2-2026-10.md:969] |
| 턴 중간 끼어들기(steering) 명시 조작 | 없음 | 검색 `/priority: ?["']\|shouldQuery\|steer/` → 0. 응답 중 보낸 글은 스트리밍 입력에 바로 넣음 [hosts/agent/input-queue.mts:58-62]. CLI가 언제 소비하는지는 앱이 정하지 않음 |
| 초안 저장 | 일부 | 메모리 스토어만 [renderer/stores/composer-draft.mts:4]. 앱 재시작 시 사라짐 |

**대화·기록**

| 후보 | 상태 | 근거 |
|---|---|---|
| 체크포인트·되감기 | 일부 | 대화 되감기 구현. 파일 되감기는 Host만 (위 1장). 지난 대화(이어 연 턴)의 되감기는 이월 기록 [docs/plans/M4-M4.5-progress.md 이월] |
| 대화 분기 | 구현됨 | 목록에서 복제 [hosts/agent/sessions.mts:61-80], 메시지 지점에서 **새 작업 공간으로 분기** + 커밋 안 한 변경 가져오기 [renderer/features/chat/AssistantTurn.tsx:212-216], [shared/ipc/main.contract.mts:384-387] |
| 지난 대화 본문 전체 검색 | 없음 | 목록·팔레트 모두 제목·첫 프롬프트만 [renderer/features/sessions/session-list-model.mts:26-34]. 검색 `/searchSessions\|filterSessions\|matchesSession\|sessionQuery/` → 0. 열린 대화 안 ⌘F는 있음 |
| 대화 내보내기·공유 | 없음 | 검색 `/내보내기\|exportSession\|exportChat\|대화 저장\|shareChat\|공유하기/` → 1건(로그 조각). JSONL Finder 보기·턴 응답 복사만 |
| 대화 삭제 | 없음 | 검색 `/deleteSession\|대화 삭제/` → 0 (보관만) |
| 프로젝트를 넘는 대화 목록 | 없음 | 목록은 cwd 하나 [shared/ipc/agent.contract.mts:104] |
| 세션 복원(앱 재시작) | 일부 | 마지막 작업 공간·레이아웃 복원 [shared/domain/workspace.mts:142]. 대화 탭은 **의도적으로 복원 안 함** [memory/chat-tabs-decisions.md] |
| 크래시 복구 | 구현됨 | Host 재시작·Renderer 재로드·같은 대화 이어가기 [e2e/recovery.e2e.mts:45-277] |

**검토·편집**

| 후보 | 상태 | 근거 |
|---|---|---|
| diff 줄 댓글을 모아 Claude에게 | 없음 | 검색 `/인라인 댓글\|줄 댓글\|diffComment\|inlineComment\|리뷰 댓글/` → 0. 대안은 선택 코드 첨부(⌘L) [renderer/features/editor/use-selection-to-chat.mts:60] |
| hunk 단위 수락/거부 | 구현됨 | diff 탭·거터에서 hunk stage/되돌리기 [shared/ipc/workspace.contract.mts:262-265], [renderer/features/editor/EditorArea.tsx:106-144]. 줄 단위는 없음. 적용 전 hunk별 승인도 없음(승인은 도구 호출 단위) |
| 기준 브랜치 대비 diff | 구현됨 | [shared/ipc/workspace.contract.mts:161-173], [renderer/features/git/BranchCompare.tsx:44]. 고위험 파일은 공통 조상↔작업 트리 [renderer/app/Workspace.tsx:720] |
| 인라인 편집(⌘K) | 없음 | ⌘K는 팔레트 [shared/shortcuts.mts:57] |
| 탭 자동완성 | 없음 | 검색 `/InlineCompletion\|quickSuggestions\|suggestOnTrigger/` → 0. 명시 제외 [renderer/features/editor/monaco-loader.mts:78] |
| 정의로 이동 | 일부 | TS/JS 열린 파일만 [shared/ipc/workspace.contract.mts:212-216]. PRD Q7은 비목표였으나 구현됨 |
| 심볼 이름 변경·참조·hover 타입 | 없음 | 등록된 제공자는 Definition 하나: 검색 `/register(Completion\|Definition\|Rename\|Hover\|References)/` → 1건 |
| TS 외 언어 서버 | 없음 | 검색 `/pyright\|gopls\|rust-analyzer\|jdtls/` → 0. LSP는 TS 전용 [hosts/workspace/diagnostics/select.mts:118] |
| 프로젝트 전체 진단 | 없음 | 열린 파일만 [renderer/features/diagnostics/ProblemsTab.tsx:115], 이월 기록 [docs/plans/M4-M4.5-progress.md 이월 I18] |
| 포맷터 | 없음 | 검색 `/formatDocument\|prettier\|DocumentFormatting/` → 0 |
| 검색 정규식·바꾸기 | 없음 | `fs.grep`은 query·caseSensitive만 [shared/ipc/workspace.contract.mts:49-53] |
| 디버거 | 없음 | 검색 `/DebugAdapter\|breakpoint\|중단점/` → 0 |
| 테스트 러너 UI | 일부 | 검사 명령 실행·결과(명령 단위) [hosts/workspace/checks.mts]. 테스트 케이스 목록·개별 실행 없음. ponytail 띠가 테스트 수를 읽음 [renderer/stores/ponytail-band.mts:79] |
| 파일 미리보기 종류 | 일부 | 마크다운·SVG·이미지 [renderer/features/editor/EditorArea.tsx:51-54]. PDF·HTML 렌더·노트북(ipynb)·CSV 표 없음. 검색 `/mermaid\|katex/` → 0 (다이어그램·수식 렌더 없음) |

**Git·PR·CI·이슈**

| 후보 | 상태 | 근거 |
|---|---|---|
| stash | 없음(UI) | 명시적으로 안 함 [hosts/workspace/git/commands.mts:485], 내부 `stash create`만 [hosts/workspace/git/workspace-sync.mts:96] |
| rebase | 일부 | 기준 반영 방식으로만 [shared/domain/workspace.mts:89]. 대화형 rebase 없음 |
| 충돌 해결 | 일부 | 충돌 목록 + "AI로 충돌 해결" 새 대화 [renderer/app/Workspace.tsx:857], [shared/domain/conflict-request.mts]. 3-way 병합 편집기 없음 |
| blame | 일부 | 상태 바에 커서 줄 작성자만 [renderer/features/git/BlameStatusItem.tsx:14] |
| 로그 그래프 | 없음 | 최근 커밋 목록만 [renderer/features/git/RecentCommits.tsx:27] |
| 부분 stage | 구현됨 | hunk 단위 |
| cherry-pick·태그·원격 관리·커밋 되돌리기 UI | 없음 | workspace.contract 명령 목록에 없음 [shared/ipc/workspace.contract.mts:95-271] |
| 수동/주기 fetch | 없음(UI) | `fetch`는 작업 공간 만들 때와 pull 내부 [hosts/workspace/git/worktree.mts:97]. 5분 fetch는 후속 기록 [docs/plans/design-polish-r2-2026-10.md:2635] |
| CI 체크 상태 | 구현됨 | 통과/실패/진행 수·실패 이름 [hosts/workspace/pr-parse.mts:75-92]. GitHub만(`tea` 필드에는 체크 없음) [hosts/workspace/pr.mts:16] |
| CI 로그 읽기·자동 고치기 | 없음 | 검색 `/CI.*고치\|체크.*고치\|buildCi\|fixCi/` → 0. `gh run` 호출 0 |
| PR 리뷰 댓글 가져오기 | 없음 | 검색 `/reviewThreads\|review comments\|latestReviews\|gh api/` → 0. 읽는 필드는 `reviewDecision`까지 [hosts/workspace/pr.mts:15] |
| PR 목록·남의 PR 열기 | 없음 | 검색 `/pr list\|"pr", "list"/` → 0. 현재 브랜치 PR만 |
| 이슈 가져오기(GitHub/Linear/Jira) | 없음 | 검색 `/gh issue\|issue view\|[lL]inear\b\|[jJ]ira\|이슈/` → 스킬 설명·CSS 클래스뿐 |
| 병합 버튼 | 구현됨(GitHub) | [hosts/workspace/pr.mts:141-157]. Gitea 병합 없음 |
| 에이전트 자가 병합·승인 차단 | 구현됨 | [hosts/agent/claude-service.mts:78-94], [shared/domain/agent-guard.mts] |
| PR 자동 병합 | 없음 | `gh pr merge`에 `--auto` 없음 [hosts/workspace/pr.mts:149-151] |

**자동화·병렬**

| 후보 | 상태 | 근거 |
|---|---|---|
| 예약·반복 실행 | 없음 | 검색 `/cron\|[sS]chedule[dr]\|예약\|반복 실행/` → 14건 모두 렌더 프레임·차례 대기 |
| loop | 없음(앱) | 검색 `/\/loop\|"loop"/` → 0. CLI 스킬 `/loop`를 입력하는 것은 막지 않음 |
| best-of-n·같은 프롬프트 여러 worktree | 없음 | 검색 `/best.?of\|병렬 시도\|같은 프롬프트\|compareWorkspaces/` → 0. 분기(6.6)의 쓰임으로 "A안·B안"이 언급되나 수동 |
| 작업 공간끼리 결과 비교 | 없음 | 브랜치 비교는 HEAD↔대상 하나 |
| 백그라운드 작업 | 구현됨 | 목록·중지·출력·백그라운드로 보내기 [shared/ipc/agent.contract.mts:176-180]. "다시 시작"은 이월 |
| 서브에이전트 표시 | 일부 | 자식 도구 줄(최근 5개·펼침)·진행 요약·토큰 [renderer/features/chat/AssistantTurn.tsx:45-93]. **서브에이전트의 글은 버림** [hosts/agent/sdk-adapter.mts:213-215], `forwardSubagentText` 미사용 |
| 서브에이전트 대화 기록 보기 | 없음 | 검색 `/getSubagentMessages\|listSubagents\|subagentTranscript/` → 0 |
| agent teams | 없음 | 검색 `/teammate\|TeamCreate\|EXPERIMENTAL_AGENT\|agent team/` → 0 |
| workflows(ultracode) | 없음 | 검색 `/ultracode\|ultrathink\|[wW]orkflow/` → CI 파일 경로 3건. 작업 종류 "그 밖(워크플로)"로만 표시 [shared/domain/jobs.mts:22] |

**모델·확장**

| 후보 | 상태 | 근거 |
|---|---|---|
| 모델·effort·thinking | 구현됨 | 모델·권한 모드는 대화 중, **effort·thinking은 다음 대화부터** [renderer/features/chat/use-chat-controller.mts:349-364], effort 5단계(low~max) [shared/domain/agent.mts:9] |
| fast mode | 없음 | `supportsFastMode`를 읽기만 하고 쓰는 곳 없음: 검색 `/fastMode/` → 6건 모두 shared/domain/models.mts(13·30·96·118 등) |
| 예산·턴 한도(maxBudgetUsd 등) | 없음 | 검색 `/maxBudgetUsd\|fallbackModel\|promptSuggestions/` → 0 |
| 다른 제공자 | 없음 | 제외됨 (4장) |
| MCP 관리 UI | 일부 | 상태 목록·문제 서버 다시 연결만, 나머지는 터미널 `/mcp` 안내 [renderer/features/statusbar/McpStatusItem.tsx:57-99]. 추가·삭제·켜고 끄기·인증·도구 목록·리소스·프롬프트·elicitation 없음(`toggleMcpServer\|setMcpServers\|elicitation` 호출 0) |
| 훅 UI | 일부 | 실행 결과 줄·신뢰 시트의 훅 표시 [renderer/features/start/TrustSheet.tsx]. 훅 목록·편집 없음, `/hooks`는 터미널 전용 [shared/domain/skill.mts:19-48] |
| 서브에이전트 정의 UI | 없음 | 검색 `/AgentDefinition\|supportedAgents\|\.claude\/agents\|agents:/` → 0, `/agents`는 터미널 전용 |
| 스킬·플러그인·마켓플레이스 관리 | 일부 | 스킬 목록 스캔·실행 [hosts/agent/skills.mts], ponytail만 터미널 명령으로 설치/켜기/끄기 [shared/shortcuts.mts:185-187]. 일반 관리·SKILL.md 열람 화면 없음(SK-05), `/plugin`은 터미널 전용 |
| CLAUDE.md·메모리 보기/편집 | 일부 | `#`로 한 줄 추가(프로젝트·사용자) [shared/ipc/workspace.contract.mts:88-94]. 프로젝트 파일은 일반 편집기로 편집 가능. 계층·자동 메모리(MEMORY.md) 보기 화면 없음 |
| 권한 규칙 편집 | 구현됨 | 이 대화 규칙은 하나씩이 아니라 모두 해제 [renderer/features/permissions/PermissionRulesSheet.tsx:26, 141] |
| auto 모드 | 구현됨 | [shared/domain/agent.mts:13] (분류기 규칙 설정 UI는 없음) |
| sandbox 설정 | 없음 | 검색 `/sandbox/` → 1건, BrowserWindow 옵션 [main/window.mts:23] |
| 계획 승인에 댓글 | 일부 | 한 줄 사유로 "계속 계획…" [renderer/features/chat/ApprovalCard.tsx:226-237]. 계획 파일은 편집기에 열림 [e2e/explorer.e2e.mts:161]. 줄별 댓글 없음 |
| 출력 스타일·시스템 프롬프트 | 구현됨 | 선택·덧붙임 [shared/domain/config.mts:110-113]. 편집기 없음(비목표) |

**사용량·관찰**

| 후보 | 상태 | 근거 |
|---|---|---|
| 비용·사용량·컨텍스트 구성 | 구현됨 | [hosts/agent/claude-service.mts:687-690], [renderer/features/usage/UsageDashboard.tsx] |
| 작업(계획)별 토큰 비용 | 일부 | 대화별·턴별은 있음. ponytail 원장이 대화(작업 행)별 비용·토큰·턴을 CSV에 남김 [shared/ipc/main.contract.mts:49-66]. 계획표·PR별 합계는 없음(`PlanSchema`에 비용 필드 없음 [shared/domain/plan.mts:70-97]) |
| 데스크톱 알림·Dock 배지 | 구현됨 | [main/index.mts:235-245] |
| 소리 | 없음 | 검색 `/shell\.beep\|new Audio\(\|\bsound\b\|silent/` → 0 (macOS 기본 알림음 설정 코드 없음) |
| 메뉴 막대(트레이)·로그인 시 시작 | 없음 | 검색 `/app\.setLoginItem\|Tray\(/` → 0 |
| 자동화 이력·지표·대시보드 | 일부 | 작업 습관(AI 작성 비중·변경 설명) [shared/domain/usage-habits.mts:134]. 병합·리뷰 지표 화면 없음(원장에 사실만 쌓임) |
| 활동 로그·감사 | 일부 | 앱 로그 파일·TS 로그 시트·Git 표식(sessions.json) [main/log.mts], [shared/ipc/main.contract.mts:330]. 에이전트 행동 이력 화면 없음: 검색 `/audit log\|활동 기록\|이력 화면\|감사 기록/` → 0 |
| 비밀 스캔 | 없음 | 검색 `/gitleaks\|redact\|maskSecrets/` → 0. 경로 이름으로 "보안 영향" 판정만 [shared/domain/task-risk.mts:22-24], PR 요청의 CLAUDE.md 발췌 토큰 가림 [docs/release/MVP-checklist.md 1장] |

**앱 껍데기**

| 후보 | 상태 | 근거 |
|---|---|---|
| 원격 제어·모바일 | 없음 | 검색 `/[rR]emoteControl\|remote-control\|[tT]eleport\|클라우드/` → 0 |
| 클라우드 세션 | 없음 | 위와 같음 |
| SSH 원격 | 일부 | 리버스 SSH 기기 접속과 "그 서버를 다루는 로컬 대화". 원격 폴더를 프로젝트로 열거나 원격에서 CLI를 돌리는 기능은 없음 [renderer/features/rssh/RsshPanel.tsx:311] |
| 여러 저장소·multi-root | 일부 | 창마다 저장소 하나(여러 창 가능). 한 대화의 추가 폴더는 업로드 폴더만 [hosts/agent/index.mts:95]. 사용자용 `/add-dir` UI 없음 |
| 여러 창 | 구현됨 | [shared/ipc/main.contract.mts:137] |
| 딥링크 | 없음 | 검색 `/setAsDefaultProtocolClient\|open-url/` → 0 |
| CLI 실행기 | 없음 | 검색 `/process\.argv\|argv\b/` → 0. 두 번째 실행은 창을 앞으로만 [main/index.mts:178] |
| 외부 편집기로 열기 | 없음 | "기본 앱으로 열기"는 바이너리·대용량 안내에만 [renderer/features/editor/FileGuard.tsx:48] |
| 명령 팔레트 | 구현됨 | `SHORTCUTS` 전체 + 파일 + 대화 [renderer/features/palette/CommandPalette.tsx:84]. 스킬·설정 항목·브랜치 전환은 팔레트 결과에 없음 |
| 단축키 바꾸기 | 없음 | 설정은 검색·보기만 [renderer/features/settings/SettingsSections.tsx:386]. 검색 `/keybinding\|customShortcut\|단축키 변경\|rebind/` → 터미널 전용 명령 이름 1건 |
| 테마 | 일부 | 시스템/라이트/다크, 재질 3단계, 강조색, 배율 [shared/domain/config.mts:77-84]. 글꼴·크기 설정 없음(13px 고정) [renderer/features/editor/MonacoEditor.tsx:44-45]. 사용자 테마 없음 |
| 자동 업데이트(앱) | 없음 | 검색 `/autoUpdater\|electron-updater/` → 0. CLI 업데이트 버튼은 있음 [main/ipc.mts:441] |
| 온보딩 | 일부 | 시작 화면·사전 점검(CLI·로그인)·신뢰 시트 [renderer/features/start]. 기능 둘러보기 없음 |
| 접근성 | 구현됨(상당 부분) | aria-live 카드·턴 끝 알림·포커스 되돌리기·⌃⇧M·동작 줄이기·대비 토큰 [renderer/features/chat/ApprovalCard.tsx:554], [renderer/features/chat/ChatPanel.tsx:98-145], [renderer/styles/a11y.css]. VoiceOver 실사용 검증 기록은 찾지 못함 |

### Inferences
- "팔레트에 스킬·설정·브랜치 없음"은 팔레트 범위 정의(`@ > #`)와 주석에서 판단 [shared/domain/palette.mts:4-6].
- PDF는 경로를 받은 CLI가 Read 도구로 읽을 수 있으므로 "첨부 자체는 동작, 앱 전용 처리 없음"이다.

### Gaps
- 응답 중 보낸 메시지를 CLI가 도구 사이에 끼워 넣는지, 턴 뒤로 미루는지는 코드만으로 알 수 없음. 화면 문구와 e2e는 "차례가 되면 사라짐"(턴 단위)으로 다룸 [e2e/chat.e2e.mts:54].
- 접근성 항목은 코드 존재만 확인.

## 3. 기획 문서에 남은·미룬·범위 밖 항목과 지금 코드

### Takeaway
PRD와 M6 백로그는 거의 다 구현됐다. 실제로 남은 것은 `!` 모드(CH-16 절반), 글꼴 설정(ST-06 절반), SKILL.md 열람(SK-05), MCP 켜기/끄기(Q4), 파일 되감기 UI(CH-13 일부)와, 병합 준비 쪽의 지표 화면·지적 합의·병합 영수증·수렴 계기판이다. 더 중요한 것은 **사용자가 11-11~12에 확정한 자동 리뷰·한도 보류·문서 전용 통과·리뷰 읽기 전용·빠진 증거 자동 실행이 v3 교체 과정에서 코드에서 빠졌다**는 점이다.

### Cited Findings

**문서와 코드가 어긋나는 것 (오래된 주장)**

| 문서·메모리의 주장 | 지금 코드 |
|---|---|
| R1·R2·R3 구현, 남은 것은 지표·합의·영수증 [memory/task-process-paradigm.md], `TaskFrame`·`task-flow`·`TaskEvidenceRecorder` [docs/plans/ade-task-process.md §8~10] | 해당 파일 없음. 문서 첫 줄도 "대체됨… 삭제됨" [docs/plans/ade-task-process.md:1]. `e2e/task-process.e2e.mts`도 없고 `e2e/task-plan.e2e.mts`만 있음 |
| PR을 만들면 AI 리뷰 자동 시작 (D-2, Q-3) | **없음.** "버튼으로만 시작" 주석, 호출부는 버튼 콜백 하나 [renderer/app/Workspace.tsx:644-683]. v3 설계는 자동 시작을 따로 폐기한다고 쓰지 않고 "자동 요청 없음"만 적음 [docs/plans/ade-task-plan.md §10] |
| 한도 80%에서 자동 리뷰 보류 (Q-4) | **없음.** plan·task 폴더에 사용량 참조 0 (검색 `/usageHold\|fiveHour\|isLimited\|useLimit/` → `features/plan`·`features/task`에 0건). "이번만 건너뛰기"는 있음 [renderer/features/plan/PlanReviewRow.tsx:161-169] |
| 문서 전용 브랜치는 증거 없이 통과 (D-3, Q-2) | **없음.** 위험 0은 계산하지만 병합 판정은 `level === 3`만 봄 [shared/domain/merge-gate.mts:82]. 검사 결과가 없으면 위험과 상관없이 막음 [shared/domain/merge-gate.mts:57]. 검색 `/risk\.level\|level === 0\|문서만/` → 2건 |
| 리뷰 대화 읽기 전용 | **없음.** 읽기 전용은 보관한 대화에만 [renderer/app/ChatTabView.tsx:259]. 계획 리뷰는 고치기를 다른 채팅으로 보내지만 리뷰 탭 입력을 막지 않음 |
| 빠진 증거 자동 실행(기본 켬) | 없음. v3에서 폐기 [docs/plans/ade-task-plan.md §10] |
| 정의 단계·완료 기준·기준 승인 | 없음. 계획 초안 + [이대로 시작]으로 대체 [shared/domain/plan.mts:141-148] |
| main 직접 커밋도 같은 두 줄 틀 (Q-5) | 다른 형태로: main에서도 계획 1개, 사람이 닫음 [docs/plans/ade-task-plan.md §4], [renderer/features/plan/plan-close.mts:9] |
| 원격 없는 저장소 수동 리뷰 (Q-6) | 구현됨: PR이 없으면 작업 트리를 직접 리뷰 [renderer/features/plan/plan-review.mts:41-46, 192-257] |
| 위험 규칙을 저장소 파일로도 (Q-7) | 없음. 경로 규칙 고정 [shared/domain/task-risk.mts:13-25]. 원장은 앱 데이터(localStorage) |
| Git 작업 진행 줄(설계 4.9)·대화 안 PR 카드 | 뒤집힘: 커밋·푸시·PR 정보는 Git 패널에만 [e2e/ship.e2e.mts:33], [e2e/pr.e2e.mts:559] |
| PRD §3.2 "브랜치 병합·충돌 해결 UI 비목표", Q7 "정의 이동 비목표" | 작업 공간 병합·병합 시트·AI 충돌 해결·정의 이동이 구현됨 |
| PRD "세션 범위: 한 번에 대화 하나", 병렬 설계 비목표 "한 작업 공간 안 대화 여러 개 동시(D1)" | 대화 탭으로 뒤집힘(10-23 결정) |
| `code-review-gates.md` 비목표 "병합을 막는 기능", "위험도 분류", "PR 없이 리뷰" | 모두 뒤집혀 구현됨(병합 시트·task-risk·작업 트리 리뷰) |
| 개요 그리드 "층 1에서는 승인하지 않음"(병렬 설계 Q4 v0.3) | v0.4에서 뒤집혀 칸에서 승인·질문 가능 [renderer/features/workspaces/ChatCell.tsx:74-77] |

**PRD·IMPLEMENTATION_PLAN**

| 항목 | 지금 |
|---|---|
| M6 1~9 (CH-06~10·15·17, GT-08~10·15, TS-05~07, FM-05~07, ED-04·06, SS-04·05·07, WS-04, CF-07, US-05·06, CM-07, TM-05·06, LY-05) [IMPLEMENTATION_PLAN.md:914-922] | 구현됨. 근거는 1·2장과 e2e 제목 |
| CH-16 `!` bash·`#` 메모리 | `#`만 구현 |
| ST-06 테마·글꼴·크기 | 테마·배율만, 글꼴·크기 없음 |
| CF-03 "thinking 요약 표시 여부" | thinking 켬/끔만. 요약 표시 설정 없음 [renderer/features/composer/ConfigBar.tsx:324-331] |
| CF-01 Opus Plan | 전용 처리 없음(CLI가 알려 준 모델 목록을 보임) |
| CH-13 대화·코드·둘 다 되감기 | 대화만. 시트가 파일은 직접 되돌리라고 안내 [renderer/features/chat/RewindSheet.tsx:55-56] |
| CH-17 MCP 도구 목록 | 서버 상태만, 도구 목록 없음 |
| P2: FM-08 전체 검색 | 구현됨 / SS-06 분기 구현됨 / GT-11 hunk stage 구현됨 / **SK-05 SKILL.md 열람 없음** |
| Q4 MCP 서버 관리(켜기/끄기) | 상태·재연결만 |
| US 4순위 비공개 사용량 조회(실험) | 없음. 검색 `/usage_EXPERIMENTAL\|accountInfo/` → 0 |

**MVP-checklist 5장 이월** [docs/release/MVP-checklist.md 5장]
- 코드 강조·질문 카드·재시도 카운트다운·팔레트·@멘션·복제·대시보드·모델 목록·되감은 메시지 복원: 모두 구현됨
- 대화별 `uploads/<sessionId>/`: 없음(첨부 id별 폴더) [main/attachments.mts:40-45]
- 백그라운드 작업 다시 시작: 없음. 실행 중 출력: 구현됨 [renderer/features/bottom-panel/JobRow.tsx:39]
- 4장 사용자 수동 점검(실제 계정 시나리오 A~E, 알림 권한 등): 문서상 전부 ☐

**M3·M4 이월** [docs/plans/M3-sessions.md, docs/plans/M4-M4.5-progress.md]
- 이어가기 때 지난 턴 사용량·작업 목록 복원: 없음(사용량은 "지난 턴 사용량 0" [renderer/features/usage/ContextCost.tsx:31])
- 터미널 탭과 백그라운드 작업 연결: 없음
- 프로젝트 전체 문제 목록(tsc 병합): 없음
- 저장 전 편집의 거터 반영·이어 연 턴의 되감기: 문서상 이월. 이어 연 턴의 분기점 기록은 새로 보낸 메시지부터만 [hosts/agent/claude-service.mts:228-230]

**병합 준비 (ade-merge-readiness-paradigm, ade-task-process, pr-verification-flow)**

| 항목 | 지금 |
|---|---|
| R0 자가 병합 차단 | 구현됨 |
| 병합 시트·병합 버튼·위험도·scripts 경고 | 구현됨 [shared/domain/merge-gate.mts:65] |
| 관찰 증거 원장(Claude 명령 관찰) | v3에서 폐기, Host 직접 실행으로 대체 |
| 리뷰 스킬 명부의 경로 glob·필수/선택 조건 | 없음. 저장소 목록 + 보안 자동 추가 + 모델 제안 + 직접 더함 [renderer/features/plan/plan-review.mts:48-58, 218-228] |
| 리뷰 수렴 계기판·5회차 상한·개입 카드 | 없음. "(n번째)" 표기만 [renderer/features/plan/plan-review.mts:92] |
| 리뷰 예산(스킬별 토큰) | 없음 |
| 규칙 승격·되돌림 감시·되돌리기·사고 보관함 | 구현됨. 과거 커밋에서 규칙이 실패하는지는 Claude에게 맡김 [shared/domain/task-ledger.mts:137] |
| 병합 뒤 main 재검증·CI 실패 감시 | 없음 [docs/plans/ade-task-process.md §10] |
| **지표 화면** | 없음(원장만) |
| **지적 합의 판정** | 없음 |
| **병합 영수증** | 없음 |
| 저장소 유형 감지(팀·CODEOWNERS 승인 칸) | 없음. CODEOWNERS는 민감 경로 판정에만 [shared/domain/review-request.mts:106] |
| 위험 등급 사용자 덮어쓰기 | 없음 |
| 실행 검증 스킬(앱을 띄워 스크린샷 증거) [docs/plans/pr-verification-flow.md:262] | 없음 |
| 도입 아이디어(첫 안내·오경고 칩·만족도 계기판) [docs/plans/ideas/adoption-satisfaction.md] | 없음 |
| 흐름 차례(층 1에서 무엇부터) [docs/plans/ideas/ux-visual-flow.md I-7] | 일부: ⌥⌘A 다음 주의, 칸 머리 계획 줄·제안 |

**ade-task-plan v3** [docs/plans/ade-task-plan.md §1·§13]
- 비목표: 단계 전환 자동 판단, 지표 화면·지적 합의·병합 영수증(이번 범위 아님), 창 사이 실시간 공유
- 14개 태스크의 파일은 모두 존재(plan-draft, checks, plan/, MergeSheet 연동, e2e/task-plan). 마지막 e2e 실행 결과는 문서에 없음

**code-review-gates** — 1~3단계(CR-01~09) 구현. 남은 차이: 독립 에이전트 투표, 사소·기존 지적 사유 기록, 승인자 수, 커밋 단위 승인 무효화 [docs/plans/code-review-gates.md:321-329]. 이 중 "반복 지적을 규칙으로"는 원장으로 구현됨. 나머지 없음.

**skill-retention** — EX·HB 구현, **학습 모드는 사용자 결정으로 삭제**. 보류: 미검토 변경 표시·커밋 전 경고(1), "테스트도 Claude가 씀" 표시(2), 완료 기준 먼저 적기(4), 검토 대기량 표시(5) → 모두 없음 [docs/plans/skill-retention.md:20, 74]

**ux-backlog-2026-10** — 7항목 모두 ✅, 코드 확인됨. 미적용 선택 사항: bash 출력 꼬리 보기(4) [docs/plans/ux-backlog-2026-10.md:293-299]

**PARALLEL-WORKTREE-UX** — P0~P4 + v0.4 구현. 렌더러 휴면은 삭제 [docs/design/PARALLEL-WORKTREE-UX.md:814-844]

**ponytail-integration 제외 항목** — 웹훅, 보드 내장, 저장소별 기본 레벨, 그리드 칸 띠 등 [docs/plans/ponytail-integration.md:474-490] → 코드에도 없음

**mockups/README** — 17까지 목록(18~24는 파일만 있음). 남은 일 목록은 없음 [mockups/README.md]

**코드에 적힌 한계(`shortcut:`)** — 계획·원장의 localStorage 저장, 되돌림 감시는 fetch하지 않음 [hosts/workspace/git/task-state.mts:108], 리버스 SSH config의 Include 미지원 [shared/domain/rssh.mts:42], 마무리 단계 진행 상태 없음 [renderer/features/plan/plan-view.mts:50]

### Inferences
- D-2·Q-3·Q-4·D-3은 사용자가 명시적으로 확정한 결정인데 v3 설계 §11 "사용자가 정한 것"에는 폐기로 적혀 있지 않다. 거부된 기능이 아니라 **교체 중 빠진 기능**으로 보인다. 단 v3 §8은 "ADE가 검사를 자동으로 돌리지 않는다"를 새 원칙으로 두므로, 자동 리뷰까지 의도적으로 뺀 것일 수도 있다.

### Gaps
- v3 §12는 "제가 정한 것(검토 요청)"이라 사용자가 승인했는지 문서로는 확인되지 않음(문서 상태: "설계 (승인 전)").

## 4. 사용자가 명시적으로 거부·제외한 것

### Takeaway
거부는 크게 네 갈래다: (1) 범위 섞기(다른 브랜치 엿보기·모든 작업 공간 검색), (2) 작업 흐름을 옆 패널이나 입력창 위 띠에 두는 것과 단계 자동 전환, (3) 탭 복원·작업 공간 단위 한도, (4) API 키·Storybook·서명/x64·다른 에이전트.

### Cited Findings

**사용자가 직접 정한 것 (메모리)**
- API 키 사용 안 함, 구독 로그인 유지, `ANTHROPIC_API_KEY` 주입 금지 — [memory/claude-ade-decisions.md]. 코드도 환경에서 제거 [hosts/agent/sdk-adapter.mts:681-687]
- Storybook 완전 제거, 서명·공증·x64 없음 — [memory/claude-ade-decisions.md]
- 대화 탭 복원 안 함 / 한도는 탭 단위 / 리소스는 앱 전체 / Host 다중 세션화 안 함 / 탭 생성 막지 않음 — [memory/chat-tabs-decisions.md]
- 레일에서 저장소 폴더 작업 공간은 맨 위 고정 — [memory/chat-tabs-decisions.md]
- 거부: 전환 없이 다른 브랜치 파일 엿보기, 모든 작업 공간 검색, 같은 파일의 작업 공간별 보기, 빠른 지시(들어가지 않고 지시) — [memory/worktree-ux-strict-scope.md]
- 거부: 작업 공간마다 렌더러를 겹쳐 쌓기, "메인 체크아웃" 특별 개념. 그리드 칸에서는 승인·질문만(입력은 들어가서) — [memory/worktree-ux-strict-scope.md]
- 거부: 작업 흐름을 옆 패널(좌·우)에 두기, 입력창 위 흐름 띠로 관리하기, 시안 A(단계 작업대)·시안 B 원안(오른쪽 작업 패널) — [memory/task-process-paradigm.md]
- 거부: 위험이 낮은 작업을 초안 기준으로 자동 시작(Jules식) — [memory/task-process-paradigm.md]
- 거부: ■▲◆ 기호 체계, 다크 모드 **목업** — [memory/task-process-paradigm.md]
- 병합 차단은 사실 기반만 + 사유 우회. 강제 diff 확인은 고위험만 — [memory/merge-readiness-decisions.md]
- 보이는 글은 모두 한국어 — [memory/korean-ui-text.md]
- e2e·캡처가 화면과 포커스를 뺏지 않게 — [memory/e2e-invisible.md]
- 11-27: 새 채팅의 의미를 ADE가 규정하지 않음(사용자가 다룸), 작업 프로세스는 사용자가 소유 — [docs/plans/ade-task-plan.md §0·§11]
- 11-10: 학습 모드 삭제 — [docs/plans/skill-retention.md:20]

**문서가 범위 밖으로 둔 것 (사용자 확정 또는 PRD 전제)**
- Windows/Linux, 팀 협업·계정 공유·원격 세션, Codex 등 다른 에이전트, API 키/Bedrock/Vertex, 완전한 IDE(자동완성·리팩터링) — [PRD.md §3.2]
- force push, SDK bare 모드 — [PRD.md 5.5·2.2]
- 앱이 PR API를 직접 호출하지 않고 Claude에게 맡김(조회·병합·댓글만 예외) — [PRD.md 5.6.1]
- 자동 커밋 — [PRD.md CM-06]
- Esc로 중단하지 않음 — [shared/shortcuts.mts:148]
- 자동 업데이트·배포 — [IMPLEMENTATION_PLAN.md:120]
- 원격·컨테이너 격리 실행, 작업 공간 자동 병합 순서·자동 충돌 해결, 병합된 작업 공간 자동 보관 — [docs/design/PARALLEL-WORKTREE-UX.md:120-125, 590]
- 리뷰 지적의 PR 댓글 게시·해결 처리, 병합 큐·기능 플래그·단계적 배포·롤백, 관리형 Code Review 연동, 승인자 수·CODEOWNERS 연동, 다른 작업 공간 점검을 한 화면에 모으기, 새 하단/사이드 패널 — [docs/plans/code-review-gates.md:79-87], [docs/plans/pr-verification-flow.md:265-274]
- v3 반목표: 채팅 의미 추측, 계획 승인 전 채팅 막기, 사실과 다른 상태 문장, 계획 없는 채팅에 계획 UI가 끼어들기 — [docs/plans/ade-task-plan.md §1]
- 사용 제한·강제 퀴즈·점수·순위, 원격 수집, 출력 스타일 편집기 — [docs/plans/skill-retention.md:72-78]
- ponytail 번들·설정 파일 직접 수정·보드 내장 — [docs/plans/ponytail-integration.md:59-65, 474-490]
- 대화창에 커밋·푸시·PR 단계 다시 그리기 — [docs/plans/pr-verification-flow.md:272]
- stash(브랜치 전환 때) — [hosts/workspace/git/commands.mts:485]
- 성능 계획에서 안 함/보류: Git 패널 가상화, 번들 분할, 검색 최소 2글자 등 — [docs/plans/perf-improvement.md:41-43, 232-240]
- 대기 메시지 취소(SDK가 바로 가져가 되돌릴 수 없다는 이유) — [docs/plans/design-polish-r2-2026-10.md:969]

### Inferences
- "모든 작업 공간 검색" 거부와 달리 ⌘P의 "다른 곳에 있음"(위치만, 들어가서 열기)은 지금도 구현돼 있다 [renderer/features/workspaces/ElsewhereFiles.tsx:34]. 사용자가 이 절충을 받아들였는지는 v0.3 이후 설계·e2e에 남아 있는 것으로만 추정.
- PRD §3.2의 비목표 중 여러 개가 이후 뒤집혔으므로(3장 표), PRD 비목표만으로 "거부됨"이라 판단하면 틀릴 수 있다. 메모리에 적힌 항목이 더 강한 근거다.

### Gaps
- 코드 되감기를 화면에서 뺀 것이 사용자 결정인지 근거 문서를 찾지 못함(주석은 "대화만, 파일은 유지"라고만 적음).

## 5. hosts/agent가 실제로 쓰는 Agent SDK 옵션·훅·Query 메서드

### Takeaway
SDK 0.3.285 기준 `query()` 호출은 6곳(메인 대화, 모델 확인, 커밋 메시지, 계획 초안, 리뷰 스킬 제안, 작업 공간 이름). 옵션 69개 중 25종, Query 메서드 30개 중 13종, 훅은 PreToolUse(Bash) 하나만 쓴다.

### Cited Findings

**메인 대화 `query()` 옵션** — 조립 [hosts/agent/sdk-adapter.mts:692-726], 호출 [hosts/agent/claude-service.mts:397-400]

| 옵션 | 줄 | 값 |
|---|---|---|
| `prompt` | claude-service.mts:398 | 스트리밍 입력(AsyncIterable) |
| `cwd` | sdk-adapter.mts:693 | 작업 공간 폴더 |
| `model` | :694 | |
| `permissionMode` | :695 | plan·default·acceptEdits·auto·bypassPermissions |
| `thinking` | :696-700 | adaptive / enabled / disabled |
| `effort` | :701 | |
| `includePartialMessages` | :702 | true |
| `includeHookEvents` | :703 | true |
| `enableFileCheckpointing` | :704 | true |
| `perTaskStopAffordance` | :706 | true |
| `agentProgressSummaries` | :708 | true |
| `settingSources` | :710 | user·project·local |
| `env` | :711-714 | API 키 제거, `PONYTAIL_DEFAULT_MODE` |
| `pathToClaudeCodeExecutable` | :715 | 사용자 claude |
| `resume` / `sessionId` | :716 | |
| `resumeSessionAt` | :717 | 되감기 |
| `additionalDirectories` | :718-720 | 업로드 폴더만 |
| `settings` | :722 | `plansDirectory`, `outputStyle` |
| `systemPrompt` | :723-725 | preset claude_code + append |
| `canUseTool` | claude-service.mts:399 | 승인·질문 브리지 |
| `hooks` | claude-service.mts:399, 92-94 | `PreToolUse` matcher `Bash` 1개 (`gh pr merge`·승인·`tea pulls merge` 거부) |

**다른 호출**
- 모델 목록 확인(메시지 없음): `settingSources: []`, `persistSession: false`, 거부하는 `canUseTool` — [hosts/agent/claude-service.mts:287-298]
- 커밋 메시지: `cwd, model, maxTurns:3, tools:[], settingSources:[], persistSession:false, includePartialMessages, outputFormat(json_schema), env, pathToClaudeCodeExecutable` — [hosts/agent/commit-message.mts:74-87]
- 계획 초안: 같은 형태(Haiku 일회성, tools 없음) — [hosts/agent/plan-draft.mts:84-98]
- 리뷰 스킬 제안 — [hosts/agent/review-skills.mts:94-108]
- 작업 공간 이름 — [hosts/agent/workspace-slug.mts:40-52]

**호출하는 Query 메서드**

| 메서드 | 줄 (claude-service.mts) |
|---|---|
| 비동기 반복(메시지 소비) | 204 |
| `interrupt` | 263, 309, 570 |
| `close` | 267, 309, 640 |
| `supportedModels` | 301, 415 |
| `initializationResult` (출력 스타일) | 277 |
| `rewindFiles` (dryRun / 실제) | 480, 506 |
| `reconnectMcpServer` | 577 |
| `mcpServerStatus` | 582 |
| `setModel` | 611 |
| `setPermissionMode` | 612 |
| `stopTask` | 664-666 |
| `backgroundTasks` | 675-677 |
| `getContextUsage` | 688 |
| `supportedCommands` | 701 |

**SDK 함수**: `query`, `listSessions`, `getSessionInfo`, `getSessionMessages`, `forkSession` — [hosts/agent/index.mts:8, 142-148]

**처리하는 메시지**: system(init·thinking_tokens·hook_started·hook_response·task_summary·status·background_tasks_changed·task_started·task_updated·task_progress·task_notification·compact_boundary·api_retry), stream_event, assistant, user, rate_limit_event, result. 나머지는 무시하고 로그만 — [hosts/agent/sdk-adapter.mts:461-629], [hosts/agent/claude-service.mts:208-210]

**설치된 SDK에는 있으나 쓰지 않는 것** (`node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts`의 `Options`·`Query`·함수·`HookEvent`와 대조)
- 옵션: `agent, agents, allowedTools, disallowedTools, toolAliases, betas, continue, fallbackModel, forkSession, forwardSubagentText, maxBudgetUsd, taskBudget, mcpServers, strictMcpConfig, onElicitation, onUserDialog, supportedDialogKinds, planModeInstructions, plugins, skills, promptSuggestions, sandbox, managedSettings, sessionStore, title, toolConfig, resumeDropsTurn, extraArgs, spawnClaudeCodeProcess, stderr, debug, verbatimPrompts, projectConfigRoot, permissionPrompts, allowDangerouslySkipPermissions` 등
- Query: `setMcpPermissionModeOverride, setMaxThinkingTokens, applyFlagSettings, updateSettings, reinitialize, supportedAgents, usage_EXPERIMENTAL…, readFile, reloadPlugins, reloadSkills, reloadOutputStyles, accountInfo, seedReadState, toggleMcpServer, readMcpResource, setMcpServers, streamInput`
- 함수: `renameSession, tagSession, deleteSession, listSubagents, getSubagentMessages, createSdkMcpServer, tool, resolveSettings, prewarm, startup, importSessionToStore, foldSessionSummary, filterEscalatingDefaultMode`
- 훅: PreToolUse 외 32종(PostToolUse, Stop, UserPromptSubmit, SubagentStart/Stop, Notification, PermissionRequest, PreModelSwitch, WorktreeCreate/Remove 등)
- 메시지: `prompt_suggestion, tool_use_summary, elicitation_complete, permission_denied, memory_recall, notification, plugin_install, files_persisted, session_state_changed, commands_changed, tool_progress, model_refusal_fallback, auth_status` 등

### Inferences
- `bypassPermissions`를 쓰면서 `allowDangerouslySkipPermissions`는 넘기지 않는다. 이 조합이 실제 CLI에서 그대로 동작하는지는 이번에 실행하지 않아 확인하지 못함.
- effort·thinking이 "다음 대화부터"인 것은 `applyFlagSettings`·`setMaxThinkingTokens`를 쓰지 않기 때문으로 보인다.

### Gaps
- 옵션 수(69, `prompt` 제외)와 메서드 수(30)는 `sdk.d.ts`를 스크립트로 파싱한 최상위 이름 기준. 메시지 subtype 이름 일부는 타입 이름에서 옮긴 것이라 실제 `subtype` 문자열과 다를 수 있음.
