# 경쟁 ADE·병렬 코딩 에이전트 앱의 기능 목록 (2026-12-01 기준)

표기: `[날짜]`는 공식 changelog의 날짜. 날짜가 없는 항목은 **상시 문서(날짜 없음, 2026-12-01 열람)**다. 별도 표시가 없으면 모두 1차 출처(공식 문서·changelog·README)를 직접 읽은 것이다.

## 1. 제품별 현황: 2026년 말에 무엇을 내놓고 있나

### Takeaway
2026년 하반기에 시장이 크게 바뀌었다(Cursor→Grok Build, Superset→Paradev, Conductor는 Meta로, Windsurf→Devin Desktop, Codex 앱은 ChatGPT 데스크톱 앱에 합쳐짐, Jules·Vibe Kanban은 종료 수순). 남은 제품들은 "워크트리 + 채팅/터미널 + 내장 브라우저 + diff 코멘트 + PR/CI 화면"을 기본으로 깔고, 그 위에서 **에이전트가 앱 자체를 조작(세션·작업 공간 생성), 한도 도달·재시작 뒤 자동 재개, 휴대폰 원격 조종, 검증 증거(영상·스크린샷)와 PR 안내문, 위험도 기반 승인**으로 경쟁한다.

### Cited Findings

#### 제품 상태 변화 (이름·존속 — 보고서 작성 시 주의)
- **Cursor → Grok Build**: [2026-11-30] Cursor가 "Grok Build desktop app"이 됨. Agents Window를 VS Code 내부에서 떼어 내 전면 재작성(속도·메모리 개선), Grok Build TUI가 터미널 짝이 됨. SpaceX의 Cursor 인수는 8월 완료 — [Grok 공지](https://grok.com/news/cursor-is-now-grok-build). cursor.com/docs 는 같은 내용을 "Grok Build" 이름으로 내보냄 — [worktrees 문서](https://cursor.com/docs/configuration/worktrees.md). (검색 엔진 요약은 "개명 근거 없음"이라고 했으나, 위 1차 공지가 하루 전 것이라 색인이 안 된 것으로 보임)
- **Superset → Paradev**: [2026-10-25] 개명, [2026-11-08] MIT 라이선스로 전환 — [Paradev changelog](https://paradev.com/changelog)
- **Conductor**: [2026-11-04] Meta 합류와 함께 서비스 축소 발표 → [2026-11-13] "Conductor isn't shutting down. It's back" → [2026-11-16] Tauri에서 **Electron으로 전환** — [Conductor changelog](https://www.conductor.build/changelog), [p.2](https://www.conductor.build/changelog/page/2)
- **Windsurf → Devin Desktop**: windsurf.com/changelog 가 docs.devin.ai/desktop/changelog 로 이동. Cascade는 Devin Local로 이전 중(마이그레이션 마법사) — [Devin Desktop changelog](https://docs.devin.ai/desktop/changelog)
- **OpenAI Codex 앱**: [2026-07-09] Codex가 ChatGPT 데스크톱 앱의 일부가 됨. 문서도 learn.chatgpt.com 으로 이동 — [changelog](https://learn.chatgpt.com/docs/changelog)
- **Jules**: [2026-10-29 공지] 2026-11-11 이후 읽기 전용, 2026-12-31 종료. 배운 것은 Antigravity로 합침 — [Jules changelog](https://jules.google/docs/changelog)
- **Vibe Kanban**: 운영사 bloop 폐업, 오픈소스·커뮤니티 유지로 전환(칸반 이슈·댓글·조직 등 원격 기능은 제거) — [shutdown 글](https://www.vibekanban.com/blog/shutdown) (글 본문에서 날짜를 확인하지 못함. GitHub 릴리스는 2026-11-29까지 올라옴 — [releases](https://github.com/BloopAI/vibe-kanban/releases))
- **Crystal**: 2026년 2월 deprecated, Nimbalyst로 대체 — [Crystal README](https://github.com/stravu/crystal)
- **Intent**: augmentcode.com/intent 가 intentapp.dev 로 이동하고 docs.augmentcode.com/intent 는 404. 별도 조직(intent-hq)에서 공개 저장소와 macOS 앱·모바일 앱으로 계속 제공 — [Intent](https://intentapp.dev/). Augment의 Cosmos·Auggie CLI·Context Engine은 Harness로 매각 합의 — [Augment 글](https://augmentcode.com/blog/augment-code-next-chapter)(검색 결과상 2026-10-08). Intent가 매각 범위인지는 글에 없음
- **GitHub Copilot app**: [2026-05-14] 기술 프리뷰 → [2026-06-17] GA(macOS·Windows·Linux) — [GA 공지](https://github.blog/changelog/2026-06-17-github-copilot-app-generally-available/)
- **Factory**: [2026-10-29] CLI·Desktop v1.0.0, [2026-12-01] v1.24.0 — [release notes](https://docs.factory.com/changelog/release-notes.md)
- **JetBrains Air**(추가 발견): "Air ADE". Claude Agent·Codex·Junie·Copilot·OpenCode 실행, 줄 단위 코멘트, 구독을 세션 도중에도 전환, 이벤트 자동화("Auto-rebaser: Branch behind main", "Agents.md updater: Merge to main") — [JetBrains Air](https://www.jetbrains.com/air/) (날짜 없는 제품 페이지)

#### Claude Code desktop (Code 탭) — [Desktop 문서](https://code.claude.com/docs/en/desktop.md) (날짜 없음)
- 워크트리 켜기/끄기(기본 꺼짐), `.claude/worktrees/` 저장, 위치·브랜치 접두어 설정, `.worktreeinclude`로 gitignore된 파일(.env 등) 복사
- Browser 창: 탭 브라우저, dev 서버 시작/중지 메뉴, 쿠키 유지. `.claude/launch.json`의 **autoVerify 기본 켜짐**(편집마다 스크린샷·DOM·클릭·폼 입력으로 자체 검증), `autoPort`(포트 충돌 시 빈 포트 배정, `PORT` 환경 변수와 `--port` 값 갱신)
- diff 줄 코멘트 여러 개를 모아 한 번에 전송. `/code-review` 결과를 파일별 카드로 보여 주고 **Walk through in changes**(diff에서 지적을 하나씩 순회), **Fix this one**, **Apply fixes**
- PR: **Auto-fix**(실패 검사 + 신뢰된 사람의 새 리뷰 댓글 처리), **Merge when ready**(GitHub auto-merge), PR 병합/닫힘 시 세션 자동 보관
- 세션 간 작업: 다른 세션 목록·내용 읽기, 메시지 보내기(보낸 세션 이름 카드), 이름 변경·보관. Claude가 범위 밖 문제를 발견하면 **작업 제안 카드**(Start / Do it here / Options / Start all)
- side chat(`Cmd+;`, `/btw`), Background tasks 창, 분할 보기·새 창, Context 카드(항목별 사용량), 사용량 링, 로컬/클라우드/SSH/WSL, Continue in cloud, Remote Control
- 예약 작업은 로컬(앱 열려 있을 때만)과 클라우드로 구분 — [desktop-scheduled-tasks](https://code.claude.com/docs/en/desktop-scheduled-tasks.md). 클라우드 작업은 일정·API·GitHub 이벤트 트리거 — [routines](https://code.claude.com/docs/en/routines.md)
- iOS Simulator 창(public beta) — [문서](https://code.claude.com/docs/en/desktop-ios-simulator.md)
- `/ship`·`/steward`: PR 열기→리뷰→CI 실패·충돌·리뷰 댓글 감시·수정, **병합은 사용자가** — [문서](https://code.claude.com/docs/en/ship-command.md) (CLI 전용). PR Steward(조직용, 클라우드에서 같은 일) — [문서](https://code.claude.com/docs/en/pr-steward.md)
- **Claude Approvals**(Team/Enterprise public beta): `.claude/approvals.yml`에 경로·사실(줄 수, 작성자)·분류기(`claude/code_review`, `repo/change_risk = low` 같은 사용자 정의 질문)를 조건으로 승인 인원 결정 — [분류기 문서](https://code.claude.com/docs/en/approvals-classifiers.md)
- Projects(public beta): 대화 하나에서 Claude가 병렬 클라우드 스레드를 시작·추적 — [문서](https://code.claude.com/docs/en/claude-projects.md)
- checkpoint: 프롬프트마다 생성, 최근 100개 보존, `/rewind` — [문서](https://code.claude.com/docs/en/checkpointing.md). Dispatch는 은퇴 중(신규 불가) — [Desktop 문서](https://code.claude.com/docs/en/desktop.md#sessions-from-dispatch)

#### Conductor (Meta)
- 저장소별 setup/archive 스크립트, Run 액션 여러 개, `CONDUCTOR_PORT`로 **작업 공간마다 포트 범위**, "Files to copy". 설정은 에이전트에게 시켜 채움(`GetRepositorySettings`/`UpdateRepositorySettings` 도구) — [configure](https://www.conductor.build/docs/configure-your-project)
- **Spotlight testing**: 한 작업 공간의 변경을 저장소 루트로 동기화해 루트에서 테스트(포트·고정 경로 때문에 워크트리 실행이 어려운 앱용) — [testing](https://www.conductor.build/docs/concepts/testing)
- Checks 탭 = 병합 준비 신호 모음(git 상태·PR·검사·배포·댓글·todo). **미완료 todo나 실패 검사가 있으면 병합을 막거나 말림** — [checks](https://www.conductor.build/docs/reference/checks). [2026-07-01] "optional check도 차단으로 취급" 설정 — [p.5](https://www.conductor.build/changelog/page/5)
- [2026-11-16] **에이전트가 로컬 작업 공간을 관리**: 작업 공간 생성, 다른 에이전트와 대화 시작·응답 대기·후속 지시, 상태 설정, 사이드바 섹션 정리, 저장소의 setup/run 스크립트 수정. [2026-11-18] 다른 저장소에도 작업 공간 시작. [2026-11-19] 에이전트가 **과거 대화 내용 검색**, 다른 대화에 보낸 메시지가 현재 turn 중에 도착. [2026-11-25] 다중 저장소 작업 공간(실험) — [changelog](https://www.conductor.build/changelog)
- [2026-11-23] **Auto-resume**: Claude Code·Codex가 사용 한도로 멈추면 한도 초기화 뒤 자동 재개. 같은 릴리스에서 백그라운드 서브에이전트·셸 명령의 라이브 출력 탭 — 같은 출처
- [2026-11-18] 컨텍스트 원을 눌러 컨텍스트 사용량·한도·대화의 추정 비용. [2026-11-20] **Usage 페이지**(7/30/90일, 모델별·작업 공간별 비용·토큰). [2026-11-25] 메뉴 막대에 Claude·Codex 한도(실험) — 같은 출처
- [2026-11-19] **Artifacts**(대화 안 HTML 페이지, 템플릿), 대화의 일부를 강조해 **코멘트 pill로 인용**. [2026-11-24] artifact 요소를 클릭해 코멘트→에이전트로 전송, 링크 게시 — 같은 출처
- [2026-10-23] 휴대폰에서 Mac의 로컬 작업 공간 원격 제어 — [p.2](https://www.conductor.build/changelog/page/2). [2026-10-02] iOS 앱 — 같은 출처
- [2026-10-15] 에이전트 답변 속 **bash 코드 조각에 Run 버튼**(출력 인라인), 음성 입력(기기 내 받아쓰기), GitHub stack의 PR별 변경 보기 — 같은 출처
- [2026-09-09] Routines(일정·GitHub 트리거), [2026-09-18] 트리거를 라벨·작성자·기준 브랜치로 필터, 파일 내용 검색 — [p.3](https://www.conductor.build/changelog/page/3)
- [2026-09-02] **diff에서 바로 파일 편집**(기본), [2026-08-27] "Reset chat"은 기본적으로 대화만 되감고 "Also reset files" 체크박스에 변경될 파일 수 표시, git 패널에서 PR 한 번에 승인 — [p.3](https://www.conductor.build/changelog/page/3)
- [2026-07-07] PR 화면(댓글·검사·제목/설명 편집·병합), [2026-07-13] **에이전트가 diff에 남긴 리뷰 댓글을 PR 생성 전에도 읽음**, [2026-06-16] Linear/GitHub 이슈로 작업 공간 생성, [2026-06-26] 다중 run 스크립트, [2026-06-04] 내장 브라우저(실험) — [p.4](https://www.conductor.build/changelog/page/4), [p.5](https://www.conductor.build/changelog/page/5), [p.6](https://www.conductor.build/changelog/page/6)

#### Orca (stablyai)
- 워크트리 3중 준비: **Shared Paths**(APFS clone 복사, 안 되면 symlink), `orca.yaml`의 `sharedDirectories`(node_modules·.cache symlink), `.worktreeinclude`(.env 등 복사). 생성은 백그라운드에서 진행 — [worktrees](https://orca.dev/docs/model/worktrees). 생성 후 hook — [hooks-memory](https://orca.dev/docs/agents/hooks-memory)
- 워크트리마다 브라우저(쿠키 가져오기, 장치 크기 에뮬레이션, 4시간 안 보면 메모리 절약) — [browser](https://orca.dev/docs/browser/overview). Design Mode: 요소 클릭→DOM·계산된 스타일·스크린샷, **메모 여러 개를 모아 전송, 화면에 그리기, 저장된 미전송 메모** — [design-mode](https://orca.dev/docs/browser/design-mode)
- **Annotate AI Diff**: 줄 코멘트가 편집을 따라 이동, 한 번에 묶어 원하는 에이전트(또는 새 에이전트)에 전송 — [문서](https://orca.dev/docs/review/annotate-ai-diff)
- GitHub: auto-merge, **stacked PR 생성·지도·stack 단위 병합**, 실패한 Actions 로그 인라인, GitHub Projects 칸반(끌어 놓으면 상태 기록), GitLab·Bitbucket·Jira·Linear — [github](https://orca.dev/docs/review/github)
- **agent 작업 상태 메모**(worktree checkpoints): 에이전트가 CLI로 카드의 한 줄 상태와 todo/in-progress/in-review/completed를 갱신 — [문서](https://orca.dev/docs/cli/worktree-checkpoints)
- **Agent hibernation**(실험, 기본 꺼짐): 끝난 유휴 에이전트를 멈춰 메모리를 돌려주고 다시 열면 `--resume`으로 재개 — [문서](https://orca.dev/docs/agents/hibernation)
- **계정 hot-swap**: 상태 막대에서 Codex·Claude 계정 전환 — [문서](https://orca.dev/docs/agents/codex-hot-swap). 사용량 팝오버(한도가 빠듯한 순) + 추정 비용 — [문서](https://orca.dev/docs/agents/usage-tracking)
- Session History: 디스크의 CLI 대화를 훑어 제목·브랜치·본문 검색 후 재개, `orca search` — [문서](https://orca.dev/docs/agents/session-history). 에이전트 활동 피드/Inbox — [activity](https://orca.dev/docs/activity)
- Automations: cron/RRULE, **`--precheck`(셸 조건이 실패하면 실행을 건너뜀)**, 놓친 실행 유예 시간, 세션 재사용, 실행별 모델 인자 — [문서](https://orca.dev/docs/cli/automations)
- Orchestration: Run·Task·Dispatch·감독 worker·decision gate(CLI, 실험), 중첩 worker 깊이 기본 4 — [문서](https://orca.dev/docs/cli/orchestration). 같은 과제를 세 에이전트에 시키고 승자 선택 — [recipe](https://orca.dev/docs/recipes/parallel-agents)
- [2026-11-30] Activity inbox(실험) / [11-24] 한도·크래시·재시작 뒤 이어가기 / [11-19] Chrome 확장 사이드 패널 / [11-17] inline git blame, 삭제된 작업 공간의 대화 정리 / [11-14] 서브에이전트 전용 보기, 작업 공간 자동 정리 규칙 / [11-09] Git Graph, 답변에서 fork, `/btw` / [11-05] turn별 변경 파일·패치 인라인, 브라우저 비밀번호 관리자 / [11-02] "입력 필요"와 "완료" 알림 분리, 충돌 해결을 휴대폰에서 / [10-30] 플러그인, 백그라운드 computer use / [10-29] Chrome 확장 — [Orca changelog](https://orca.dev/changelog) (이 페이지는 10월 말까지만 펼쳐 보여 그 이전 날짜는 확인하지 못함)

#### Paradev (구 Superset)
- `setup`/`teardown`/`run` 스크립트(저장소 또는 기기별 재정의), "setup이 끝난 뒤 에이전트 시작" 옵션 — [문서](https://docs.paradev.com/setup-teardown-scripts.md). 포트는 **배정하지 않고 감지**: 작업 공간별 열린 포트 목록, 클릭해 종료, `ports.json` 이름표, 터미널로 이동 — [ports](https://docs.paradev.com/ports.md)
- 세션: 터미널이 죽으면 자동 재개, **Fork session**, **Continue with another agent**(최근 맥락을 넘겨 다른 에이전트로) — [agent-sessions](https://docs.paradev.com/agent-sessions.md)
- Usage: 계정별 공식 한도(5분 갱신), 로컬 로그로 비용 추정(7/30/90일), 기기 자원, 다중 계정(설정·대화 기록 공유) — [usage](https://docs.paradev.com/usage.md)
- 전 저장소 PR 목록·리뷰 필터·Summary/Code 탭, PR의 줄을 골라 에이전트에 전송(GitHub 게시는 선택) — [pull-requests](https://docs.paradev.com/pull-requests.md), [diff-viewer](https://docs.paradev.com/diff-viewer.md)
- Race agents 레시피(같은 프롬프트 3개, 승자 병합) — [문서](https://docs.paradev.com/recipes/race-agents.md). Orchestration 스킬 — [문서](https://docs.paradev.com/orchestration.md). 이벤트 자동화: GitHub·Slack·Linear·Sentry·Notion·Teams·webhook — [llms.txt](https://docs.paradev.com/llms.txt)
- [2026-11-22] Android 앱, 새 레이아웃 기본, 한도 링 / [11-15] stacked PR·**merge queue**, 대화↔CLI로 fork / [11-08] 브라우저 Chrome 확장, chat UI 실험 해제 / [10-18] **시뮬레이터·에뮬레이터 창**, PR 활동 타임라인 / [10-11] PR 화면 개편, 추적기 통합 Tasks / [09-20] Pages(에이전트가 만든 문서·보고서 공유) / [09-13] 사이드바에 서브에이전트 / [09-06] **이미지·영상·PDF diff** / [08-30] 세션 핸드오프·fork / [08-23] 브라우저 design mode, 다중 창, 세션 자동 재개, 다중 계정 사용량 / [08-16] triage용 작업 공간 화면 / [08-02] 오케스트레이션 스킬 — [changelog](https://paradev.com/changelog)
- Conductor·Orca·T3 Code에서 옮겨 오는 마이그레이션 문서를 둠 — [llms.txt](https://docs.paradev.com/llms.txt)

#### Cursor / Grok Build
- `.cursor/worktrees.json` setup 명령, `$ROOT_WORKTREE_PATH`로 .env 복사, 자동 정리. `/worktree`, `/apply-worktree`, **`/best-of-n sonnet,opus,composer …`**(모델마다 워크트리) — [worktrees](https://cursor.com/docs/configuration/worktrees.md)
- Design Mode: 요소·영역·글자에 메모, Shift로 다중 선택, 화살표로 부모/자식 이동, 메모마다 스크린샷 — [문서](https://docs.grok.com/build/agents-window/agent/design-mode.md). [2026-06-05] 다중 선택·음성 입력 — [changelog](https://cursor.com/changelog)
- 브라우저 도구: 콘솔·네트워크 로그를 파일로 저장해 grep — [문서](https://docs.grok.com/build/agents-window/agent/tools/browser.md)
- **Debug Mode**: 가설 수립→로그 삽입→사용자가 재현→로그 분석→최소 수정→검증 후 로그 제거 — [문서](https://cursor.com/docs/agent/debug-mode.md)
- Agent Review: 커밋마다 자동 또는 `/agent-review`, 로컬 전체 변경을 main과 비교 — [문서](https://docs.grok.com/build/agents-window/agent/agent-review.md)
- Plan Mode: 되묻기→조사→편집 가능한 계획, "Save to workspace" — [문서](https://docs.grok.com/build/agents-window/agent/plan-mode.md)
- 클라우드 에이전트: 스크린샷·**영상**·로그를 artifact로 PR에 첨부, 원격 데스크톱 조작 인계 — [capabilities](https://docs.grok.com/build/agents-window/cloud-agent/capabilities.md)
- Bugbot: 기존 PR 댓글을 맥락으로 중복 제안 방지, `linguist-generated` 제외, 큰 PR은 건너뛰고 분할 요청 — [문서](https://cursor.com/docs/bugbot.md). [2026-06-10] **push 전 `/review`, 같은 diff면 PR에서 재검토 생략**, 새 변경만 검토 — [changelog p.5](https://cursor.com/changelog/page/5)
- [2026-11-06] 음성 통화 / [11-05] 라이브 앱 배포 / [10-06] 로컬 에이전트 원격 제어 기본 켜짐 + 잠자기 방지 / [09-23] **Rollouts**(PR마다 위험·확인 신호를 담은 감시 계획 → 배포 뒤 환경별 정상/회귀/판단 불가), Security Review / [09-10] **Projects**(코디네이터는 코딩하지 않고 위임, 파일로 공유 맥락, Slack·일정·PR 구독) / [08-19] Subscriptions(만든 PR을 자동 구독해 CI·봇 댓글 처리), `/goal`, 도구 호출 뒤에 끼어드는 steering, 스킬을 custom mode로 고정 / [07-29] iPad·Inbox / [07-22] Router(Intelligence/Balance/Cost) / [07-10] **Side chats**(지속되는 별도 대화, @멘션으로 본 대화에 가져옴), **대화 본문 검색 색인** / [06-29] iOS·Live Activities / [06-22] Customize 페이지 / [06-18] `/automate`·GitHub 트리거 5종 / [06-17] 로컬↔클라우드 핸드오프, `/babysit` / [06-04] 컨텍스트 사용 보고 canvas / [05-29] Auto-review 실행 모드 / [05-20] `/loop` — [cursor.com/changelog](https://cursor.com/changelog) p.1~7

#### OpenAI Codex (ChatGPT 데스크톱 앱)
- 워크트리(기본 detached HEAD) ↔ Local **Handoff**: 대화와 코드를 함께 옮김. 현재 브랜치의 미커밋 변경까지 포함해 시작 가능 — [worktrees](https://learn.chatgpt.com/docs/environments/git-worktrees.md)
- Local environment: setup 스크립트(OS별), 상단 막대의 아이콘 액션(서버·테스트 실행), `.codex`에 체크인 — [문서](https://learn.chatgpt.com/docs/environments/local-environment.md)
- diff에서 chunk 단위 stage/revert, 인라인 코멘트 — 같은 출처. Code Review: 나에게/팀에 요청된/내가 쓴 PR inbox, Viewed 표시, **Stack**, PR 채팅에서 "Walk me through", 전역 Review instructions(만화·시각화·PDF로 설명하게 하는 추천 지시까지) — [code-review](https://learn.chatgpt.com/docs/code-review.md)
- Auto-review(승인 요청을 별도 검토 에이전트가 판정, UI 이름 "Approve for me") — [문서](https://learn.chatgpt.com/docs/sandboxing/auto-review.md)
- [2026-11-17] 제목 메뉴에서 대화 fork(새 워크트리로도) / [11-10] **재시작·크래시 뒤 24시간 안에 활동한 대화 자동 재개**(10-31엔 Resume/Keep paused 선택) / [10-23] 워크트리 삭제 전 확인 / [10-09] **Composer predictions**(다음 메시지 제안, Tab 수락) / [09-22] 알림음 설정 / [09-11] Quick chat / [08-25] 이벤트 예약(Gmail·Slack·GitHub, 웹·모바일), WebMCP 사이트 도구 / [08-13] Computer History(opt-in) / [08-11] **Claude Code·Cursor 설정·최근 작업 가져오기와 자동 동기화** / [07-30] 다중 저장소 diff 한 화면 / [07-23] 음성으로 다른 스레드 시작·확인·조종, 다중 폴더 / [07-09] PR Chat, 앱 안 Markdown·코드 편집과 인라인 주석 / [06-25] Remote GA / [06-18] **Record & Replay**(시연→스킬), 로컬↔원격 스레드 핸드오프 / [06-11] Browser Developer mode(CDP: 성능·네트워크·콘솔) / [05-29] 과거 스레드의 본문·브랜치 검색 / [05-21] **Appshots**(다른 앱 창의 스크린샷+텍스트 전송), Goal mode — [changelog](https://learn.chatgpt.com/docs/changelog)

#### Google Antigravity — [changelog](https://antigravity.google/docs/changelog)
- [2026-11-27 v2.36] Auto 모드의 안전한 편집 자동 승인 확대 / [11-24] **재시작 뒤 진행 중 대화 자동 재개** / [11-23 v2.35] 무제한 대화 기록, **Conversation Management API**(에이전트가 대화 생성·목록·이름·핀·보관·태그·그룹) / [11-17 v2.33] SSH, GitHub PR 상태 pill·hover 카드·Overview PR 섹션, `/btw` 답을 본 대화에 삽입 / [11-13 v2.32] Dynamic Workflows(Python), 이전/다음 프롬프트로 이동 / [11-09 v2.31] `/swarm`(게시판을 통한 협업) / [11-03 v2.29] 음성, 원격 에이전트, Automations 개편, Jupyter 보기, **긴 대화의 장(chapter)별 AI 제목** / [10-27 v2.28] 내장 브라우저, 단어 단위 diff / [10-07] ⌘K로 대화 본문 검색, Automations / [09-22 v2.17] `/plan` 편집 가능한 계획 + **Plan Review Policy(항상/필요하다고 판단할 때/건너뜀)** / [09-02] 답변 인용, `/boost` / [08-24 v2.10] 내장 터미널, git stage·commit, **이미지 영역을 끌어 코멘트** / [08-20 v2.9] Remote Control

#### GitHub Copilot app
- 세션마다 워크트리 또는 현재 checkout 선택, 모드 Interactive/Plan/Autopilot과 도구 승인(Ask/Assisted/Approve all)을 **따로** 둠 — [agent-sessions](https://docs.github.com/en/copilot/how-tos/github-copilot-app/agent-sessions)
- **Agent Merge**: 세션이 PR을 읽고 막는 것(CI 실패·충돌·리뷰 댓글)을 고치고 조건이 되면 병합, 댓글마다 Fix, "Fix failing checks" — [문서](https://docs.github.com/en/copilot/how-tos/github-copilot-app/managing-issues-and-pull-requests)
- **My Work**(세션·이슈·PR·자동화를 한 화면), canvases(사람·에이전트가 함께 편집하는 표면) — [소개 글, 2026-06-02](https://github.blog/news-insights/product-news/github-copilot-app-the-agent-native-desktop-experience/)
- Projects(public preview): Overview를 **Needs input / Open…** 상태로 묶음, Library(자료·산출물) — [문서](https://docs.github.com/en/copilot/how-tos/github-copilot-app/working-with-projects)
- `/chronicle`(과거 세션 통찰), `/chronicle cost tips`(비싼 사용 패턴 찾기), Automations, computer use, browser use — [개요](https://docs.github.com/en/copilot/concepts/copilot-surfaces/github-copilot-app)
- [2026-11-16] 모바일 이어하기 QR, GHES GA, 대화 안에서 MCP 재로그인, Project 자동화 cron / [11-06] 컨텍스트 한도 오류에서 바로 압축·내역 보기, 병합·닫힌 PR의 세션 보관 / [10-09] 로컬 샌드박스 GA, 라이선스·저장소 계정 분리 / [10-01] computer use 프리뷰 / [08-28] Customize 탭 GA / [08-13] **에이전트 질문을 side chat에서 상의한 뒤 답하기** / [08-07] git 없이 `/rewind` — [11-16](https://github.blog/changelog/2026-11-16-github-copilot-weekly-releases-november-9/), [11-06](https://github.blog/changelog/2026-11-06-github-copilot-weekly-releases-november-2/), [10-09](https://github.blog/changelog/2026-10-09-github-copilot-weekly-releases-october-5/), [10-01](https://github.blog/changelog/2026-10-01-github-copilot-can-now-interact-with-desktop-apps), [08-28](https://github.blog/changelog/2026-08-28-github-copilot-weekly-releases-august-24/), [08-13](https://github.blog/changelog/2026-08-13-github-copilot-weekly-releases-august-10/), [08-07](https://github.blog/changelog/2026-08-07-github-copilot-weekly-releases-august-3/) (08-13 side chat 항목은 app 절, 08-07 `/rewind`는 CLI로 보이는 절에 있음; 10-01은 검색 결과 제목·요약으로만 확인)
- 참고(VS Code Agents window, 앱과는 별개): [11-16] Compare Models를 에이전트가 실행, Inbox 모드(보류·snooze) / [10-09] 세션 격자 배치, **워크트리 정리 화면(세션별 디스크 사용량)** — 위 11-16·10-09 링크

#### Factory (Droid)
- 앱의 Code Review: PR inbox(검색 저장 보기), **Walkthrough**, **Validation**(QA 보고서와 녹화), **Fix**(충돌·검사·댓글), **Auto-fix** — [문서](https://docs.factory.com/factory-app/code-review.md)
- **Code Walkthrough**: PR을 알파벳순이 아니라 "읽는 순서"(핵심 로직→테스트)로 나눠 설명, 제품 변화 전/후, 구조도, 설명되지 않은 줄은 **Unassigned changes**에 모음. 커밋마다 갱신 — [문서](https://docs.factory.com/automations/code-walkthroughs.md)
- **Automated QA**: `/install-qa`가 저장소를 분석·질문해 QA 스킬을 만들고 `/qa`가 diff에 해당하는 흐름만 실행, 시각 증거 — [문서](https://docs.factory.com/automations/automated-qa.md). [2026-08-07] 영상 증거 — [release notes](https://docs.factory.com/changelog/release-notes.md)
- **Agent Readiness**: 저장소가 에이전트 작업에 준비됐는지 점수화(`/readiness-report`)와 자동 보완(`/readiness-fix`) — [문서](https://docs.factory.com/agent-readiness/overview.md)
- Missions: 계획→milestone마다 검증 worker가 실행 중인 앱을 써 봄 — [문서](https://docs.factory.com/missions/planning.md). AutoWiki(저장소 위키 자동 생성·push마다 갱신) — [llms.txt](https://docs.factory.com/llms.txt)
- [2026-10-20] Chrome 쿠키 가져오기 / [10-15] 답변 강조→Side Chat / [10-13] design mode 코멘트 묶음 전송 / [09-19] 사이드바에서 fork / [09-17] **채팅으로 앱 설정 변경 제안** / [06-22] 대화+파일 되감기 — [release notes](https://docs.factory.com/changelog/release-notes.md)

#### Devin Desktop / Devin
- [2026-11-25] 내장 브라우저(요소·영역 선택), 코드 블록 **Insert in terminal** / [11-17 v3.13.4] ACC 탭, **로컬 세션이 백그라운드 프로세스에서 돌아 앱을 닫아도 계속**, 같은 세션을 여러 클라이언트에서 / [10-23 v3.11] 세션 최대 8개 나란히, Changes의 **"Since last seen"**(마지막으로 본 뒤의 변경만), 자식 세션 / [07-29 v3.6.21] 승인 카드의 **명령을 직접 고치거나 말로 고쳐 달라고 한 뒤 승인**, Duplicate session, 네이티브 알림, Codemaps 탭, 워크트리 Merge 버튼 — [changelog](https://docs.devin.ai/desktop/changelog)
- **Devin Review**: 관련 변경을 묶어 설명하는 **Guide view**, 이동한 코드는 이동으로 표시, 줄 수에서 테스트·생성 코드 제외(**Relevant/Both/Full**), 지적 상태(Needs your attention / Devin is fixing / Invalidated), 새 push 때 지난 지적을 이어받아 고쳐졌는지 확인, PR 목록 키보드(`a` 승인 후 다음, `m` 병합), PR별 자동 리뷰 비용 한도, `REVIEW.md`, Custom reviewers·Autoapprover(Beta) — [문서](https://docs.devin.ai/work-with-devin/devin-review.md)
- [2026-11-19] Devin Bots(정체성·기억·권한을 가진 상시 봇) / [11-12] Review 화면 개편 — [2026 release notes](https://docs.devin.ai/release-notes/2026.md)

#### Intent / Augment Cosmos
- Intent: 작업마다 작업 공간, 조정 에이전트가 spec을 쓰고 위임, **verifier가 Definition of Done에 대조**(제품 페이지 데모 문구), 파일·상태 변화를 감시해 다음 작업 시작, 여러 기기·모바일 — [intentapp.dev](https://intentapp.dev/) (날짜 없는 마케팅 페이지)
- Cosmos **Risk Analyzer**: PR마다 위험을 판정해 저위험은 짧은 근거와 함께 자동 승인, 고위험은 "사람이 볼 것"(구조·보안·배포·테스트·제품 동작)을 적어 넘김, 항상 사람이 볼 경로 지정 — [문서](https://docs.augmentcode.com/cosmos/experts-risk-analyzer.md)
- Cosmos **Verifier**: 실행 중인 앱에서 변경을 써 보고 "관찰한 것 / 관찰하지 못한 것 / 근거" 보고 — [문서](https://docs.augmentcode.com/cosmos/experts-verifier.md)
- Cosmos **Code Review Memory**: 병합된 PR의 사람 댓글·지적에 대한 반응을 모아(capture→curate→load) 다음 리뷰의 오탐을 줄임 — [문서](https://docs.augmentcode.com/cosmos/experts-code-review-memory.md)

#### Kiro
- Specs: 요구사항→설계→작업 목록(요구사항 먼저/설계 먼저), Bugfix Spec, Quick Spec, 요구사항 모순 분석, 속성 기반 테스트 — [llms.txt](https://kiro.dev/llms.txt), [Feature Specs](https://kiro.dev/docs/specs/feature-specs.md)
- Workflows(백그라운드 다단계 레시피), checkpoints·fork, Agent Artifacts, **Markdown Review**(렌더된 문서의 문단에 코멘트를 달아 한 번에 전송), 로컬 샌드박스, Tangent — [llms.txt](https://kiro.dev/llms.txt)
- [2026-11-30] 기기 간 기억 동기화 / [11-20] SSH·Dev Container·클라우드 세션 / [11-16] 대화 fork / [11-10] "Approve for Me" — [IDE changelog](https://kiro.dev/changelog/ide/). [11-19] Crew의 Conductor Mode 전체 공개, 어디서나 답하기 — [changelog p.2](https://kiro.dev/changelog/page/2/)

#### Zed
- Threads Sidebar(프로젝트별, Terminal Thread 포함), 기록에서 복원하면 **지워진 워크트리까지 복원**(보관 시 git 상태 저장 후 디스크에서 제거), `create_worktree` task hook, 외부 에이전트 스레드 가져오기 — [parallel-agents](https://zed.dev/docs/ai/parallel-agents)
- **디버거**(DAP) — [문서](https://zed.dev/docs/debugger.md). **Edit Prediction**(Tab 완성) — [문서](https://zed.dev/docs/ai/edit-prediction.md). hunk 단위 keep/reject 리뷰 — [agent-panel](https://zed.dev/docs/ai/agent-panel.md)
- 최근 릴리스: 1.30.2(스레드 전환기 키보드, 커밋 메시지 모델 선택), 1.22.0(서브에이전트별 모델), 1.8.2(에이전트 명령의 호스트별 네트워크 허용) — [releases](https://zed.dev/releases/stable) (릴리스 페이지에서 날짜를 뽑지 못함)

#### Warp
- Code Review 패널: diff 직접 편집·hunk 되돌리기·diff를 맥락으로 첨부·인라인 코멘트 — [문서](https://docs.warp.dev/code/code-review/)
- Computer Use **녹화**: 앱을 띄워 조작하고 잘라낸 주석 영상을 증거로, PR 설명에 스크린샷(최대 10장)·영상 자동 첨부(클라우드 에이전트) — [artifacts-in-prs](https://docs.warp.dev/agents/capabilities/computer-use/artifacts-in-prs/), [recordings](https://docs.warp.dev/agents/capabilities/computer-use/testing-and-recordings/)
- Agent Memory(research preview): Warp·Claude Code·Codex가 공유하는 기억, 비동기라 토큰 소모 없음 — [문서](https://docs.warp.dev/agents/agent-memory/). 알림을 Complete/Request/Error로 구분 — [문서](https://docs.warp.dev/agents/capabilities/agent-notifications/)
- 2026-10~11월 changelog는 대부분 Factories/Oz 클라우드 안정화 — [changelog 2026](https://docs.warp.dev/changelog/2026/)

#### cmux — [CHANGELOG](https://github.com/manaflow-ai/cmux/blob/main/CHANGELOG.md)
- [2026-10-05 v0.65.0] **세션을 SSH 기기와 로컬 사이로 이동**(대화·기억·git 작업 트리째), 열린 터미널 scrollback 전체 검색, 규칙 기반 자동화 화면
- [2026-09-14 v0.64.23] **macOS 알림 배너에서 바로 답장**(질문은 선택지마다 버튼, 계획은 Revise…), Vault(세션 검색 `agent:` `repo:` `before:` 연산자, checkpoint에서 fork), 자동화 규칙 엔진(notify/run/webhook, 속도 제한, dry-run), **서브에이전트 완료 알림만 끄기**
- [2026-07-14 v0.64.18] 저장된 레이아웃, 대화 fork, 메모리 압박 대응

#### Nimbalyst
- WYSIWYG·목업·Mermaid·Excalidraw를 에이전트와 같이 편집하고 **렌더된 문서에서 red/green 승인**, 세션 칸반, 추적기, 세션↔파일 연결, iOS 앱 — [README](https://github.com/nimbalyst/nimbalyst)
- Workstreams(같은 작업의 세션을 자동으로 묶고 편집 파일을 합쳐 보여 줌) — [문서](https://nimbalyst.com/docs/session-management/workstreams.md). PR 모드(리뷰→워크트리로 열기) — [문서](https://nimbalyst.com/docs/developer-features/pull-request-reviews.md). Automations는 **Markdown 파일**(frontmatter가 일정, 처음엔 꺼진 상태로 생성) — [문서](https://nimbalyst.com/docs/session-management/automations.md)
- **Capture Decisions**: 세션 끝에 결정(누가·언제·버린 대안)과 열린 질문을 위키에 기록 — [문서](https://nimbalyst.com/docs/wiki/capture-decisions.md). Super Loops(완료까지 반복) — [문서](https://nimbalyst.com/docs/developer-features/agent-teams-and-super-loops.md)
- 주요 날짜: [11-09] 받아쓰기 / [10-23] 컨텍스트 막대, 워크트리를 가로지르는 커밋 / [10-09] Wiki·세션 트리 / [09-07] Project Graph / [09-03] 메뉴 막대 세션 현황 / [07-23] 토큰 소비, PR 리뷰 세션 / [07-01] 음성 — [release archive](https://nimbalyst.com/docs/getting-started/release-announcements.md)

#### Sculptor (Imbue)
- 기본 git worktree(초기 컨테이너 방식이 아님), 작업 공간 안 다중 에이전트, Create PR 버튼·상태, 스킬 묶음(`/sculptor-workflow:fix-bug`는 재현 인터뷰→실패 테스트→수정) — [README](https://github.com/imbue-ai/sculptor), [workspaces](https://github.com/imbue-ai/sculptor/blob/HEAD/docs/help/workspaces.md). 스스로 "experimental research preview"라 밝힘. v0.50.0은 11월 중순([releases](https://github.com/imbue-ai/sculptor/releases))

### Inferences
- 로컬 macOS + Claude Code라는 조건에서 직접 비교 대상은 Conductor, Orca, Paradev, Claude Code desktop, Codex 앱, cmux다. Warp·Factory·Devin·Cursor의 최근 발전은 클라우드 VM이 전제인 것이 많아 그대로 옮기기 어렵지만, **PR 안내문(walkthrough), 검증 증거, 위험도 분류, "since last seen"**은 로컬에서도 성립하는 아이디어다.
- Conductor·Orca·Paradev·Codex 모두 "다른 제품에서 가져오기"를 만들었다. 개인용 앱에서 이에 해당하는 것은 터미널 `claude` 세션 가져오기/이어하기다.

### Gaps
- Vibe Kanban 종료 공지 날짜, Zed 릴리스별 날짜, Orca의 10월 중순 이전 changelog, Intent 업데이트 내역은 확인하지 못함.
- Claude Code desktop은 **날짜가 있는 앱 changelog를 찾지 못함**. 문서는 날짜가 없고 CLI changelog만 날짜가 있음.
- Factory 워크트리의 setup 스크립트 상세, Kiro의 워크트리 지원, Sculptor의 CI/MR babysitting, Copilot app의 워크트리 setup 스크립트는 확인하지 못함.

## 2. 축별 정리: 매일의 에이전트 작업을 낫게 하는 기능

### Takeaway
제품 간 차이는 "기능 유무"보다 **묶음 전송, 이어받기, 놓친 것 요약, 증거** 같은 마감에서 난다. 아래는 축별로 가장 쓸모 있는 구현과 고유한 것을 뽑은 것이다(출처는 같은 줄에 표기).

### Cited Findings

- **워크트리 준비/실행/정리**: gitignore 파일 복사 `.worktreeinclude`([Claude Code](https://code.claude.com/docs/en/worktrees.md), [Orca](https://orca.dev/docs/model/worktrees)), Files to copy([Conductor](https://www.conductor.build/docs/configure-your-project)), `$ROOT_WORKTREE_PATH`([Cursor](https://cursor.com/docs/configuration/worktrees.md)). 무거운 폴더는 APFS clone/symlink([Orca](https://orca.dev/docs/model/worktrees)). run 스크립트 여러 개([Conductor 06-26](https://www.conductor.build/changelog/page/5)). archive/teardown 스크립트([Conductor](https://www.conductor.build/docs/configure-your-project), [Paradev](https://docs.paradev.com/setup-teardown-scripts.md), [Orca 11-12](https://orca.dev/changelog))
- **포트**: 작업 공간별 범위 배정([Conductor](https://www.conductor.build/docs/configure-your-project)) / 충돌 시 빈 포트([Claude Code desktop](https://code.claude.com/docs/en/desktop.md#port-conflicts)) / 배정 없이 감지·이름표·종료([Paradev](https://docs.paradev.com/ports.md)) / 워크트리 대신 루트로 동기화해 실행(Spotlight, [Conductor](https://www.conductor.build/docs/concepts/testing))
- **브라우저·요소 선택**: 요소 선택을 여러 개 모아 전송([Orca](https://orca.dev/docs/browser/design-mode), [Factory 10-13](https://docs.factory.com/changelog/release-notes.md), [Cursor](https://docs.grok.com/build/agents-window/agent/design-mode.md)), 화면에 그리기·미전송 메모 보존(Orca), 장치 크기([Orca](https://orca.dev/docs/browser/overview), [Devin Desktop 10-23](https://docs.devin.ai/desktop/changelog)), CDP 개발자 모드([Codex 06-11](https://learn.chatgpt.com/docs/changelog)), Chrome 확장([Orca 10-29](https://orca.dev/changelog), [Paradev 11-08](https://paradev.com/changelog)), 시뮬레이터 창([Claude Code](https://code.claude.com/docs/en/desktop-ios-simulator.md), [Paradev 10-18](https://paradev.com/changelog))
- **시각 검증·증거**: 편집마다 자동 검증([Claude Code desktop autoVerify](https://code.claude.com/docs/en/desktop.md#auto-verify-changes)), 영상·스크린샷을 PR에 첨부([Cursor cloud](https://docs.grok.com/build/agents-window/cloud-agent/capabilities.md), [Warp](https://docs.warp.dev/agents/capabilities/computer-use/artifacts-in-prs/)), diff에 해당하는 QA 흐름만 실행([Factory](https://docs.factory.com/automations/automated-qa.md)), "관찰하지 못한 것"까지 보고([Cosmos Verifier](https://docs.augmentcode.com/cosmos/experts-verifier.md))
- **diff 코멘트**: 일괄 전송([Claude Code](https://code.claude.com/docs/en/desktop.md), [Orca](https://orca.dev/docs/review/annotate-ai-diff)), 편집을 따라 이동하는 코멘트(Orca), diff에서 바로 편집([Conductor 09-02](https://www.conductor.build/changelog/page/3), [Warp](https://docs.warp.dev/code/code-review/)), chunk stage/revert([Codex](https://learn.chatgpt.com/docs/environments/local-environment.md)), "Since last seen"([Devin Desktop](https://docs.devin.ai/desktop/changelog)), 이미지·영상·PDF diff([Paradev 09-06](https://paradev.com/changelog)), 렌더된 Markdown 문단 코멘트([Kiro](https://kiro.dev/llms.txt)), 이미지 영역 코멘트([Antigravity 08-24](https://antigravity.google/docs/changelog)), **대화 답변·artifact 요소에 코멘트**([Conductor 11-19·11-24](https://www.conductor.build/changelog))
- **읽는 순서를 잡아 주는 리뷰**: Code Walkthrough([Factory](https://docs.factory.com/automations/code-walkthroughs.md)), Guide view + Relevant 줄 수([Devin Review](https://docs.devin.ai/work-with-devin/devin-review.md)), "Walk me through"·설명 형식 지시([Codex](https://learn.chatgpt.com/docs/code-review.md)), 지적을 diff에서 순회([Claude Code](https://code.claude.com/docs/en/desktop.md))
- **best-of-n**: 명령 하나([Cursor `/best-of-n`](https://cursor.com/docs/configuration/worktrees.md)), 절차 문서([Orca](https://orca.dev/docs/recipes/parallel-agents), [Paradev](https://docs.paradev.com/recipes/race-agents.md)). VS Code는 에이전트가 모델 비교를 실행([11-16, 실험](https://github.blog/changelog/2026-11-16-github-copilot-weekly-releases-november-9/))
- **예약·이벤트 자동화**: `--precheck`로 헛실행 방지([Orca](https://orca.dev/docs/cli/automations)), 라벨·작성자·기준 브랜치 필터([Conductor 09-18](https://www.conductor.build/changelog/page/3)), 자연어로 생성([Cursor `/automate`](https://cursor.com/changelog/page/5)), Markdown 파일([Nimbalyst](https://nimbalyst.com/docs/session-management/automations.md)), "main보다 뒤처지면 자동 rebase"([JetBrains Air](https://www.jetbrains.com/air/))
- **이슈 가져오기**: Conductor·Orca·Paradev·Copilot app·Cursor(Jira/Linear, 클라우드)·Nimbalyst(자체 추적기) — 1절 각 출처. 양방향 칸반(끌어 놓으면 GitHub Projects 상태 기록)은 [Orca](https://orca.dev/docs/review/github)
- **CI 수정·PR 댓글**: Auto-fix([Claude Code](https://code.claude.com/docs/en/desktop.md)), Agent Merge([Copilot](https://docs.github.com/en/copilot/how-tos/github-copilot-app/managing-issues-and-pull-requests)), Subscriptions([Cursor 08-19](https://cursor.com/changelog/page/3)), Fix/Auto-fix([Factory](https://docs.factory.com/factory-app/code-review.md)), Auto-Fix([Devin](https://docs.devin.ai/work-with-devin/devin-review.md)), 실패 로그 인라인([Orca](https://orca.dev/docs/review/github)), merge queue·stack([Paradev 11-15](https://paradev.com/changelog), Orca, [Conductor 08-10](https://www.conductor.build/changelog/page/4))
- **병합 위험 판단**: Risk Analyzer([Cosmos](https://docs.augmentcode.com/cosmos/experts-risk-analyzer.md)), 경로·사실·분류기 정책([Claude Approvals](https://code.claude.com/docs/en/approvals-classifiers.md)), Autoapprover(Beta, [Devin](https://docs.devin.ai/work-with-devin/devin-review.md)), todo 미완료 시 병합 억제([Conductor](https://www.conductor.build/docs/reference/checks)), 병합 뒤 배포 감시([Cursor Rollouts 09-23](https://cursor.com/changelog/page/2))
- **원격·알림**: 휴대폰에서 로컬 세션 제어(Claude Code, Conductor 10-23, Cursor 06-29·10-06, Codex 06-25, Antigravity 08-20, Orca, Paradev, Nimbalyst, cmux — 1절 출처). 배너에서 바로 답장([cmux 09-14](https://github.com/manaflow-ai/cmux/blob/main/CHANGELOG.md)). 입력 필요/완료 알림 분리([Orca 11-02](https://orca.dev/changelog), [Warp](https://docs.warp.dev/agents/capabilities/agent-notifications/)). 완료음 사용자 지정([Codex 09-22](https://learn.chatgpt.com/docs/changelog), [Conductor 11-04](https://www.conductor.build/changelog/page/2)). 연결 중 잠자기 방지(Conductor·Cursor)
- **놓친 것 따라잡기**: Activity inbox([Orca](https://orca.dev/docs/activity)), My Work([Copilot](https://github.blog/news-insights/product-news/github-copilot-app-the-agent-native-desktop-experience/)), Inbox([Cursor 07-29](https://cursor.com/changelog/page/3)), 다음 주의 필요 작업 공간으로 이동하는 단축키([Conductor 08-27](https://www.conductor.build/changelog/page/3)), 에이전트가 쓰는 한 줄 상태([Orca](https://orca.dev/docs/cli/worktree-checkpoints)), 긴 대화의 장 제목([Antigravity 11-03](https://antigravity.google/docs/changelog))
- **세션 검색·fork·핸드오프·재개**: 본문 검색([Cursor 07-10](https://cursor.com/changelog/page/4), [Codex 05-29](https://learn.chatgpt.com/docs/changelog), [Antigravity 10-07](https://antigravity.google/docs/changelog), [Orca](https://orca.dev/docs/agents/session-history)). **한도 초기화 뒤 자동 재개**([Conductor 11-23](https://www.conductor.build/changelog), [Orca 11-22](https://orca.dev/changelog)). 재시작 뒤 자동 재개([Codex 11-10](https://learn.chatgpt.com/docs/changelog), [Antigravity 11-24](https://antigravity.google/docs/changelog), [Paradev](https://docs.paradev.com/agent-sessions.md)). 앱을 닫아도 계속([Devin Desktop 11-17](https://docs.devin.ai/desktop/changelog)). 워크트리↔로컬 핸드오프([Codex](https://learn.chatgpt.com/docs/environments/git-worktrees.md)). 기기 간 이동([cmux 10-05](https://github.com/manaflow-ai/cmux/blob/main/CHANGELOG.md))
- **checkpoint**: 대화만/파일도 선택 + 바뀔 파일 수 표시([Conductor 08-27](https://www.conductor.build/changelog/page/3)), 대화+파일([Factory 06-22](https://docs.factory.com/changelog/release-notes.md)), 보관 시 git 상태 저장 후 복원([Zed](https://zed.dev/docs/ai/parallel-agents))
- **spec/plan**: 3단계 spec([Kiro](https://kiro.dev/docs/specs/feature-specs.md)), 계획 검토 정책 3단([Antigravity 09-22](https://antigravity.google/docs/changelog)), milestone별 검증([Factory Missions](https://docs.factory.com/missions/planning.md)), verifier + Definition of Done([Intent](https://intentapp.dev/))
- **기억·규칙 학습**: auto memory([Claude Code](https://code.claude.com/docs/en/memory.md)), 리뷰 피드백 학습([Cosmos](https://docs.augmentcode.com/cosmos/experts-code-review-memory.md)), 결정 기록([Nimbalyst](https://nimbalyst.com/docs/wiki/capture-decisions.md)), 도구 간 공유([Warp, preview](https://docs.warp.dev/agents/agent-memory/)), 기기 간 동기화([Kiro 11-30](https://kiro.dev/changelog/ide/)), 시연→스킬([Codex Record & Replay 06-18](https://learn.chatgpt.com/docs/changelog))
- **오케스트레이션**: 에이전트가 세션/작업 공간을 시작·관리([Conductor 11-16](https://www.conductor.build/changelog), [Claude Code](https://code.claude.com/docs/en/desktop.md), [Antigravity 11-23](https://antigravity.google/docs/changelog), [Orca](https://orca.dev/docs/cli/orchestration), [Paradev](https://docs.paradev.com/orchestration.md)). 코디네이터형 Projects([Cursor](https://docs.grok.com/build/agents-window/agent/projects.md), [Claude](https://code.claude.com/docs/en/claude-projects.md), [Copilot](https://docs.github.com/en/copilot/how-tos/github-copilot-app/working-with-projects))
- **사용량·비용**: 공식 한도 + 로컬 로그 비용([Paradev](https://docs.paradev.com/usage.md), [Orca](https://orca.dev/docs/agents/usage-tracking)), 모델·작업 공간별([Conductor 11-20](https://www.conductor.build/changelog)), 비싼 패턴 조언([Copilot `/chronicle cost tips`](https://docs.github.com/en/copilot/concepts/copilot-surfaces/github-copilot-app)). Claude Code CLI: `/usage`에 Loops 내역([08-25 2.1.243]), 최대 effort·workflow·상시 컨텍스트·큰 도구 결과 경고([10-14 2.1.299]), **`/skill-doctor`(안 쓰는 스킬과 컨텍스트 비용, [09-04 2.1.261])** — [CC changelog](https://code.claude.com/docs/en/changelog.md)
- **다중 계정**: [Orca](https://orca.dev/docs/agents/codex-hot-swap), [Paradev](https://docs.paradev.com/usage.md), JetBrains Air는 세션 도중 구독 전환([Air](https://www.jetbrains.com/air/))
- **샌드박스·승인**: 분류기 기반 자동 승인은 Claude Code auto mode, Cursor Auto-review, Codex "Approve for me", Copilot Assisted, Antigravity Auto, Kiro "Approve for Me"(1절 출처). 승인 카드에서 명령 편집([Devin Desktop](https://docs.devin.ai/desktop/changelog)). 로컬 샌드박스 GA([Copilot 10-09](https://github.blog/changelog/2026-10-09-github-copilot-weekly-releases-october-5/))
- **MCP·스킬·플러그인 관리 화면**: [Cursor Customize 06-22](https://cursor.com/changelog/page/5), [Copilot Customize GA 08-28](https://github.blog/changelog/2026-08-28-github-copilot-weekly-releases-august-24/), [Paradev 플러그인 10-25](https://paradev.com/changelog), Antigravity Customizations([changelog](https://antigravity.google/docs/changelog)), 대화 안에서 MCP 재로그인([Copilot 11-16](https://github.blog/changelog/2026-11-16-github-copilot-weekly-releases-november-9/)), 공유 스킬 설치·업데이트([Orca 10-27](https://orca.dev/changelog))
- **디버거·테스트**: 실제 디버거는 [Zed](https://zed.dev/docs/debugger.md)(IDE 계열). 에이전트식은 [Cursor Debug Mode](https://cursor.com/docs/agent/debug-mode.md). 별도 테스트 러너 UI는 본 조사 범위의 병렬 에이전트 앱에서 찾지 못했고, 대부분 run 액션/터미널로 처리([Conductor](https://www.conductor.build/docs/concepts/testing), [Codex](https://learn.chatgpt.com/docs/environments/local-environment.md))
- **인라인 편집·완성**: Edit Prediction([Zed](https://zed.dev/docs/ai/edit-prediction.md)), Cmd+I Command([Devin Desktop](https://docs.devin.ai/desktop/changelog)). Augment는 2026-03-31에 Next Edit·Completions를 일부 요금제에서 종료([공지, 검색 결과로만 확인](https://www.augmentcode.com/changelog/planned-march-31-sunset-for-next-edit-and-completions)). 대신 **다음 프롬프트 예측**이 등장([Codex 10-09](https://learn.chatgpt.com/docs/changelog), [Claude Code desktop "Accept a suggested prompt"](https://code.claude.com/docs/en/desktop.md))
- **side chat**: [Cursor 07-10](https://cursor.com/changelog/page/4)(지속·@멘션), [Claude Code](https://code.claude.com/docs/en/desktop.md), Codex iOS(저장 [11-18](https://learn.chatgpt.com/docs/changelog)), [Factory](https://docs.factory.com/changelog/release-notes.md), [Antigravity](https://antigravity.google/docs/changelog)(본 대화에 삽입), [Orca 11-09](https://orca.dev/changelog), [Copilot 08-13](https://github.blog/changelog/2026-08-13-github-copilot-weekly-releases-august-10/)

### Inferences
- 병렬 에이전트 전용 앱(Conductor·Orca·Paradev·Codex·Copilot app)은 조사한 범위에서 디버거·테스트 러너·인라인 완성에 투자하지 않았다. 이 셋은 IDE 계열의 몫이라 개인용 ADE에서 우선순위가 낮다고 볼 근거가 된다.
- 고유하거나 1~2개 제품에만 있으면서 로컬 Claude Code 앱에 옮길 만한 것: Spotlight testing(Conductor), `--precheck`(Orca), 에이전트가 쓰는 한 줄 상태(Orca), Since last seen(Devin), Walkthrough의 "Unassigned changes"(Factory), Debug Mode(Cursor), 승인 카드의 명령 편집(Devin), 배너 답장(cmux), 리뷰 기억(Cosmos), 결정 기록(Nimbalyst), 되감기 전 바뀔 파일 수(Conductor), 채팅으로 앱 설정 변경(Factory·Conductor).

### Gaps
- best-of-n의 **결과 비교 화면**(diff를 나란히 놓고 고르는 UI)은 Cursor·Orca·Paradev 문서에서 상세를 찾지 못함. 문서상으로는 사람이 diff를 차례로 보는 절차가 대부분.
- Conductor의 내장 브라우저 요소 선택, Zed·Sculptor의 원격 제어는 확인하지 못함(없다는 뜻은 아님).

## 3. 최근 6개월(2026년 6~11월)에 새로 나오거나 바뀐 것

### Takeaway
6~8월은 **원격·모바일, side chat, 본문 검색, PR 화면**, 9~10월은 **내장 브라우저 성숙, 이벤트 자동화, 계획 검토, 코디네이터형 Projects**, 11월은 **에이전트의 앱 조작, 자동 재개, 비용 화면, stack/merge queue, artifact 코멘트, 음성**에 몰렸다.

### Cited Findings
| 시기 | 변화 | 출처 |
| --- | --- | --- |
| 06-04 | Conductor 내장 브라우저(실험), 저장소 설정 파일 | [p.6](https://www.conductor.build/changelog/page/6) |
| 06-05 | Cursor Design Mode 다중 선택·음성 | [changelog p.6](https://cursor.com/changelog/page/6) |
| 06-10 | Bugbot push 전 `/review`, 같은 diff 중복 검토 생략 | [p.5](https://cursor.com/changelog/page/5) |
| 06-11 | Codex 브라우저 Developer mode(CDP) | [changelog](https://learn.chatgpt.com/docs/changelog) |
| 06-16 | Conductor 이슈로 작업 공간 생성 | [p.5](https://www.conductor.build/changelog/page/5) |
| 06-17 | Copilot app GA / Cursor 로컬↔클라우드 핸드오프 | [GA](https://github.blog/changelog/2026-06-17-github-copilot-app-generally-available/), [p.5](https://cursor.com/changelog/page/5) |
| 06-18 | Codex Record & Replay, 스레드 핸드오프 | [changelog](https://learn.chatgpt.com/docs/changelog) |
| 06-25 / 06-29 | Codex Remote GA / Cursor iOS | [Codex](https://learn.chatgpt.com/docs/changelog), [Cursor](https://cursor.com/changelog/page/5) |
| 07-07 / 07-09 | Conductor PR 화면 / Codex PR Chat | [p.5](https://www.conductor.build/changelog/page/5), [Codex](https://learn.chatgpt.com/docs/changelog) |
| 07-10 | Cursor Side chats, 대화 본문 검색 | [p.4](https://cursor.com/changelog/page/4) |
| 07-13 | Conductor: 에이전트가 PR 전 diff 댓글을 읽음 | [p.4](https://www.conductor.build/changelog/page/4) |
| 07-23 | Codex Voice, 다중 폴더 / Conductor 백그라운드 작업 | [Codex](https://learn.chatgpt.com/docs/changelog), [p.4](https://www.conductor.build/changelog/page/4) |
| 08-10 | Conductor GitHub stacks | [p.4](https://www.conductor.build/changelog/page/4) |
| 08-11 | Codex: Claude Code·Cursor 설정 가져오기·동기화 | [changelog](https://learn.chatgpt.com/docs/changelog) |
| 08-19 | Cursor Subscriptions, `/goal`, steering | [p.3](https://cursor.com/changelog/page/3) |
| 08-23 | Paradev design mode, 세션 자동 재개, 다중 계정 사용량 | [changelog](https://paradev.com/changelog) |
| 08-24 | Antigravity 터미널·git·이미지 영역 코멘트 | [changelog](https://antigravity.google/docs/changelog) |
| 09-02 / 09-06 | Conductor diff 직접 편집 / Paradev 이미지·영상·PDF diff | [p.3](https://www.conductor.build/changelog/page/3), [Paradev](https://paradev.com/changelog) |
| 09-04 | Claude Code `/skill-doctor` | [CC changelog](https://code.claude.com/docs/en/changelog.md) |
| 09-09 | Conductor Routines, 사이드바 섹션 | [p.3](https://www.conductor.build/changelog/page/3) |
| 09-10 | Cursor Projects(코디네이터) | [p.2](https://cursor.com/changelog/page/2) |
| 09-14 | cmux 배너 답장·Vault·규칙 엔진 | [CHANGELOG](https://github.com/manaflow-ai/cmux/blob/main/CHANGELOG.md) |
| 09-22 | Antigravity `/plan`과 Plan Review Policy | [changelog](https://antigravity.google/docs/changelog) |
| 09-23 | Cursor Rollouts(배포 감시) | [p.2](https://cursor.com/changelog/page/2) |
| 10-07 | Antigravity 대화 본문 검색 | [changelog](https://antigravity.google/docs/changelog) |
| 10-09 | Codex Composer predictions / Copilot 로컬 샌드박스 GA | [Codex](https://learn.chatgpt.com/docs/changelog), [Copilot](https://github.blog/changelog/2026-10-09-github-copilot-weekly-releases-october-5/) |
| 10-15 | Conductor: 답변 속 bash에 Run 버튼 | [p.2](https://www.conductor.build/changelog/page/2) |
| 10-18 | Paradev 시뮬레이터 창 | [changelog](https://paradev.com/changelog) |
| 10-23 | Conductor 원격 제어 / Devin Desktop 새 Agent Window(8분할, Since last seen) | [p.2](https://www.conductor.build/changelog/page/2), [Devin](https://docs.devin.ai/desktop/changelog) |
| 10-27 | Antigravity 내장 브라우저 | [changelog](https://antigravity.google/docs/changelog) |
| 10-29 / 11-08 | 내장 브라우저 Chrome 확장(Orca / Paradev) | [Orca](https://orca.dev/changelog), [Paradev](https://paradev.com/changelog) |
| 11-09 | Orca Git Graph, 답변 fork, `/btw` | [changelog](https://orca.dev/changelog) |
| 11-10 / 11-24 | 재시작 뒤 자동 재개(Codex / Antigravity) | [Codex](https://learn.chatgpt.com/docs/changelog), [Antigravity](https://antigravity.google/docs/changelog) |
| 11-14 | Orca 작업 공간 자동 정리 규칙, 서브에이전트 보기 | [changelog](https://orca.dev/changelog) |
| 11-15 | Paradev stacked PR·merge queue | [changelog](https://paradev.com/changelog) |
| 11-16 | Conductor 에이전트의 로컬 작업 공간 관리 | [changelog](https://www.conductor.build/changelog) |
| 11-18~20 | Conductor 컨텍스트·비용 표시, Usage 페이지, Artifacts, 대화 인용 | [changelog](https://www.conductor.build/changelog) |
| 11-22 / 11-23 | 한도 뒤 이어가기(Orca 기본 / Conductor Auto-resume 선택) | [Orca](https://orca.dev/changelog), [Conductor](https://www.conductor.build/changelog) |
| 11-23 | Antigravity Conversation Management API | [changelog](https://antigravity.google/docs/changelog) |
| 11-24~25 | Conductor artifact 코멘트·게시, 다중 저장소 작업 공간, 메뉴 막대 | [changelog](https://www.conductor.build/changelog) |
| 11-25 | Devin Desktop 내장 브라우저 | [changelog](https://docs.devin.ai/desktop/changelog) |
| 11-30 | Cursor→Grok Build 개명, Agents Window 재작성 | [공지](https://grok.com/news/cursor-is-now-grok-build) |
| 11-30 | Claude Code `/code-review`가 로컬에서도 루트 `REVIEW.md`를 따름(2.1.333) | [CC changelog](https://code.claude.com/docs/en/changelog.md) |

### Inferences
- 2026년 11월에 최소 4개 제품(Conductor, Codex, Antigravity, Orca)이 거의 동시에 "멈춘 대화를 자동으로 잇기"를 냈다. 유행이 아니라 장시간 작업의 실제 고통을 푸는 수렴으로 보인다.
- 사라지거나 약해진 것도 신호다: Conductor는 Tab Freak Mode·Auto-run after setup을 제거하고 설정을 파일에서 앱으로 되돌렸고([11-16](https://www.conductor.build/changelog)), Devin Desktop은 워크트리 19개 초과 자동 삭제를 없애고 agent diff zone을 기본으로 껐으며([10-23](https://docs.devin.ai/desktop/changelog)), Claude는 Dispatch를 은퇴시킨다([문서](https://code.claude.com/docs/en/desktop.md)). 칸반 중심(Vibe Kanban)은 사업으로 유지되지 못했다.

### Gaps
- Claude Code desktop 앱 기능의 도입 시점(작업 제안 카드, 세션 간 메시지, autoVerify 등)은 문서에 날짜가 없어 6개월 안인지 판단 못 함.
- Orca의 6월~10월 중순 변화는 확인하지 못함.

## 4. 세 개 이상 제품에 있는 기능 (table stakes)과 드문 기능

### Takeaway
아래 표는 **1차 출처에서 직접 확인한 제품만** 적었다(빠져 있어도 "없음"이 아니라 "미확인"). 5개 이상이면 사실상 기본기로 볼 수 있다.

### Cited Findings
출처 약호: CC=[Claude Code desktop](https://code.claude.com/docs/en/desktop.md), Con=[Conductor](https://www.conductor.build/changelog)(+[docs](https://www.conductor.build/docs)), Orc=[Orca](https://orca.dev/docs), Par=[Paradev](https://docs.paradev.com/llms.txt)(+[changelog](https://paradev.com/changelog)), Cur=[Cursor/Grok Build](https://cursor.com/changelog), Cdx=[Codex](https://learn.chatgpt.com/docs/changelog), AG=[Antigravity](https://antigravity.google/docs/changelog), Cop=[Copilot app](https://docs.github.com/en/copilot/concepts/copilot-surfaces/github-copilot-app), Fac=[Factory](https://docs.factory.com/llms.txt), Dev=[Devin Desktop](https://docs.devin.ai/desktop/changelog)/[Review](https://docs.devin.ai/work-with-devin/devin-review.md), Kir=[Kiro](https://kiro.dev/llms.txt), Zed=[Zed](https://zed.dev/docs/ai/parallel-agents), Wrp=[Warp](https://docs.warp.dev/llms.txt), cmx=[cmux](https://github.com/manaflow-ai/cmux/blob/main/CHANGELOG.md), Nim=[Nimbalyst](https://nimbalyst.com/docs/llms.txt), Scu=[Sculptor](https://github.com/imbue-ai/sculptor), Air=[JetBrains Air](https://www.jetbrains.com/air/). 개별 근거 링크는 1·2절에 있음.

| 기능 | 확인된 제품 | 수 |
| --- | --- | --- |
| 워크트리 병렬 세션 | CC, Con, Orc, Par, Cur, Cdx, AG, Cop, Fac, Dev, Zed, Wrp, Nim, Scu | 14 |
| 휴대폰/원격에서 로컬 세션 보기·지시 | CC, Con, Orc, Par, Cur, Cdx, AG, Cop(클라우드 세션), Nim, cmx | 10 |
| 예약·이벤트 자동화 | CC, Con, Orc, Par, Cur, Cdx, AG, Cop, Fac, Dev, Nim, Air | 12 |
| 내장 브라우저/미리보기 | CC, Con(실험으로 도입), Orc, Par, Cur, Cdx, AG, Cop, Fac, Dev, cmx, Nim | 12 |
| diff 줄 코멘트→에이전트 | CC, Con, Orc, Par, Cdx, AG, Cop, Wrp, Air | 9 |
| PR 화면(댓글·검사·병합) | CC(상태·자동 병합), Con, Orc, Par, Cdx(리뷰), AG(상태 pill), Cop, Fac, Dev, Nim, Scu(생성·상태) | 11 |
| 실패한 CI·리뷰 댓글을 에이전트가 처리 | CC, Con, Orc, Par(레시피), Cur(클라우드), Cop, Fac, Dev | 8 |
| 리뷰 에이전트(로컬 변경 또는 PR) | CC, Con, Cur, Cdx, Cop(클라우드), Fac, Dev, Nim, Air(자동화) | 9 |
| side chat / `/btw` | CC, Cur, Cdx, AG, Cop, Fac, Orc, Kir(Tangent) | 8 |
| 대화 fork/복제 | Orc, Par, Cdx, Fac, Dev, Kir, cmx | 7 |
| 과거 대화 **본문** 검색 | Con, Orc, Par, Cur, Cdx, AG, Dev, Fac, cmx | 9 |
| 요소 선택/주석 Design Mode | Orc, Par, Cur, Fac, Dev, Cdx(annotations) | 6 |
| 분류기 기반 자동 승인 | CC, Cur, Cdx, Cop, AG, Kir, Con(실험) | 7 |
| 에이전트가 세션·작업 공간을 만들고 관리 | CC, Con, Orc, Par, AG, Cdx(05-29·07-23), Cur(Projects), Cop(Projects) | 8 |
| 여러 세션을 조정하는 상위 대화(Projects/Swarm/Missions) | CC, Cur, Cop, AG, Fac, Kir(Conductor Mode) | 6 |
| 재시작·크래시 뒤 세션 자동 재개 | Orc, Par, Cdx, AG, cmx, Dev(백그라운드 지속) | 6 |
| 사용 한도 뒤 자동 이어가기 | Con, Orc | 2 (AG CLI 등은 미확인) |
| 한도 게이지(앱 안) | CC, Con, Orc, Par, AG, Cdx(iOS) | 6 |
| 토큰·비용 대시보드 | Con, Orc, Par, Nim, Cdx(프로필 활동) | 5 |
| 다중 계정 전환 | Orc, Par, Air | 3 |
| 컨텍스트 사용 내역 | CC, Con, Cur, Cop, Fac, Nim | 6 |
| 이슈(GitHub/Linear/Jira)로 작업 시작 | Con, Orc, Par, Cop, Cur(클라우드), Dev(클라우드) | 6 |
| setup 스크립트 | Con, Orc, Par, Cur, Cdx, Zed(hook) | 6 |
| gitignore 파일 복사 | CC, Con, Orc, Cur(스크립트), Par(스크립트) | 5 |
| checkpoint/되감기 | CC, Con, Orc, Fac, Cop(CLI), Kir, cmx | 7 |
| 계획 모드(편집·승인 가능한 계획) | CC, Con, Cur, AG, Cop, Dev, Kir | 7 |
| `/goal`(끝날 때까지 지속) | CC, Con(Codex), Cur, Cdx, Dev | 5 |
| MCP·스킬·플러그인 관리 화면 | CC, Cur, Cdx, AG, Cop, Par, Orc, Fac, Con(MCP), Nim | 10 |
| 음성 입력/대화 | Con, Orc, Cur, Cdx, AG, Cop, Fac, Nim, Kir(CLI) | 9 |
| stacked PR | Con, Orc, Par, Cdx(보기) | 4 |
| 에이전트 산출물(HTML artifact/canvas/Pages) | CC, Con, Par, Cur, AG, Cop, Kir | 7 |
| 답변 일부를 인용해 회신 | Con, Dev, AG, Fac, Cdx, Orc(파일·미리보기·터미널 선택) | 6 |
| SSH/원격 기기 실행 | CC, Orc, Par, Cur, Cdx, AG, Dev, Kir, cmx | 9 |
| computer use | CC, Orc, Cdx, Cop, Cur(클라우드·자체 기기), Par, Wrp | 7 |
| iOS 시뮬레이터/에뮬레이터 창 | CC, Par | 2 |
| 영상 증거를 PR·리뷰에 첨부 | Cur(클라우드), Wrp(클라우드), Fac(QA) | 3 |
| PR 읽는 순서 안내(walkthrough/guide) | Fac, Dev, Cdx(채팅) | 3 |
| 위험도 기반 승인/자동 승인 | CC(Approvals), Cosmos, Dev(Beta) | 3 |
| best-of-n | Cur(명령), Orc·Par(절차) | 3 |
| 작업 공간 정리(규칙/용량) | Orc, CC(PR 병합 시 자동 보관), Cop(병합·닫힌 PR 보관), Cur(워크트리 정리) | 4 |
| 실제 디버거 | Zed (Devin Desktop·Kiro·Cursor는 VS Code 계열이나 이번에 문서로 확인하지 않음) | 1 |

### Inferences
- **기본기(5개 이상)인데 개인 ADE에서 빠지기 쉬운 것**: 과거 대화 본문 검색, 대화 fork, side chat, 요소 선택, 재시작 뒤 자동 재개, 한도 게이지, 컨텍스트 내역, setup 스크립트+파일 복사, 실패 CI·댓글 처리, 분류기 승인, 에이전트 주도 세션 관리, 휴대폰 원격(Claude Code라면 Remote Control 노출로 대체 가능), MCP/스킬 관리 화면, artifact 표시.
- **드물지만(1~4개) 효과가 커 보이는 것**: 한도 뒤 자동 이어가기, walkthrough, 위험도 분류, Since last seen, Spotlight testing, Debug Mode, 에이전트 한 줄 상태, precheck 자동화, 배너 답장, 리뷰 기억, 되감기 전 파일 수 표시.
- 표의 "수"는 확인된 하한이다. 클라우드 전용 기능은 괄호로 표시했으니 로컬 앱 비교 때 빼고 읽어야 한다.

### Gaps
- 표의 빈칸은 부재 증거가 아니다. 특히 Intent, Sculptor, Zed, Kiro, JetBrains Air는 문서를 부분적으로만 읽었다.
- 사용자 만족도·실제 사용 빈도 자료는 이 노트의 범위가 아니며 수집하지 않았다(공급자 주장만 있음). 예: Bugbot의 속도·발견 수 개선치는 공급자 자체 수치다.
