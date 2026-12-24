# 개발 도구가 다단계 워크플로(code → checks → review → merge/deploy)를 문서 없이 이해되게 보여주는 방법

> 조사일: 2026-11-11. 모든 주장에 출처 URL을 붙였다. 출처 없는 것은 각 절의 Gaps로 보냈다.
> "ADE 적용" 메모는 Claude ADE(작업 머리 + 5단계 막대 + 위험도 0–3 + 다음 행동 버튼 + 단계 서랍 + 대화 탭 + ■▲◆●◌ 기호 + 회차 카운터, mockups/23-task-process.html 23-F 그룹)에 대한 추론이다.

## 1. GitHub PR 페이지: merge box, checks 요약, review 상태, Primer, Copilot coding agent

### Takeaway
GitHub는 2024–2026년에 걸쳐 merge box를 "준비됐나 + 다음에 뭘 하나"라는 **한 줄 요약(readiness summary)** 으로 압축하고 페이지 맨 위로 올리는 방향으로 계속 바꾸고 있다. 실패한 것을 먼저 보여 주고, 세부는 요약을 눌러서 들어가는 구조다. Copilot coding agent는 별도 단계 UI를 만들지 않고 기존 PR 타임라인과 "View session" 로그에 얹는다.

### Cited Findings
- 개선된 merge experience는 2024-12-03 public preview(기본 꺼짐, merge box 아래 "Try the new merge experience" 링크)로 시작했다 — [GitHub Changelog 2024-12-03](https://github.blog/changelog/2024-12-03-improved-pull-request-merge-experience-now-in-public-preview)
- 2025-02-12 기본 켜짐, 2025-03-04 GA. GA 공지 문구: 이 업데이트는 "PR 상태를 더 잘 이해하고 더 빨리 merge하도록" 돕기 위한 것 — [2025-02-12](https://github.blog/changelog/2025-02-12-improved-pull-request-merge-experience-enabled-by-default-in-public-preview), [2025-03-04 GA](https://github.blog/changelog/2025-03-04-improved-pull-request-merge-experience-is-now-generally-available/)
- 새 merge box에서 checks는 **상태별로 묶이고 실패한 check가 목록 맨 위**에 온다. 묶음 안에서는 알파벳 순. 스크린샷 alt text에는 "1 review is required", 일부 실패한 status check 목록, merge conflict 없음 메시지가 함께 보인다 — [GitHub Changelog 2024-12-03](https://github.blog/changelog/2024-12-03-improved-pull-request-merge-experience-now-in-public-preview)
- 실패한 commit metadata 규칙(예: 규칙 위반 커밋 메시지) 오류는 merge box 안에서 고치고 재시도할 수 있다 — [같은 출처](https://github.blog/changelog/2024-12-03-improved-pull-request-merge-experience-now-in-public-preview)
- 2026-03-05 public preview: **모든 PR 페이지 맨 위(새 Files changed 페이지 포함)에 merge status**를 표시하고, 누르면 approvals·checks·blockers를 요약한 패널이 열려 blocker와 빠진 approval을 찾게 한다. alt text 예시 문구 "unable to merge" — [GitHub Changelog 2026-03-05](https://github.blog/changelog/2026-03-05-quick-access-to-merge-status-in-pull-requests-in-public-preview/)
- GitHub 공식 참조 문서: merge status는 "blockers, missing approvals, and other requirements"를 강조하며 PR header와 merge box 두 곳에 나온다 — [GitHub Docs: Pull requests reference](https://docs.github.com/en/pull-requests/reference/pull-requests)
- 새 PR **Overview page**(opt-in preview, header의 "Try the Overview page" 버튼): merge status와 **다음에 할 수 있는 행동을 페이지 맨 위의 compact readiness summary**로 올린다. 재설계된 merge box는 "같은 정보를 절반 이하 공간"에 담는다. 기본 표시는 checks·comments·approvals의 압축 보기이고, 실패 check로 점프·필요한 approval 보기·관련 comment 열기는 요약을 따라 들어가는 on-demand. 요약은 merge 준비 여부와 다음 행동(예: branch 업데이트)을 보여 주며, 요건이 충족되면 merge가 가능해진다. Comment 필터는 All / Unresolved / Mine — [GitHub Changelog: New pull request overview page](https://github.blog/changelog/2026-12-05-new-pull-request-overview-page-in-public-preview/) (주의: URL 날짜는 2026-12-05이나 페이지 본문 게시일은 2026-11-05로 읽힘. 불일치 미해결)
- Primer **State label**: PR 상태는 draft(회색) / open(초록) / closed(PR은 빨강) / merged(보라, PR 전용) / unavailable(회색, 저하된 경험) 정도로 극소수다. 접근성 지침: "상태와 보이는 라벨 텍스트는 제품 전체에서 일관되게 써야 한다" — [Primer State label](https://primer.style/components/state-label), [Primer State label accessibility](https://primer.style/product/components/state-label/accessibility)
- 필수 check가 skip되면 상태가 **pending으로 보이고 merge할 수 없다**는 문서 설명 — 사용자 입장에서 "왜 막혔는지"가 화면 표기와 실제 원인이 어긋나는 대표 사례 — [GitHub Docs: Troubleshooting required status checks](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks)
- Copilot coding agent: PR 타임라인의 "Copilot started work..." 이벤트에서 **View session**을 눌러 로그를 연다. 로그는 Copilot의 추론과 저장소 탐색·편집·검증에 쓴 도구를 보여 준다 — [GitHub Docs: Using the Copilot coding agent logs](https://docs.github.com/en/copilot/using-github-copilot/coding-agent/using-the-copilot-coding-agent-logs)
- Session log viewer는 progress, token usage, session length를 보여 주고 **Stop session** 버튼이 있다. 멈춰도 이미 push된 commit은 보존. 세션 목록은 Agents panel(GitHub 어디서나), 저장소 Agents 탭, "Pick up where you left off" 등에 노출 — [GitHub Docs: Track Copilot sessions](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent/track-copilot-sessions)
- Agent commit은 Copilot이 author, 작업을 시작한 사람이 co-author, 각 commit 메시지가 session log로 링크됨 — [같은 출처](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent/track-copilot-sessions)
- 2025-10-28 "mission control": 하나의 task view에서 session log가 Overview·Files changed 탭 옆에 놓여 페이지를 떠나지 않고 볼 수 있다 — [GitHub Changelog 2025-10-28](https://github.blog/changelog/2025-10-28-a-mission-control-to-assign-steer-and-track-copilot-coding-agent-tasks/)

### Inferences
- GitHub의 진화 방향은 "기능 추가"가 아니라 **같은 정보를 더 작게, 더 위로**다. 정보량은 유지하되 기본 노출은 한 줄(준비됨/불가 + 다음 행동)로 줄였다. 사용자가 알아야 할 개념은 사실상 3개(checks, approvals/reviews, conflicts)이고 나머지는 "blocker"라는 한 단어로 묶인다.
- 실패 우선 정렬은 "목록을 읽지 않아도 문제를 본다"는 원칙. 통과한 것은 숫자로만 남는다.
- Copilot agent는 **새 단계 개념을 만들지 않고** 기존 PR 생명주기(draft → review → merge)에 얹고, 에이전트 내부는 "View session" 한 링크 뒤에 숨겼다.
- **ADE 적용**: 작업 머리의 "5단계 막대 + 위험도 + 다음 행동 버튼"을 GitHub처럼 **한 문장 상태 + 버튼 하나**로 줄이는 것이 정공법. 예: "병합할 수 없음 · 기준 1개 증거 없음 → [검증 다시 실행]". 단계 막대는 요약을 눌렀을 때의 세부로 내려도 된다. 서랍 안 목록은 "실패/내 차례 먼저, 통과는 숫자만" 정렬. 리뷰 대화 탭은 Copilot의 "View session"처럼 링크 하나 뒤로 숨기는 안이 가능.
- **ADE 적용(기호)**: Primer는 상태 5개에 색+텍스트 라벨을 항상 같이 쓴다. ■▲◆●◌ 같은 기호 단독 사용은 Primer 원칙(보이는 라벨 텍스트 일관)과 어긋나므로, 기호를 쓰더라도 텍스트 라벨을 붙이거나 기호 수를 줄이는 쪽이 근거가 있다.

### Gaps
- "All checks have passed", "Review required", "Merging is blocked", "Changes requested" 등 merge box의 정확한 현재 문구를 공식 문서에서 원문으로 확인하지 못했다(이번 조사에서 확인된 것은 alt text의 "1 review is required", "unable to merge"뿐).
- primer.style에 merge box 전용 패턴 페이지가 있는지 확인하지 못했다. State label 외 Primer 지침은 못 찾음.
- Copilot Workspace(별도 제품) 세션 UI는 조사하지 못했다.
- Overview page 게시일 2026-11-05 vs URL 2026-12-05 불일치.

## 2. Vercel / Netlify / GitLab MR widget / Linear / Graphite / Xcode Cloud

### Takeaway
배포·CI 도구는 단계를 "보여 주기"보다 **자동으로 진행시키고, 막힐 때만 이유와 우회 버튼을 보여 준다**. 대표 장치는 "조건이 충족되면 자동 merge/promote" 토글(GitLab auto-merge, Graphite merge when ready, Vercel Deployment Checks)이다.

### Cited Findings
- **Vercel Deployment Checks**: production 배포는 필수 check가 모두 통과할 때까지 **보류**되었다가 custom production domain에 연결된다. 관리자는 deployment 상세 페이지의 **Force Promote**로 우회 가능. Rolling Releases로 일부에게 먼저 내보낸 뒤 전체 promote 권장 — [Vercel Docs: Deployment Checks](https://vercel.com/docs/deployment-checks)
- Vercel promote는 rebuild 없이 production alias만 다시 가리키는 즉시 동작(`vercel promote <url>`) — [Vercel Docs: Promote preview to production](https://vercel.com/docs/deployments/promote-preview-to-production.md)
- GitHub Actions로 Vercel promotion을 막을 수 있음(외부 check를 gate로) — [Vercel Changelog](https://vercel.com/changelog/block-vercel-deployment-promotions-with-github-actions)
- **GitLab MR widgets**: Overview 탭 widget 영역에 pipeline(pre/post-merge), 배포 환경·review app 링크, 외부 status checks, security policy 결과가 모인다. 성공 배포는 환경과 review app 링크를 보여 주고, **배포가 실패하면 배포 정보는 숨긴다**. pipeline이 실패했지만 merge는 가능한 경우 "Merge" 버튼을 **빨간색**으로 보여 준다. Security policy는 warn mode(차단 없이 알림)도 있다 — [GitLab Docs: Merge request widgets](https://docs.gitlab.com/user/project/merge_requests/widgets/)
- GitLab "Set auto-merge": 준비돼 보이는 MR을 "CI pipeline이 성공하면 자동 merge"로 설정. 17.7에서 "Merge when checks pass" GA. auto-merge가 기다리는 check: 필요한 approval, conflict 없음, pipeline 완료, discussion 해결, Draft 아님, 외부 status check 통과 — [GitLab Docs: widgets](https://docs.gitlab.com/user/project/merge_requests/widgets/), [GitLab 17.7 Docs: Auto-merge](https://archives.docs.gitlab.com/17.7/ee/user/project/merge_requests/auto_merge)
- **Graphite merge when ready**: stack의 최상단 PR에서 토글하면 아래 PR 전부에 적용할지 확인 modal. 각 PR은 개별로 준비되면(approve + 필수 CI 통과) 위 PR을 기다리지 않고 merge. 토글은 **아직 merge 불가 상태일 때만** 활성(이미 가능하면 비활성) — [Graphite Docs: Merge when ready](https://graphite.dev/docs/merge-when-ready)
- Graphite 권장: 수동 개입이 필요한 경우가 아니면 stack에서는 merge when ready를 **기본으로 켜라** — [Graphite Docs: Best practices for reviewing stacks](https://graphite.com/docs/best-practices-for-reviewing-stacks)
- **Xcode Cloud** workflow는 Start conditions(branch 변경, PR, tag, schedule, manual) → Actions(Build, Test, Analyze, Archive) → Post-actions(TestFlight 배포, 알림 등)의 3단 구조. Post-actions 종류는 Apple이 고정 — [Apple Docs: Xcode Cloud workflow reference](https://developer.apple.com/documentation/xcode/xcode-cloud-workflow-reference.md), [WWDC24: Extend your Xcode Cloud workflows](https://developer.apple.com/wwdc24/10200), [cur.at 블로그(3rd party)](https://cur.at/d7FPds3?m=web)

### Inferences
- 공통 문법: **"조건(checks) → 자동 진행, 사람은 예외만"**. 사람이 누르는 버튼은 "자동으로 하게 둔다(auto-merge/merge when ready)" 또는 "우회한다(Force Promote, 빨간 Merge)" 두 종류뿐.
- GitLab의 "실패한 배포 정보는 숨김", Graphite의 "이미 가능하면 토글 비활성"은 **지금 의미 없는 컨트롤은 보여 주지 않는다**는 원칙.
- Xcode Cloud의 3단(언제 시작 / 무엇을 / 끝나고 뭘)은 사용자가 배울 개념 수를 3개로 고정한 사례.
- **ADE 적용**: 검증 → 리뷰 → 병합 사이 이동을 사용자가 매번 [검증으로] [PR 만들기] [구현으로 보내기]로 누르게 하는 대신, "기준 증거가 다 모이면 PR 만들고 자동 리뷰, 고칠 것 없으면 병합 대기"를 **기본 자동 진행**으로 두고 사람 클릭은 "판정(리뷰 지적)"과 "병합" 두 곳만 남기는 것이 업계 패턴과 일치. "자동 병합" 토글 하나(Graphite처럼 아직 불가일 때만 활성)로 merge 단계를 사라지게 할 수 있다.
- **ADE 적용(위험도)**: GitLab security policy의 warn mode처럼 위험도 0–1은 "알림만", 2–3만 "차단"으로 두면 위험도 배지를 상시 노출할 필요가 줄어든다.

### Gaps
- **Netlify** deploy UI·문구: 조사하지 못했다.
- **Linear** issue 상태(Backlog/Todo/In Progress/In Review/Done)와 GitHub PR 연동 자동 상태 이동: 공식 문서 페이지(linear.app/docs/configuring-workflows)가 404로 확인 실패. 출처 없이 쓰지 않음.
- GitLab merge widget의 "Merge blocked: ..." 류 정확한 차단 문구, 펼침/접힘 기본값: 공식 문서에서 확인 못 함(merge_checks 페이지 404).
- Vercel 대시보드 상태 라벨(Building/Ready 등) 공식 문구: 3rd-party 페이지에만 있어 제외.
- Xcode Cloud build report 화면 구성: 미확인.

## 3. AI coding agent 작업 UI (Jules, Copilot agent, Devin, Codex cloud, Cursor, Claude Code web/desktop)

### Takeaway
AI 에이전트 UI는 거의 모두 **"대화/활동 피드 + 오른쪽 diff + 끝에 PR 버튼 하나"** 의 최소 구성이다. 단계 막대를 두는 곳은 드물고, 대신 **plan 승인(시작)과 publish/merge(끝) 두 접점만** 사람에게 묻는다. 최근 추세는 상태를 "Working / Ready / Blocked"처럼 3–4개 그룹으로 줄이고, 막힌 이유를 구체 동사로 적는 것이다.

### Cited Findings
- **Jules**: 작업 제출 → "Give me a plan" → plan을 검토·승인한 뒤에야 코드 변경 시작. 브라우저 알림은 작업이 끝났거나 입력이 필요할 때만 — [Jules Docs](https://jules.google/docs/)
- Jules 승인 후 VM에서 작업하며 각 단계의 실시간 feed(무엇을 했나, 출력/오류, 추가 정보 요청). feed 안에 **mini diff**, 오른쪽 pane에 전체 diff editor(수정·추가 파일만). 완료 시 요약: 바뀐 파일, 총 실행 시간, 추가/변경 줄 수, branch 이름과 commit 메시지. 끝 행동은 **"Publish branch" / "Publish PR"** 두 버튼 — [Jules Docs: Reviewing code changes](https://jules.google/docs/code/)
- Jules: 사용자가 응답하지 않으면 결국 plan을 **auto-approve**한다(3rd-party 요약에 인용된 공식 문서 문구), plan 모드로 "Interactive plan / Review plan / Plan and go" 선택지 — [MachineLearningMastery (3rd party)](https://machinelearningmastery.com/practical-agentic-coding-with-google-jules/), [InfoWorld 요약(3rd party)](https://scour.ing/p/https://www.infoworld.com/article/4086269/agentic-coding-with-google-jules.html)
- **Devin** (2026 release notes): 사이드바 "Group by status"가 **Working / Ready / Blocked / Inactive** 4그룹(2026-09-25). 사이드바·command palette가 generic한 "Approval required" 대신 **기다리는 구체 승인 이름(예: "Approve skill")** 을 표시(2026-09-30). PR review/approve/merge 단계가 끝나면 세션이 그 요청을 **더 이상 묻지 않음**(2026-10-02). "In merge queue" 상태는 회색(2026-10-07). Progress 탭의 task list가 live drawer이고 task를 누르면 Activity stream이 그 task로 필터됨(2026-10-28; 단 2026-10-26 항목은 Progress·Shell을 Activity로 통합했다고 해 노트 간 불일치). 세션 hover card: 제목·상태·최근 응답 몇 줄·PR·작업 디렉터리 — [Devin Release Notes](https://docs.devin.ai/release-notes/overview)
- Devin: PR 생성 전에도 세션 제목 아래 "PR Preview"로 지금까지의 변경을 볼 수 있음(2024) — [Devin Release Notes 2024](https://docs.devin.ai/release-notes/2024.md)
- **OpenAI Codex**: 출시 글에서 terminal log·test 출력 **citations**로 작업의 검증 가능한 증거를 제공한다고 설명 — [OpenAI: Introducing Codex](https://openai.com/index/introducing-codex/)
- Codex cloud: task 완료 후 diff view에서 follow-up을 보내거나 **Create PR**, 또는 로컬 checkout(3rd party 설명) — [developertoolkit.ai (3rd party)](https://developertoolkit.ai/en/codex/quick-start/review-workflow/)
- **Cursor**: 1.4(2025-08)에서 모든 Agent를 위한 sidebar, background agent는 "comment와 todos"로 상태를 알린다 — [Cursor Changelog 1.4](https://cursor.com/changelog/1-4). 완료 시 Create a Pull Request / Check out Locally 등 선택지를 제시(3rd party) — [madewithlove (3rd party)](https://madewithlove.com/blog/using-cursor-background-agents/)
- **Claude Code on the web**: diff 지표(세션 전체 추가/삭제 줄 수)를 누르면 왼쪽 파일 목록·오른쪽 변경 view, 줄 단위 피드백. diff view 상단의 **Create PR**(full / draft / GitHub compose) — [Claude Code web quickstart](https://code.claude.com/docs/en/web-quickstart.md), [docs mirror (3rd party)](https://claude-wiki.com/get-started-with-claude-code-on-the-web.html)
- **Claude Code desktop** (2026-02-20): 앱 preview를 데스크톱 안에 띄우고 Claude가 UI·console을 읽어 반복. 만족하면 **"Review code"** 버튼 → 로컬 diff에 inline comment(bug, 제안, 잠재 문제) → Claude에게 반영 요청. PR 연 뒤 CI 통과/실패를 gh CLI로 추적, 옵션 **auto-fix**(CI 실패 수정 시도)와 **auto-merge**(모든 check 통과 시 merge 시도). 다른 작업을 하는 동안 백그라운드로 모니터링해서 "돌아오면 merge 준비됐거나 이미 merge된" 상태를 목표로 함 — [Claude: Bringing automated preview, review, and merge to Claude Code on desktop](https://claude.com/resources/articles/preview-review-and-merge-with-claude-code)

### Inferences
- 의도적으로 **생략된 것**: 명시적 단계 막대, 위험도 점수, 기준×증거 행렬, 회차 카운터. 대신 증거는 Codex처럼 "citation(로그·테스트 출력 링크)"으로 해당 문장 옆에 붙고, 진행도는 Devin·Cursor처럼 todo/task list 하나로 표현된다.
- 사람 개입 지점은 **처음(plan 승인)과 끝(PR/merge)** 둘. Jules는 처음 지점조차 무응답 시 auto-approve, Claude Code desktop은 끝 지점을 auto-merge로 없앨 수 있게 했다.
- Devin의 "구체 승인 이름 표시", "끝난 단계는 더 묻지 않음"은 "다음 행동"을 **동사+대상**으로 쓰는 패턴.
- **ADE 적용**: ADE의 정의(기준 승인) = Jules의 plan 승인, 병합 = Publish/merge. 이 두 접점만 작업 머리에 버튼으로 노출하고, 구현·검증·리뷰는 대화 피드 안 카드(Jules mini diff, Codex citation 방식)로 흘리면 별도 단계 서랍을 기본 접힘으로 둘 수 있다. "기준 n ■"는 Codex식 citation(기준 문장 옆 "근거: 테스트 출력 보기")으로 바꾸면 기호 학습 없이 읽힌다.
- **ADE 적용(상태 어휘)**: 레일·작업 머리 상태를 Devin처럼 4개(작업 중 / 내 차례 / 막힘 / 끝)로 고정하고, "내 차례"일 때는 "리뷰 지적 3개 판정하기"처럼 구체 행동을 적는다. 5단계 + 위험도 + 회차를 동시에 보이는 것보다 개념 수가 적다.
- **ADE 적용(완료 요약)**: Jules 완료 요약(파일 수, 시간, 줄 수, branch, commit 메시지)은 after-merge 단계 화면의 최소 내용 후보.

### Gaps
- Replit Agent, v0의 진행/승인 UI는 조사하지 못했다.
- Codex cloud task 화면의 공식 문서 원문(developers.openai.com/codex)으로 Create PR 문구를 확인하지 못함(3rd party만).
- Cursor background agent의 현재(2026) 공식 UI 문구는 확인 못 함.
- Devin plan 확인/자동 진행 타이머 존재 여부: 릴리스 노트 앞 100k자 범위에서 못 찾음(뒤쪽 미확인).
- Jules auto-approve 대기 시간은 확인 못 함.

## 4. 반복되는 단순화 패턴 (synthesis)

### Takeaway
조사한 제품들이 공통으로 쓰는 장치는 다섯 가지다: (1) 맨 위 한 문장 상태 + 버튼 하나, (2) 실패/막힘 우선 정렬 + 통과는 숫자로 접기, (3) 막힌 이유를 그 자리에서 동사로, (4) 조건 충족 시 자동 진행(auto-merge류), (5) 끝난 단계는 더 묻지 않고 숨김.

### Cited Findings
- **한 문장 상태 + 다음 행동을 맨 위로**: GitHub Overview page의 compact readiness summary("ready to merge" 여부 + 다음 행동) — [GitHub Changelog](https://github.blog/changelog/2026-12-05-new-pull-request-overview-page-in-public-preview/); 모든 PR 페이지 상단 merge status — [GitHub Changelog 2026-03-05](https://github.blog/changelog/2026-03-05-quick-access-to-merge-status-in-pull-requests-in-public-preview/)
- **실패 우선 체크리스트**: checks를 상태별로 묶고 실패를 맨 위 — [GitHub Changelog 2024-12-03](https://github.blog/changelog/2024-12-03-improved-pull-request-merge-experience-now-in-public-preview)
- **이유를 인라인으로**: merge status 패널이 blockers·missing approvals를 직접 나열 — [GitHub Docs](https://docs.github.com/en/pull-requests/reference/pull-requests); Devin은 "Approval required" 대신 구체 승인명 — [Devin Release Notes](https://docs.devin.ai/release-notes/overview)
- **자동 진행 기본값**: GitLab auto-merge — [GitLab Docs](https://docs.gitlab.com/user/project/merge_requests/widgets/); Graphite "기본으로 merge when ready를 켜라" — [Graphite](https://graphite.com/docs/best-practices-for-reviewing-stacks); Vercel 필수 check 통과 시 자동 promote — [Vercel](https://vercel.com/docs/deployment-checks); Claude Code desktop auto-fix/auto-merge — [Claude](https://claude.com/resources/articles/preview-review-and-merge-with-claude-code); Jules 무응답 시 plan auto-approve(3rd party 인용) — [MachineLearningMastery](https://machinelearningmastery.com/practical-agentic-coding-with-google-jules/)
- **끝난/무의미한 것 숨기기**: Devin은 끝난 review/merge 단계를 더 묻지 않음 — [Devin](https://docs.devin.ai/release-notes/overview); GitLab 실패 배포 정보 숨김 — [GitLab](https://docs.gitlab.com/user/project/merge_requests/widgets/); Graphite 이미 merge 가능하면 토글 비활성 — [Graphite](https://graphite.dev/docs/merge-when-ready)
- **우회는 별도의 위험 표시 버튼**: GitLab 빨간 "Merge", Vercel "Force Promote" — [GitLab](https://docs.gitlab.com/user/project/merge_requests/widgets/), [Vercel](https://vercel.com/docs/deployment-checks)
- **세부는 링크 하나 뒤로**: Copilot "View session" — [GitHub Docs](https://docs.github.com/en/copilot/using-github-copilot/coding-agent/using-the-copilot-coding-agent-logs); Devin task 클릭 → Activity 필터 — [Devin](https://docs.devin.ai/release-notes/overview)
- **상태 어휘는 적게, 라벨 텍스트와 함께**: Primer State label 5개 상태, 라벨 일관성 — [Primer](https://primer.style/components/state-label)

### Inferences (ADE 적용 메모 포함)
- 패턴 1 → ADE: 작업 머리 = "상태 문장 1줄 + primary 버튼 1개". 5단계 막대·위험도 배지·회차는 문장을 눌렀을 때 서랍에서. 문장 예: "검증 중 · 기준 4개 중 3개 증거 있음", "내 차례 · 리뷰 지적 3개 판정", "병합 가능", "막힘 · CI 실패 1개".
- 패턴 2 → ADE: 서랍의 기준×증거 표는 "증거 없음/흐려짐"을 위로, 통과 기준은 "3개 통과" 한 줄로 접기. 리뷰 지적은 미판정만 펼침.
- 패턴 3 → ADE: 병합 시트의 "사실 기반 차단"은 GitHub식으로 항목 하나당 "무엇이 / 어떻게 풀리나(버튼)"를 한 줄로.
- 패턴 4 → ADE: 기본값을 "증거가 다 모이면 PR+자동 리뷰 → 고칠 것 없으면 병합 대기(옵션: 자동 병합)"로. 사람이 누를 곳은 기준 승인, 리뷰 판정, 병합 셋으로 수렴. 위험도 0–1이면 기준 승인도 Jules식 자동 승인 후보.
- 패턴 5 → ADE: 완료 단계는 막대에서 체크 하나로 접고 다시 묻지 않음. 회차 카운터는 2회차 이상일 때만 표시.
- 기호 ■▲◆●◌: 조사한 제품 중 독자 기호 체계를 학습시키는 사례는 찾지 못했다(아래 Gaps). 색+짧은 텍스트 라벨(Primer)이나 체크/엑스/점(GitHub checks 목록) 같은 범용 아이콘이 일반적이다.

### Gaps
- 이 패턴들이 이해도를 실제로 높였다는 정량 데이터(사용성 테스트 수치)는 어떤 제품에서도 찾지 못했다. 위 근거는 제품 결정·문서 서술이지 효과 측정이 아니다.
- "독자 기호 체계가 학습 부담을 만든다"는 주장을 뒷받침하는 직접 출처는 찾지 못했다(추론).

## 5. Anti-pattern: 사용자 불만 (anecdotal)

### Takeaway
보고된 불만은 (a) 화면 표시와 실제 차단 원인의 불일치, (b) 승인 요청이 너무 잦거나 all-or-nothing, (c) 에이전트가 한 일이 추상화돼 사람이 이해하지 못한 채 승인, (d) plan/실행 경계가 흐려짐이다. 모두 개인 의견·소수 사례이며 대표성은 검증되지 않았다.

### Cited Findings
- [공식 문서지만 혼란 사례] 필수 check가 skip되면 pending으로 표시되어 merge 불가 — 화면은 "기다리는 중"인데 실제로는 영원히 안 옴 — [GitHub Docs: Troubleshooting required status checks](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks)
- [anecdotal, 블로그] GitHub 필수 check는 정적인데 PR은 다양해서 팀이 "전부 필수(CI 낭비) / 일부만(보호 약화) / 워크플로 안 조건 분기" 중 나쁜 선택을 강요받는다; "Conditional execution is not the same as conditional merge requirements" — [dev.to, mvtavares](https://dev.to/mvtavares/github-required-checks-are-static-your-pull-requests-arent-8om)
- [anecdotal, Codex CLI issue 1000여 건 분석 블로그] git add/commit 승인을 반복해서 누르게 하는 불만; 프롬프트가 너무 많거나 all-or-nothing 신뢰면 마찰 또는 위험 동작이 생긴다 — [agyn.io](https://agyn.io/blog/codex-cli-1000-issues-insights)
- [anecdotal, HN 파생 글] 에이전트가 여러 파일 수정·테스트·배포를 하는데 이것이 추상화돼 보이지 않고, 에이전트가 만든 스크립트 실행을 "그냥 승인"하기 쉬워 무엇이 실행됐는지 이해가 적어진다는 의견; "do not deviate from the plan"을 줘도 중간에 계획을 바꾼다는 의견 — [dev.to terminalblog](https://dev.to/terminalblog/coding-agents-in-2026-three-hard-lessons-hn-developers-learned-the-expensive-way-15lc), [aiweekly HN 요약](https://aiweekly.co/alerts/hn-post-catalogs-five-failure-modes-of-ai-coding-assistants)
- [anecdotal, HN 미러] "Plan mode is dead" 글: Codex에서 planning과 execution의 경계가 흐려지고 있다는 주장(plan → approve → execute 흐름에 대한 회의) — [HN 미러](https://qwikcity-hackernews-evz.pages.dev/stories/46930565)
- [anecdotal, 사용자 버그 리포트] Claude Code on the web diff 패널이 세션 내 변경만 보여 주고 branch 전체 diff를 안 보여 줌 / 삭제·rename 누락 — 사용자가 "PR에 들어갈 것"과 "화면의 diff"가 다르다고 혼란 — [claudeissues 48823](https://claudeissues.com/issue/48823-bug-web-ui-diff-view-only-shows-files-changed-within-the-current-session-not-the), [claudeissues 52830](https://claudeissues.com/issue/52830-bug-claude-code-on-the-web-file-diff-panel-misses-deletes-and-renames)
- [anecdotal] Cursor cloud agent의 autoCreatePr false 설정이 동작하지 않는다는 포럼 글 — 자동 진행 기본값이 사용자 의도와 어긋날 때의 불만 — [Cursor Forum](https://forum.cursor.com/t/cloud-agents-autocreatepr-false-not-working/145694)

### Inferences
- **ADE 적용**: (a) 증거가 "흐려짐"(트리 지문 변경)일 때 이유를 숨기면 GitHub skip→pending과 같은 혼란이 생긴다. "코드가 바뀌어 다시 실행 필요 → [다시 실행]"을 그 자리에 명시해야 한다. (b) 사람 확인 지점을 3개로 줄이고 나머지는 자동 진행 + 되돌리기로. (c) 자동 진행은 반드시 끌 수 있고, 꺼졌을 때 실제로 멈춰야 한다(Cursor autoCreatePr 불만). (d) diff 탭이 보여 주는 범위(이번 회차 vs PR 전체)를 라벨로 명시.
- 정의 단계(기준 승인)는 "plan mode is dead" 류의 회의론과 충돌할 수 있으므로, 위험도 낮은 작업에서는 건너뛰기를 기본으로 하는 현재 23-F 설계(위험 0~1 서랍 접힘, [건너뛰기] 활성) 방향이 이 불만들과 정합적이다.

### Gaps
- GitHub merge box·GitLab MR widget·Linear 상태에 대한 HN/Reddit 원문 불만 스레드는 찾지 못했다(검색 결과가 공식 문서로만 수렴).
- Devin 특정 UI 불만은 거의 찾지 못했다.
- 위 anecdote들은 대부분 2차 미러/요약 블로그 경유라 원문 확인이 안 된 것이 있다.
