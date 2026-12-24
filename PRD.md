# Claude ADE 제품 기획서 (PRD)

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v0.2 (UX 우선순위 반영) |
| 작성일 | 2026-09-23 (v0.2 개정: 2026-09-23) |
| 작성자 | PM (Claude) / 검토: Jay |
| 제품명 | Claude ADE (가칭) |
| 상태 | 기획 검토 중 |

---

## 1. 개요

### 1.1 한 줄 정의

**Claude Code를 headless로 구동하여, 채팅으로 코딩하고 파일·Git·터미널을 한 화면에서 다루는 macOS용 개인 ADE(Agentic Development Environment) 데스크톱 앱**입니다.

### 1.2 배경

- Claude Code는 터미널 TUI 중심 도구이므로, 파일 탐색·diff 확인·커밋 작업을 하려면 별도의 IDE나 Git 클라이언트를 함께 열어야 합니다.
- 2026년 현재 코딩 에이전트 전용 데스크톱 앱(ADE)이 하나의 제품 카테고리로 자리 잡았습니다. 공식 앱(Claude Code Desktop, Codex App)과 서드파티 앱(Conductor, Nimbalyst, Sculptor, AIDEN, opcode 등)이 경쟁하고 있습니다.
- 기존 앱들은 **병렬 에이전트 오케스트레이션**이나 **칸반형 작업 관리**에 초점을 맞추고 있어서, 개인이 한 저장소에서 "대화 → 변경 확인 → 커밋·푸시"로 이어지는 흐름을 가볍게 처리하기에는 기능이 과하거나 부족한 부분이 있습니다.
- 따라서 본 제품은 **단일 세션, 단일 사용자, 코드 확인과 Git 흐름**에 집중한 경량 ADE를 목표로 합니다.

### 1.3 확정된 전제 (사용자 인터뷰 결과)

| 항목 | 결정 사항 |
| --- | --- |
| 대상 사용자 | 개인 사용 (본인) |
| 인증/과금 | Claude 구독(Pro/Max) 로그인 상태를 그대로 사용 |
| 코드 뷰어 | 보기 + 간단한 편집·저장, **터미널 추가 필요** |
| 플랫폼 | macOS 우선 |
| 세션 범위 | 한 번에 하나의 대화만 실행 (병렬 세션은 향후 확장) |
| 권한 처리 | 권한 모드 선택 + 승인이 필요한 도구 호출을 GUI 카드로 승인/거부 |
| Claude 호출 방식 | Claude Agent SDK (TypeScript)로 headless 실행 |
| 앱 프레임워크 | Electron |
| 기본 레이아웃 (v0.2) | **대화 중심.** 대화를 가운데, 에디터·diff는 옆의 검토 패널. 모든 패널 크기를 마우스로 조절 |
| PR (v0.2) | GitHub·Gitea 대상. **Claude Code가 PR을 생성하거나, 이미 있으면 수정** |
| TS 서버 재시작 (v0.2) | 에러가 해소됐는데도 남아 있는 **낡은 TS 진단**을 서버 재시작으로 정리 |

### 1.4 UX 우선순위 (v0.2)

기능이 충돌하거나 화면 공간을 다툴 때 아래 순서로 결정합니다.

1. **Claude Code 친화적**: CLI 사용자가 쓰던 개념·단축키·흐름이 그대로 통해야 합니다.
2. **Git 친화적**: Claude가 바꾼 것을 검토하고 커밋·푸시·PR까지 끊김 없이 이어져야 합니다.
3. **TypeScript 진단 신뢰성**: 에디터의 타입 오류 표시가 실제 상태와 어긋나면 한 번에 바로잡을 수 있어야 합니다.
4. **아이콘의 의미 일관성**: 한 개념에는 한 아이콘만 씁니다.
5. **iOS/macOS 27다운 미래적 UI**: 떠 있는 재질, 캡슐, 동심원 형태, 변형 전환.
6. **여백·간격의 질서**: 의미 토큰과 정렬선으로 간격을 통일합니다.

---

## 2. 시장·기술 리서치 요약

### 2.1 경쟁 제품 비교

| 제품 | 형태 | 핵심 특징 | 본 제품과의 차이 |
| --- | --- | --- | --- |
| Claude Code Desktop (공식) | 네이티브, macOS | 공식 로그인 연동, 세션 관리, 인앱 브라우저 | 파일 트리·코드 편집·Git 커밋 UI는 제한적입니다. |
| Conductor | macOS, 무료 | git worktree 기반 병렬 에이전트, 다중 CLI 지원 | 병렬 실행이 핵심이며, 단일 저장소 편집 흐름은 부차적입니다. |
| Nimbalyst (구 Crystal) | Electron, MIT | 병렬 세션, 마크다운·다이어그램 시각 편집, 칸반 | 기능 범위가 넓고, 작업 관리 도구 성격이 강합니다. |
| Sculptor | macOS/Linux, 오픈소스 | 에이전트별 Docker 컨테이너 격리 | 인프라 부담이 크고, 개인용으로는 무겁습니다. |
| AIDEN | macOS, 프리미엄 | 스펙 우선 칸반, 승인 게이트, 팀 모드 | 프로세스 강제형이며, 팀 협업을 지향합니다. |
| opcode (구 Claudia) | Tauri, 오픈소스 | Claude Code GUI, 세션·에이전트·사용량 대시보드 | 사용량 분석과 커스텀 에이전트에 집중하며, Git 흐름은 약합니다. |

**차별화 포인트**

1. 채팅, 파일 트리, 코드 뷰어, Git 변경 사항, 터미널을 **한 창에서 VS Code와 유사한 레이아웃**으로 제공합니다.
2. **커밋 메시지 자동 생성 → 커밋 → 푸시**를 한 번의 흐름으로 처리합니다.
3. 구독 사용자에게 가장 중요한 **5시간·주간 한도 사용률**을 상시 표시합니다.
4. 모델, effort, thinking, 권한 모드를 **대화창에서 즉시 전환**할 수 있습니다.

### 2.2 Claude Code headless 연동 조사 결과

설치된 Claude Code 버전은 `2.1.278`입니다. 요구사항별로 활용할 수 있는 공식 인터페이스는 다음과 같습니다.

| 요구사항 | 활용 인터페이스 | 비고 |
| --- | --- | --- |
| headless 실행 | Agent SDK `query()` (내부적으로 `claude` CLI를 print 모드로 실행) | CLI 직접 호출 시 `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages` |
| 실시간 스트리밍 | `includePartialMessages` → `stream_event`의 `text_delta`, `thinking_delta` | 토큰 단위로 화면에 표시합니다. |
| 모델 선택 | `model` 옵션, 세션 중 `setModel()` | 별칭: `default`, `best`, `fable`, `opus`, `sonnet`, `haiku`, `opusplan`, `[1m]` 접미사 |
| effort 설정 | `effort` 옵션 (`low`/`medium`/`high`/`xhigh`/`max`), CLI `--effort` | 모델별 지원 레벨이 다르며, 미지원 레벨은 하위 레벨로 자동 조정됩니다. |
| thinking 설정 | SDK `thinking` 옵션, 설정 `alwaysThinkingEnabled`, `showThinkingSummaries` | **Opus 5.5·Fable 계열은 adaptive thinking이 항상 켜져 있어 끌 수 없습니다.** |
| 스킬 사용 | 프롬프트에 `/skill-name 인자` 포함 시 print 모드에서도 확장됨 | `system/init` 이벤트와 `supportedCommands()`로 목록을 조회합니다. |
| 파일 첨부 | 스트리밍 입력의 `SDKUserMessage`에 image content block(base64) 포함 | 이미지 외 파일은 경로 참조 방식으로 전달합니다(5.4절 참고). |
| 대화 목록·열기 | `listSessions({ dir })`, `getSessionMessages()`, `getSessionInfo()` | 대화 원본은 `~/.claude/projects/<인코딩된 경로>/<sessionId>.jsonl`에 저장됩니다. |
| 이전 대화 이어가기 | `resume: sessionId`, 필요 시 `forkSession` | |
| 중단 | `query.interrupt()` | SIGTERM 대신 인터럽트를 사용해야 턴이 정상 종료됩니다. |
| 권한 승인 | `permissionMode`, `canUseTool` 콜백, `setPermissionMode()` | 콜백을 IPC로 렌더러에 전달하여 승인 카드를 표시합니다. |
| 비용·토큰 | `result` 메시지의 `total_cost_usd`, `usage`, `modelUsage` | 클라이언트 측 추정치이며, 구독 사용자에게는 참고용입니다. |
| 구독 한도 | `rate_limit_event`의 `rate_limit_info` (`rateLimitType`, `status`, `resetsAt`, `utilization`) | **정상 상태에서는 `utilization`이 생략될 수 있습니다** (리스크 R2 참고). |

**주의 사항**

- `--bare` 모드는 OAuth·키체인을 읽지 않으므로 **구독 로그인을 사용할 수 없습니다.** 본 제품에서는 bare 모드를 사용하지 않습니다.
- `-p` 모드는 워크스페이스 신뢰 확인 창을 띄우지 않고 프로젝트의 hooks와 `.mcp.json`을 실행합니다. 따라서 앱에서 프로젝트를 처음 열 때 **자체적으로 신뢰 확인 절차**를 제공해야 합니다.

---

## 3. 목표와 비목표

### 3.1 목표

| ID | 목표 | 성공 기준 |
| --- | --- | --- |
| G1 | 터미널 TUI 없이 채팅으로 코딩 작업을 완결할 수 있습니다. | 일상 작업의 90% 이상을 앱 안에서 처리합니다. |
| G2 | Claude가 변경한 내용을 확인하고 커밋·푸시하는 흐름을 단축합니다. | 변경 확인부터 푸시까지 클릭 3회 이내로 완료합니다. |
| G3 | 구독 한도 소진으로 작업이 갑자기 중단되는 상황을 예방합니다. | 5시간·주간 사용률을 항상 확인할 수 있습니다. |
| G4 | 모델·effort·thinking을 작업 성격에 맞게 빠르게 전환합니다. | 대화창에서 한 번의 클릭으로 전환합니다. |

### 3.2 비목표 (MVP 범위 제외)

- ~~여러 대화를 동시에 실행하는 병렬 세션과 git worktree 관리~~ — 비목표에서 뺐습니다 (2026-10-20, Q5 결정: `docs/design/PARALLEL-WORKTREE-UX.md`).
- LSP 기반 자동완성, 정의로 이동, 리팩터링 등 완전한 IDE 수준의 편집 기능 (**단, TypeScript 진단 표시와 TS 서버 재시작은 포함**, 5.10절)
- Windows, Linux 지원
- 팀 협업, 계정 공유, 원격 세션
- Codex 등 다른 코딩 에이전트 지원
- API 키, Bedrock, Vertex 인증 (구조만 확장 가능하게 설계합니다)
- 브랜치 병합, 충돌 해결 UI (PR 생성·수정은 v0.2에서 범위에 포함, 5.11절)

---

## 4. 사용자와 시나리오

### 4.1 페르소나

**Jay, 프론트엔드·AI Agent 개발자**

- TypeScript/React, LangGraph를 주로 사용하며, Claude Max 구독자입니다.
- Claude Code를 매일 사용하지만, 변경 사항을 확인하기 위해 IDE와 터미널을 계속 오갑니다.
- 한도 소진 시점을 미리 알고 모델을 조절하고 싶어 합니다.
- 커밋 메시지는 `[타입] 한국어 제목` 형식을 선호합니다.

### 4.2 핵심 사용자 시나리오

**시나리오 A: 기능 구현부터 푸시까지**

1. 앱을 실행하고 최근 프로젝트를 엽니다.
2. 새 대화를 시작하고, 모델은 `opus`, effort는 `high`로 설정합니다.
3. 디자인 스크린샷을 첨부하고 "이 화면을 구현해줘"라고 입력합니다.
4. Claude가 파일을 수정하려 할 때 승인 카드에서 diff를 확인하고 승인합니다.
5. 작업이 끝나면 Git 패널에서 변경 파일의 diff를 확인하고 필요한 부분을 직접 수정합니다.
6. "커밋 메시지 생성" 버튼을 누르고, 생성된 메시지를 확인한 뒤 커밋하고 푸시합니다.

**시나리오 B: 이전 대화 이어가기**

1. 대화 목록에서 어제 작업하던 대화를 검색하여 엽니다.
2. 이전 메시지와 도구 실행 기록을 확인한 뒤 이어서 요청합니다.

**시나리오 D: 낡은 타입 오류 정리 (v0.2)**

1. Claude가 타입을 고쳤고 `tsc`도 통과했는데, 에디터에 빨간 밑줄이 남아 있습니다.
2. 상태 바의 `TS` 항목을 누르고 "TS 서버 재시작"을 선택합니다 (또는 ⌘K → "TypeScript 서버 재시작").
3. 2~3초 뒤 진단이 다시 계산되어 밑줄이 사라집니다.

**시나리오 E: PR 만들기와 고치기 (v0.2)**

1. 푸시 후 Git 패널의 "PR 만들기"를 누릅니다.
2. 앱이 원격(GitHub 또는 Gitea)과 기존 PR 여부를 확인하고, PR 템플릿과 변경 내역을 담은 요청을 Claude Code에 보냅니다.
3. Claude Code가 `gh` 또는 Gitea 도구로 PR을 만들고, Git 패널에 PR 카드(번호, 상태, 링크)가 나타납니다.
4. 커밋을 더 푸시한 뒤 "PR 수정"을 누르면 Claude Code가 기존 PR의 제목·본문을 갱신합니다.

**시나리오 C: 한도 관리**

1. 상태 바에서 5시간 사용률이 80%를 넘었다는 경고를 확인합니다.
2. 모델을 `sonnet`으로 바꾸고 effort를 `medium`으로 낮춰 작업을 계속합니다.

---

## 5. 기능 요구사항

우선순위 기준: **P0** = MVP 필수, **P1** = MVP 이후 1차 개선, **P2** = 향후 검토

### 5.1 프로젝트(워크스페이스) 관리

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| WS-01 | 폴더 선택 대화상자로 프로젝트를 엽니다. | P0 |
| WS-02 | 최근 연 프로젝트 목록을 시작 화면에 표시합니다. | P0 |
| WS-03 | 처음 여는 프로젝트에 hooks, `.mcp.json`, `.claude/settings.json`이 있으면 신뢰 여부를 확인합니다. | P0 |
| WS-04 | 프로젝트별로 마지막 모델·effort·권한 모드 설정을 기억합니다. | P1 |

### 5.2 파일 관리 (파일 탐색기)

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| FM-01 | 프로젝트 파일을 트리 구조로 표시하고, 폴더를 펼치거나 접을 수 있습니다. | P0 |
| FM-02 | `.gitignore` 대상과 `node_modules`, `.git`은 기본적으로 숨기거나 흐리게 표시합니다. | P0 |
| FM-03 | 파일 시스템 변경(Claude의 수정 포함)을 감지하여 트리를 자동으로 갱신합니다. | P0 |
| FM-04 | Git 상태(수정/추가/삭제/미추적)를 파일명 옆에 색상과 배지로 표시합니다. | P0 |
| FM-05 | 파일명 빠른 검색(Cmd+P)을 지원합니다. | P1 |
| FM-06 | 새 파일·폴더 생성, 이름 변경, 휴지통으로 이동을 지원합니다. | P1 |
| FM-07 | 파일을 채팅 입력창으로 드래그하면 해당 파일을 대화 컨텍스트로 첨부합니다. | P1 |
| FM-08 | 프로젝트 전체 텍스트 검색을 지원합니다. | P2 |

**수용 기준**

- 파일 1만 개 규모의 저장소에서 트리가 1초 이내에 첫 화면을 표시해야 합니다.
- Claude가 파일을 생성하거나 수정하면 1초 이내에 트리와 Git 배지에 반영되어야 합니다.

### 5.3 코드 뷰어와 편집기

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| ED-01 | 파일을 탭으로 열고, 언어별 구문 강조와 함께 표시합니다 (Monaco Editor). | P0 |
| ED-02 | 간단한 편집과 저장(Cmd+S)을 지원하고, 저장하지 않은 탭을 표시합니다. | P0 |
| ED-03 | 편집 중인 파일을 Claude가 외부에서 수정하면, 다시 불러오기 또는 내 변경 유지를 선택하게 합니다. | P0 |
| ED-04 | 이미지(png, jpg, svg, gif)는 미리보기로, 마크다운은 렌더링 미리보기로 표시합니다. | P1 |
| ED-05 | 바이너리 파일과 대용량 파일(기본 5MB 초과)은 읽기 전용 안내로 대체합니다. | P0 |
| ED-06 | 에디터에서 선택한 코드 영역을 "채팅에 추가"하면 파일 경로와 줄 번호를 함께 첨부합니다. | P1 |

### 5.4 Claude Code 채팅

#### 5.4.1 대화 기본 기능

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| CH-01 | 채팅 입력창에서 메시지를 보내면 Agent SDK를 통해 Claude Code를 headless로 실행합니다. | P0 |
| CH-02 | 응답 텍스트를 토큰 단위로 스트리밍하고, 마크다운과 코드 블록을 렌더링합니다. | P0 |
| CH-03 | 도구 호출(Read, Edit, Write, Bash, Grep 등)을 접을 수 있는 카드로 표시합니다. Edit/Write 카드는 diff를, Bash 카드는 명령과 출력을 보여줍니다. | P0 |
| CH-04 | thinking 블록을 접힌 상태로 표시하고 펼쳐서 볼 수 있습니다. | P0 |
| CH-05 | 실행 중인 턴을 중단(Esc 또는 정지 버튼)할 수 있습니다. `interrupt()`를 사용합니다. | P0 |
| CH-06 | 응답 중에 입력한 메시지는 큐에 넣었다가 현재 턴이 끝나면 전송합니다. | P1 |
| CH-07 | 서브에이전트 실행을 부모 도구 호출 아래에 중첩하여 표시합니다 (`parent_tool_use_id` 활용). | P1 |
| CH-08 | Claude가 질문(AskUserQuestion)을 하면 선택지 UI로 응답할 수 있습니다. | P1 |
| CH-09 | API 재시도(`system/api_retry`)와 오류를 대화 안에 안내 메시지로 표시합니다. | P0 |
| CH-10 | 대화 창에서 언급된 파일 경로를 클릭하면 에디터에서 해당 파일과 줄을 엽니다. | P1 |
| CH-11 | Claude의 작업 목록(TodoWrite)을 대화 상단에 고정된 진행 목록으로 표시합니다 (완료/진행/대기). | P0 |
| CH-12 | 턴이 끝나면 **턴 변경 요약 카드**(변경 파일 수, +/−, [검토] [모두 stage] [되돌리기])를 표시합니다. | P0 |
| CH-13 | 체크포인트와 되감기: 사용자 메시지마다 체크포인트를 두고, 대화·코드·둘 다를 그 시점으로 되돌립니다 (CLI의 Esc Esc, `/rewind`와 동일). | P0 |
| CH-14 | Claude가 실행한 백그라운드 작업(`run_in_background`, dev 서버 등)을 목록으로 표시하고 출력 보기·종료를 제공합니다. | P0 |
| CH-15 | hook 실행 결과(성공, 차단, 출력)를 해당 도구 카드 아래에 한 줄로 표시합니다. | P1 |
| CH-16 | 입력창에서 `!`로 시작하면 bash 모드, `#`로 시작하면 메모리(CLAUDE.md) 추가 모드로 전환합니다 (CLI와 동일). | P1 |
| CH-17 | "항상 허용"으로 쌓인 권한 규칙과 MCP 서버 연결 상태·도구 목록을 확인하고 해제할 수 있습니다. | P1 |

#### 5.4.2 새 대화와 대화 관리

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| SS-01 | "새 대화" 버튼(Cmd+N)으로 기존 세션과 분리된 새 세션을 시작합니다. | P0 |
| SS-02 | 현재 프로젝트의 대화 목록을 최근 수정 순으로 표시합니다. 제목, 첫 프롬프트, 수정 시각, Git 브랜치를 보여줍니다. | P0 |
| SS-03 | 목록에서 대화를 선택하면 이전 메시지를 복원하여 표시하고, 이어서 대화하면 해당 세션을 `resume`합니다. | P0 |
| SS-04 | 대화 제목을 변경할 수 있습니다 (`customTitle`). | P1 |
| SS-05 | 대화 목록을 제목과 첫 프롬프트 기준으로 검색합니다. | P1 |
| SS-06 | 특정 대화를 복제하여 분기(`forkSession`)할 수 있습니다. | P2 |
| SS-07 | 대화를 목록에서 숨기는 보관 기능을 제공합니다. 원본 JSONL 파일은 삭제하지 않습니다. | P1 |

**설계 결정**: 대화의 원본 데이터는 Claude Code가 관리하는 `~/.claude/projects/` JSONL을 그대로 사용합니다. 앱은 제목, 보관 여부, 고정 여부 같은 **부가 정보만 별도로 저장**합니다. 이렇게 하면 터미널의 `claude --resume`과 앱이 같은 대화 기록을 공유할 수 있습니다.

#### 5.4.3 모델, effort, thinking, 권한 모드 설정

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| CF-01 | 입력창 하단의 모델 선택기에서 모델을 선택합니다. 대화 중에 바꾸면 `setModel()`로 다음 턴부터 적용합니다. | P0 |
| CF-02 | effort 레벨(`low`~`max`)을 선택합니다. 선택한 모델이 지원하지 않는 레벨은 비활성화하고 안내합니다. | P0 |
| CF-03 | thinking 켜기/끄기와 thinking 요약 표시 여부를 설정합니다. thinking을 끌 수 없는 모델(Opus 5.5, Fable 계열)에서는 토글을 비활성화하고 이유를 표시합니다. | P0 |
| CF-04 | 권한 모드(Plan, 기본, 편집 자동승인, Auto, 전체 허용)를 선택합니다. 대화 중 변경은 `setPermissionMode()`로 적용합니다. | P0 |
| CF-05 | 전체 허용(bypassPermissions)을 선택하면 위험 경고를 표시하고 한 번 더 확인받습니다. | P0 |
| CF-06 | 설정 화면에서 새 대화의 기본 모델, effort, thinking, 권한 모드를 지정합니다. | P0 |
| CF-07 | 1M 컨텍스트(`[1m]`) 사용 여부를 선택할 수 있습니다. | P1 |

**모델 선택지 (초기값)**

| 표시명 | 전달 값 | 설명 |
| --- | --- | --- |
| Default | `default` | 계정 기본 모델 |
| Fable 5.1 | `fable` | 가장 높은 성능, 길고 복잡한 작업용 |
| Opus 5.5 | `opus` | 복잡한 추론용 |
| Sonnet 5 | `sonnet` | 일상적인 코딩 작업용 |
| Haiku 4.5 | `haiku` | 빠르고 가벼운 작업용 |
| Opus Plan | `opusplan` | 계획은 Opus, 실행은 Sonnet |

모델 목록은 하드코딩하지 않고, SDK의 모델 조회 기능이나 `system/init` 정보로 갱신할 수 있도록 설계합니다.

#### 5.4.4 권한 승인 UI

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| PM-01 | `canUseTool` 콜백이 호출되면 채팅에 승인 카드를 표시합니다. 카드에는 도구명, 대상 파일 또는 명령, Edit의 경우 diff 미리보기가 포함됩니다. | P0 |
| PM-02 | "이번만 허용", "이 대화에서 항상 허용", "거부(사유 입력 가능)"를 선택할 수 있습니다. | P0 |
| PM-03 | 승인을 기다리는 동안 앱 창이 비활성 상태이면 macOS 알림을 보냅니다. | P1 |
| PM-04 | 거부된 요청은 Claude에게 사유와 함께 전달하여 다른 방법을 시도하게 합니다. | P0 |

#### 5.4.5 스킬 사용

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| SK-01 | 입력창에 `/`를 입력하면 사용 가능한 스킬과 커스텀 명령 목록을 자동완성으로 표시합니다. 이름, 설명, 출처(사용자/프로젝트/플러그인)를 보여줍니다. | P0 |
| SK-02 | 스킬을 선택하면 `/skill-name`을 입력창에 삽입하고, 인자를 이어서 입력할 수 있습니다. | P0 |
| SK-03 | 스킬 목록은 세션 초기화 정보(`system/init`)와 `supportedCommands()`에서 가져오고, 세션이 시작되기 전에는 `~/.claude/skills`, `.claude/skills`, 플러그인 폴더를 스캔하여 표시합니다. | P0 |
| SK-04 | 터미널 전용 내장 명령(`/login` 등)은 목록에서 제외하거나 비활성화합니다. | P0 |
| SK-05 | 스킬 관리 화면에서 설치된 스킬의 내용(SKILL.md)을 열람합니다. | P2 |

#### 5.4.6 파일 업로드 (첨부)

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| UP-01 | 클립 버튼, 드래그 앤 드롭, 클립보드 붙여넣기(Cmd+V)로 파일을 첨부합니다. | P0 |
| UP-02 | 이미지(png, jpg, gif, webp)는 base64 image content block으로 메시지에 포함합니다. | P0 |
| UP-03 | 이미지 외 파일(텍스트, PDF, 로그 등)은 앱 데이터 폴더의 대화별 업로드 디렉터리에 복사한 뒤, 그 경로를 메시지에 참조로 넣고 `additionalDirectories`로 읽기 권한을 부여합니다. | P0 |
| UP-04 | 프로젝트 내부 파일을 첨부하면 복사하지 않고 `@상대경로` 형태로 참조합니다. | P0 |
| UP-05 | 첨부 파일을 입력창 위에 썸네일 또는 칩 형태로 표시하고 전송 전에 제거할 수 있습니다. | P0 |
| UP-06 | 첨부 파일 크기를 제한하고(이미지 5MB, 기타 20MB 권장), 초과 시 안내합니다. | P0 |

### 5.5 Git 연동

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| GT-01 | 현재 브랜치, upstream 대비 ahead/behind 수를 상단에 표시합니다. | P0 |
| GT-02 | 변경 파일 목록을 Staged와 Changes로 구분하여 표시합니다. | P0 |
| GT-03 | 파일을 선택하면 Monaco diff 에디터로 변경 전후를 비교합니다 (좌우 분할 또는 인라인). | P0 |
| GT-04 | 파일 단위로 stage, unstage, 변경 취소(discard)를 할 수 있습니다. 변경 취소는 확인 대화상자를 거칩니다. | P0 |
| GT-05 | 커밋 메시지를 직접 입력하거나 "AI 생성" 버튼으로 자동 생성합니다 (5.6절 참고). | P0 |
| GT-06 | 커밋을 실행하고, 결과(커밋 해시, 오류, pre-commit hook 출력)를 표시합니다. | P0 |
| GT-07 | 푸시를 실행합니다. upstream이 없으면 `--set-upstream` 여부를 확인합니다. 인증은 사용자의 기존 SSH 키 또는 credential helper를 사용합니다. | P0 |
| GT-08 | pull(fetch 후 fast-forward)을 지원합니다. | P1 |
| GT-09 | 브랜치 목록 조회, 전환, 새 브랜치 생성을 지원합니다. | P1 |
| GT-10 | 최근 커밋 기록을 목록으로 표시합니다. | P1 |
| GT-11 | 줄 단위(hunk) stage를 지원합니다. | P2 |
| GT-12 | Git 저장소가 아닌 폴더에서는 Git 패널에 `git init` 안내를 표시합니다. | P0 |
| GT-13 | 에디터 거터에 줄 단위 변경(추가/수정/삭제)을 표시하고, 클릭하면 해당 hunk의 diff를 펼칩니다. | P0 |
| GT-14 | 보호 브랜치(`main`, `master`, 설정값)에서 Claude가 파일을 수정하려 하면 경고하고, 대화에서 바로 새 브랜치를 만들 수 있게 합니다. | P0 |
| GT-15 | 줄 단위(hunk) stage를 P2에서 P1로 올립니다 (GT-11). Claude의 여러 변경 중 일부만 커밋하기 위함입니다. | P1 |

**수용 기준**

- force push는 MVP에서 제공하지 않습니다.
- push가 거부되면(non-fast-forward 등) 원인과 권장 조치(pull 후 재시도)를 안내해야 합니다.

### 5.6 커밋 메시지 자동 생성

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| CM-01 | "AI 생성" 버튼을 누르면 staged diff를 바탕으로 커밋 메시지를 생성하여 입력창에 채웁니다. staged 파일이 없으면 먼저 stage를 안내합니다. | P0 |
| CM-02 | 생성 작업은 **메인 대화와 분리된 일회성 headless 호출**로 실행합니다. 도구 사용을 막고(`maxTurns: 1`, 도구 비활성화), 세션을 저장하지 않으며, 구조화 출력(JSON Schema: `title`, `body`)을 사용합니다. | P0 |
| CM-03 | 최근 커밋 10개를 예시로 함께 전달하여 저장소의 기존 커밋 규칙을 따르게 합니다. 기본 규칙은 `[타입] 한국어 제목` 형식입니다. | P0 |
| CM-04 | 커밋 메시지 생성에 사용할 모델과 규칙 프롬프트를 설정에서 지정합니다. 기본 모델은 `haiku` 또는 `sonnet`으로 하여 한도 소모를 줄입니다. | P0 |
| CM-05 | diff가 너무 크면(기본 기준 약 5만 자) 파일별 요약과 통계(`git diff --stat`)로 축약하여 전달합니다. | P0 |
| CM-06 | 생성된 메시지는 사용자가 확인하고 수정한 뒤 커밋하며, 자동으로 커밋하지 않습니다. | P0 |
| CM-07 | 설정에 따라 커밋 메시지 끝에 Co-Authored-By 줄을 추가합니다. | P1 |

### 5.6.1 PR 생성·수정 (v0.2)

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| PR-01 | 원격 URL로 호스트를 판별합니다: `github.com`·GitHub Enterprise → GitHub, 설정에 등록한 Gitea 도메인 → Gitea. | P0 |
| PR-02 | 현재 브랜치에 열린 PR이 있는지 조회하여 Git 패널 상단에 PR 카드(번호, 제목, 상태, 리뷰·체크 요약, 링크)를 표시합니다. | P0 |
| PR-03 | PR이 없으면 "PR 만들기", 있으면 "PR 수정"을 제공합니다. 누르면 **메인 대화에 구조화된 요청을 보내 Claude Code가 작업**합니다 (GitHub: `gh pr create/edit`, Gitea: `tea` CLI 또는 Gitea MCP). | P0 |
| PR-04 | 요청에는 base 브랜치, 저장소의 PR 템플릿(`.github/PULL_REQUEST_TEMPLATE.md`, `.gitea/PULL_REQUEST_TEMPLATE.md`), 커밋 목록, diff 요약, 사용자 규칙(CLAUDE.md의 PR 규칙)을 포함합니다. | P0 |
| PR-05 | 요청 전에 확인 시트에서 base 브랜치, 초안(draft) 여부, 담당자(`--assignee @me`)를 선택합니다. 푸시되지 않은 커밋이 있으면 먼저 푸시를 제안합니다. | P0 |
| PR-06 | 인증은 사용자의 `gh auth`·`tea login`·MCP 설정을 그대로 사용하며, 앱은 토큰을 다루지 않습니다. 인증이 없으면 터미널에서 로그인하도록 안내합니다. | P0 |
| PR-07 | Claude Code의 실행 결과에서 PR URL을 받아 PR 카드를 갱신합니다. | P0 |

**설계 결정**: 앱이 PR API를 직접 호출하지 않고 Claude Code에 맡깁니다. PR 본문 작성이 저장소 규칙과 대화 맥락에 강하게 의존하고, 사용자가 이미 CLI 인증을 갖추고 있기 때문입니다. 앱은 **조회(PR 존재 여부, 상태)만 읽기 전용으로** 수행합니다.

### 5.7 사용량 표시

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| US-01 | 상태 바에 5시간 한도와 주간 한도의 사용률(%)과 초기화 시각을 표시합니다. | P0 |
| US-02 | 사용률이 설정 기준(기본 80%, 95%)을 넘으면 색상을 바꾸고 알림을 표시합니다. | P0 |
| US-03 | 현재 대화의 컨텍스트 사용률, 입력·출력·캐시 토큰 수, 추정 비용(USD)을 표시합니다. | P0 |
| US-04 | 한도에 도달하면 초기화 시각과 함께 안내하고, 사용 가능한 경우 초과 사용(overage) 상태를 표시합니다. | P0 |
| US-05 | 사용량 대시보드에서 일별·모델별 토큰 사용량을 차트로 표시합니다. 로컬 JSONL 기록을 집계합니다. | P1 |
| US-06 | 컨텍스트 사용률이 높으면 `/compact` 실행 또는 새 대화 시작을 제안합니다. | P1 |

**데이터 출처 전략**

| 순위 | 출처 | 제공 정보 | 신뢰도 |
| --- | --- | --- | --- |
| 1 | 스트림의 `rate_limit_event` | 한도 종류, 상태, 초기화 시각, 경고 구간의 사용률 | 공식이지만, 정상 상태에서는 사용률이 생략될 수 있습니다. |
| 2 | `result` 메시지의 `usage`, `modelUsage`, `total_cost_usd` | 턴·세션별 토큰과 추정 비용 | 공식 데이터입니다. |
| 3 | `~/.claude/projects/**/*.jsonl` 집계 | 기간별·모델별 토큰 사용량 | 로컬 데이터로 정확하지만, 한도 대비 비율은 알 수 없습니다. |
| 4 | (실험) 비공개 사용량 조회 방식 | 5시간·주간 사용률 | 비공식이므로 설정에서 켜야 동작하는 실험 기능으로만 제공합니다. |

사용률 값을 받지 못한 경우에는 "정상(여유 있음)"으로 표시하고, 마지막으로 받은 값과 수신 시각을 함께 보여줍니다.

### 5.8 통합 터미널

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| TM-01 | 하단 패널에 프로젝트 루트를 작업 디렉터리로 하는 터미널을 제공합니다 (xterm.js + node-pty). | P0 |
| TM-02 | 사용자의 기본 셸(zsh)과 로그인 환경 변수(PATH 등)를 그대로 불러옵니다. | P0 |
| TM-03 | 터미널 탭을 여러 개 열고 닫을 수 있습니다. | P0 |
| TM-04 | 패널 크기를 조절하고, 단축키(Ctrl+`)로 열고 닫습니다. | P0 |
| TM-05 | Claude의 Bash 도구 카드에서 "터미널에서 다시 실행"을 누르면 새 터미널 탭에서 해당 명령을 실행합니다. | P1 |
| TM-06 | 터미널에서 선택한 출력을 채팅에 첨부합니다. | P1 |

### 5.9 설정

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| ST-01 | `claude` 실행 파일 경로를 자동으로 탐지하고, 수동으로 지정할 수도 있습니다. 버전을 표시합니다. | P0 |
| ST-02 | 로그인 상태를 확인하고, 로그인되지 않았으면 터미널에서 `claude` 로그인을 안내합니다. 앱은 인증 정보를 직접 다루지 않습니다. | P0 |
| ST-03 | 새 대화 기본값(모델, effort, thinking, 권한 모드)을 설정합니다. | P0 |
| ST-04 | 커밋 메시지 생성 모델과 규칙 프롬프트를 설정합니다. | P0 |
| ST-05 | 사용량 경고 기준을 설정합니다. | P1 |
| ST-06 | 테마(라이트/다크/시스템), 에디터 글꼴과 크기를 설정합니다. | P1 |

### 5.10 TypeScript 진단과 TS 서버 재시작 (v0.2)

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| TS-01 | 프로젝트에 `tsconfig.json`이 있으면 Main 프로세스에서 프로젝트의 TypeScript(`node_modules/typescript`, 없으면 번들 버전)로 tsserver를 실행합니다. | P0 |
| TS-02 | 열린 파일의 진단을 에디터 밑줄과 **문제 패널**(하단 패널의 탭)에 표시합니다. 자동완성·리팩터링은 제공하지 않습니다. | P0 |
| TS-03 | 상태 바에 TS 상태(버전, 오류·경고 수, 분석 중, 멈춤)를 표시합니다. | P0 |
| TS-04 | "TS 서버 재시작"을 상태 바 메뉴, ⌘K 명령, 문제 패널 헤더에서 실행합니다. 재시작 중에는 기존 진단을 흐리게 표시하고, 완료되면 교체합니다. | P0 |
| TS-05 | 다음 경우 **자동 재시작**합니다 (설정으로 끌 수 있음): `package.json`·lock 파일·`tsconfig*.json` 변경, `node_modules` 변경, Claude가 패키지 설치 명령을 실행한 직후. | P1 |
| TS-06 | **낡은 진단 감지**: Claude가 파일을 수정한 뒤 30초가 지나도 진단이 갱신되지 않거나, `tsc` 실행 결과(Bash 카드)와 에디터 진단 수가 다르면 "진단이 오래되었을 수 있습니다 · 재시작" 배너를 띄웁니다. | P1 |
| TS-07 | 문제 패널의 오류를 선택해 "Claude에게 고치게 하기"로 대화에 첨부합니다. | P1 |

### 5.11 레이아웃 조절 (v0.2)

| ID | 요구사항 | 우선순위 |
| --- | --- | --- |
| LY-01 | 기본 레이아웃은 **대화 중심**입니다: 사이드 패널 · 대화(가운데) · 검토 패널(에디터·diff) · 하단 패널(터미널·문제). | P0 |
| LY-02 | 모든 패널 경계는 마우스로 드래그해 크기를 조절합니다. 최소 크기 아래로 끌면 접히고, 더블클릭하면 기본 크기로 돌아갑니다. | P0 |
| LY-03 | 패널 크기와 접힘 상태를 프로젝트별로 기억합니다. | P0 |
| LY-04 | 파일을 열거나 diff를 보면 접혀 있던 검토 패널이 자동으로 열리고, `⌘J`로 검토 패널을 토글합니다. | P0 |
| LY-05 | 창 메뉴에 레이아웃 초기화와 프리셋(대화 집중 / 검토 집중 / 균형)을 제공합니다. | P1 |

---

## 6. 화면 구성 (UX)

### 6.1 메인 레이아웃 (v0.2: 대화 중심)

```
┌──────────────────────────────────────────────────────────────────────────┐
│ ● ● ●  my-app ⌄   ⎇ feat/login-form ↑2      [⌘K 검색]      (패널 토글) │
├────┬──────────────┬┬──────────────────────────┬┬─────────────────────────┤
│ 📁 │ 사이드 패널   ││  대화 (가운데, 가변)       ││ 검토 패널 (에디터·diff) │
│ ⎇  │ 탐색기 / Git ││  ☐ 작업 목록 3/5          ││ LoginForm.tsx  diff    │
│ 💬 │ / 대화 목록  ││  👤 로그인 폼 만들어줘     ││  1 import …            │
│ 📊 │              ││  🤖 도구 카드 · 승인 카드  ││                        │
│    │              ││  ▣ 턴 변경 요약 3파일      │├────────────────────────┤
│    │              ││  ╭ 입력창 (떠 있는 캡슐) ╮ ││ 터미널 │ 문제 │ 작업  │
├────┴──────────────┴┴──────────────────────────┴┴─────────────────────────┤
│ 5h 42% │ 주간 23% │ ctx 18% │ TS 5.6 · 오류 0 │ $0.42 │ Claude Code 2.1.278 │
└──────────────────────────────────────────────────────────────────────────┘
        ││ = 드래그로 크기 조절하는 경계 (LY-02)
```

- **액티비티 바**: 탐색기, Git, 대화 목록, 사용량, 설정 사이를 전환합니다.
- **사이드 패널**: 선택한 액티비티의 내용을 표시합니다.
- **대화 (가운데)**: 기본 레이아웃의 주인공입니다. 남는 너비를 모두 차지하고, 본문은 최대 760px로 가운데 정렬합니다.
- **검토 패널**: 에디터 탭, diff, 미리보기. 파일을 열면 자동으로 열리고 접을 수 있습니다.
- **하단 패널**: 검토 패널 아래에 붙는 터미널·문제(TS 진단)·백그라운드 작업 탭입니다.
- **상태 바**: 한도 사용률, 컨텍스트 사용률, TS 상태, 세션 비용, Claude Code 버전을 표시합니다.

### 6.2 Git 패널

```
SOURCE CONTROL                       ⎇ main ↑2
┌─────────────────────────────────────────────┐
│ [feat] 로그인 폼 컴포넌트 추가               │
│                                             │
│ - 아이디/비밀번호 입력 필드 구현             │
└─────────────────────────────────────────────┘
[✨ AI 생성]  [✓ 커밋]  [↑ 푸시]   [커밋 & 푸시]
┌ PR #42 · 열림 · 체크 3/3 · GitHub ─────────┐
│ [feat] 로그인 폼 컴포넌트 추가      [PR 수정] │
└─────────────────────────────────────────────┘
▾ Staged (2)
    Form.tsx        src/components      M   −
    auth.mts        src/api             A   −
▾ Changes (1)
    App.tsx         src/components      M   ↶ +
```

### 6.3 주요 상호작용 원칙

- 파괴적인 작업(변경 취소, 휴지통 이동, 전체 허용 모드)은 반드시 확인 대화상자를 거칩니다.
- Claude가 작업 중이면 채팅 입력창 상단에 진행 상태(현재 도구, 경과 시간)를 표시합니다.
- 모든 주요 기능에 키보드 단축키를 제공합니다 (Cmd+N 새 대화, Cmd+P 파일 검색, Cmd+Shift+G Git, Ctrl+` 터미널, Esc 중단).

---

## 7. 기술 아키텍처

### 7.1 기술 스택

| 영역 | 선택 | 선택 이유 |
| --- | --- | --- |
| 앱 프레임워크 | Electron + electron-vite | 요구사항으로 지정되었고, Node.js로 SDK·node-pty·git을 직접 사용할 수 있습니다. |
| UI | React + TypeScript (`.tsx` / `.mts`) | 개발자에게 익숙한 스택입니다. |
| 상태 관리 | Zustand | 가볍고 불변 업데이트 패턴과 잘 맞습니다. |
| 에디터·diff | Monaco Editor | VS Code와 같은 편집·diff 경험을 제공합니다. |
| 터미널 | xterm.js + node-pty | 사실상 표준 조합입니다. |
| Claude 연동 | `@anthropic-ai/claude-agent-sdk` | 권한 콜백, 세션 조회, 인터럽트를 타입과 함께 제공합니다. |
| Git | `git` CLI 호출 (`simple-git` 래퍼 검토) | 사용자의 SSH·credential 설정과 hooks를 그대로 사용합니다. |
| 파일 감시 | chokidar (또는 `@parcel/watcher`) | 대규모 저장소에서도 안정적으로 동작합니다. |
| 앱 데이터 저장 | JSON 파일 (electron-store) | 부가 정보만 저장하므로 DB가 필요하지 않습니다. |
| 마크다운 렌더링 | react-markdown + shiki | 코드 블록 구문 강조 품질이 좋습니다. |
| 패키징 | electron-builder, macOS 코드 서명과 공증 | 개인용이더라도 Gatekeeper 경고를 줄이기 위해 필요합니다. |

### 7.2 프로세스 구조

```mermaid
flowchart LR
  subgraph Renderer["Renderer (React UI)"]
    UI[채팅 / 탐색기 / 에디터 / Git / 터미널 / 사용량]
  end
  subgraph Preload["Preload (contextBridge)"]
    API[타입이 지정된 IPC API]
  end
  subgraph Main["Main Process (Node.js)"]
    CS[ClaudeService<br/>Agent SDK query]
    GS[GitService<br/>git CLI]
    FS[FileService<br/>fs + watcher]
    TS[TerminalService<br/>node-pty]
    SS[SessionService<br/>listSessions / 메타데이터]
    US[UsageService<br/>rate limit / JSONL 집계]
  end
  CLI[[claude CLI<br/>headless]]
  UI <--> API <--> Main
  CS --> CLI
  SS --> JSONL[(~/.claude/projects/*.jsonl)]
  US --> JSONL
```

- Renderer는 Node.js에 직접 접근하지 않습니다 (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).
- 모든 기능은 Preload에서 노출한 **타입이 지정된 IPC 채널**로만 호출합니다.
- 스트리밍 이벤트는 Main에서 Renderer로 `webContents.send`를 통해 전달합니다.

### 7.3 ClaudeService 설계

- 대화 하나당 하나의 `query()` 인스턴스를 **스트리밍 입력 모드**(`prompt`에 `AsyncIterable<SDKUserMessage>` 전달)로 유지합니다. 사용자가 보내는 후속 메시지는 같은 입력 스트림에 추가합니다.
- 대화를 전환하거나 새 대화를 시작하면 기존 인스턴스를 인터럽트한 뒤 종료하고, 새 인스턴스를 생성합니다 (단일 세션 원칙).
- 주요 옵션 매핑은 다음과 같습니다.

```typescript
// 대화 실행 설정 타입
type ChatConfig = {
  cwd: string;
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  thinking: boolean;
  permissionMode: PermissionMode;
  resumeSessionId?: string;
};

// UI 설정을 SDK 옵션으로 변환
const toSdkOptions = (config: ChatConfig, canUseTool: CanUseTool): Options => ({
  cwd: config.cwd,
  model: config.model,
  effort: config.effort,
  permissionMode: config.permissionMode,
  resume: config.resumeSessionId,
  includePartialMessages: true,
  canUseTool,
  // 구독 로그인 사용을 위해 bare 모드와 API 키 주입을 사용하지 않음
});
```

- `canUseTool` 콜백은 요청 ID를 생성하여 Renderer에 승인 카드를 띄우고, 사용자의 응답이 돌아올 때까지 Promise로 대기합니다.
- 처리할 스트림 메시지 유형은 다음과 같습니다.

| 메시지 | UI 처리 |
| --- | --- |
| `system/init` | 세션 ID, 모델, 도구, 스킬 목록, MCP 서버 상태를 저장합니다. |
| `stream_event` | 텍스트와 thinking을 실시간으로 이어 붙입니다. |
| `assistant` | 완성된 텍스트, thinking, tool_use 블록을 확정합니다. |
| `user` (tool_result) | 도구 카드에 결과를 연결합니다. |
| `system/api_retry` | 재시도 안내를 표시합니다. |
| `rate_limit_event` | UsageService에 전달하여 상태 바를 갱신합니다. |
| `result` | 턴 종료, 토큰, 비용, 오류를 처리합니다. |

### 7.4 데이터 저장

| 데이터 | 위치 | 소유 |
| --- | --- | --- |
| 대화 원본 | `~/.claude/projects/<경로>/<sessionId>.jsonl` | Claude Code (읽기 전용으로 사용) |
| 대화 부가 정보(제목, 보관, 고정) | `~/Library/Application Support/claude-ade/sessions.json` | 앱 |
| 최근 프로젝트, 프로젝트별 설정 | `~/Library/Application Support/claude-ade/config.json` | 앱 |
| 첨부 파일 | `~/Library/Application Support/claude-ade/uploads/<sessionId>/` | 앱 |
| 사용량 집계 캐시 | `~/Library/Application Support/claude-ade/usage-cache.json` | 앱 |

---

## 8. 비기능 요구사항

| 분류 | 요구사항 |
| --- | --- |
| 성능 | 앱 실행 후 3초 이내에 첫 화면을 표시합니다. 메시지 전송 후 첫 토큰은 CLI 단독 실행 대비 300ms 이내의 추가 지연만 허용합니다. |
| 성능 | 긴 대화(메시지 1,000개 이상)에서도 스크롤이 끊기지 않도록 가상 스크롤을 적용합니다. |
| 안정성 | Claude 프로세스가 비정상 종료되면 오류를 표시하고, 같은 세션을 `resume`하여 이어갈 수 있게 합니다. |
| 안정성 | 앱을 종료할 때 실행 중인 턴을 인터럽트하고 자식 프로세스(Claude, pty)를 정리합니다. |
| 보안 | Electron 보안 권장 사항(contextIsolation, sandbox, CSP, 외부 URL은 기본 브라우저로 열기)을 준수합니다. |
| 보안 | 앱은 Claude 인증 토큰을 읽거나 저장하지 않습니다. 인증은 전적으로 Claude Code에 위임합니다. |
| 보안 | 파일 작업 IPC는 열린 프로젝트 경로와 앱 데이터 경로 밖으로 나가지 않도록 경로를 검증합니다. |
| 호환성 | macOS 13 이상, Apple Silicon과 Intel을 지원합니다. Claude Code 최소 지원 버전을 명시하고 실행 시 확인합니다. |
| 유지보수 | SDK와 CLI의 버전 변화에 대응하기 위해, 알 수 없는 스트림 메시지 유형은 무시하고 로그만 남깁니다. `system/init`의 `capabilities`로 기능 지원 여부를 판단합니다. |

---

## 9. 마일스톤

| 단계 | 기간(예상) | 범위 | 완료 기준 |
| --- | --- | --- | --- |
| M0. 기술 검증 | 1주 | Electron + Agent SDK 연동 스파이크, 구독 로그인 동작 확인, `rate_limit_event` 수신 확인, 이미지 첨부 확인, thinking 옵션 동작 확인 | 리스크 R1~R4의 검증 결과 문서화 |
| M1. 골격 | 1주 | 프로젝트 열기, 레이아웃, 파일 트리, Monaco 뷰어, 터미널 | 파일을 열어 보고 터미널을 사용할 수 있음 |
| M2. 채팅 핵심 | 2주 | 스트리밍 채팅, 도구 카드, 권한 승인, 중단, 모델·effort·thinking·권한 모드 선택 | 시나리오 A의 1~4단계 수행 가능 |
| M3. 대화 관리 + 첨부 + 스킬 | 1주 | 새 대화, 대화 목록, 이어가기, 파일 업로드, 스킬 자동완성 | 시나리오 B 수행 가능 |
| M4. Git | 2주 | 변경 목록, diff, stage, 커밋, 푸시, 커밋 메시지 자동 생성, 거터 표시, 턴 변경 요약, PR 생성·수정 | 시나리오 A, E 수행 가능 |
| M4.5 TS 진단 | 0.5주 | tsserver 실행, 문제 패널, 상태 바, 재시작, 자동 재시작 | 시나리오 D 수행 가능 |
| M5. 사용량 + 마감 | 1주 | 상태 바 사용량, 경고, 설정 화면, 패키징과 서명 | MVP 릴리스 |
| M6. 개선 | 이후 | P1 항목, 사용량 대시보드, 병렬 세션 검토 | |

---

## 10. 리스크와 대응

| ID | 리스크 | 영향 | 대응 방안 |
| --- | --- | --- | --- |
| R1 | **구독 로그인을 Agent SDK 기반 앱에서 사용하는 것에 대한 Anthropic 정책.** Anthropic은 서드파티 제품이 Claude.ai 로그인이나 구독 한도를 제공하는 것을 사전 승인 없이 허용하지 않는다는 입장을 밝힌 바 있습니다. | 높음 | 본 제품은 **본인 PC에서 본인 계정으로만 사용하는 개인 도구**로 한정하고, 배포하지 않습니다. 외부 공개로 방향을 바꿀 경우 API 키 방식으로 전환하거나 정책을 재확인해야 합니다. M0 단계에서 최신 이용 약관을 확인합니다. |
| R2 | headless 환경에서 구독 사용률(%)을 항상 얻을 수 있는 공식 방법이 없습니다. `rate_limit_event`는 경고 구간에서만 사용률을 포함하는 것으로 알려져 있습니다. | 중간 | 5.7절의 다중 출처 전략을 적용합니다. 값이 없을 때의 UI 상태를 정의하고, 공식 기능이 추가되면 전환합니다. |
| R3 | CLI·SDK가 빠르게 업데이트되어 메시지 형식이나 옵션이 바뀔 수 있습니다. | 중간 | SDK 버전을 고정하고, 알 수 없는 메시지는 무시합니다. 앱 시작 시 CLI 버전을 확인하고 호환 범위를 벗어나면 경고합니다. |
| R4 | thinking 끄기 옵션의 동작이 모델마다 다릅니다 (Opus 5.5, Fable은 끌 수 없음). | 낮음 | 모델별 지원 매트릭스를 설정으로 관리하고, 미지원 시 UI를 비활성화합니다. |
| R5 | `-p` 모드에서 프로젝트 hooks와 MCP 서버가 신뢰 확인 없이 실행됩니다. | 중간 | WS-03의 자체 신뢰 확인 절차로 보완합니다. |
| R6 | Electron 앱의 메모리 사용량이 커질 수 있습니다 (Monaco, xterm, 긴 대화). | 낮음 | 가상 스크롤, 닫힌 탭의 모델 해제, 터미널 스크롤백 제한을 적용합니다. |
| R7 | 에디터 편집과 Claude의 파일 수정이 동시에 발생하여 충돌할 수 있습니다. | 중간 | ED-03의 충돌 감지와 선택 UI를 제공합니다. |

---

## 11. 오픈 이슈 (추가 결정 필요)

| # | 질문 | 제안 |
| --- | --- | --- |
| Q1 | 제품명을 확정해야 합니다. | 가칭 "Claude ADE"를 사용하되, 상표 문제를 피하려면 다른 이름을 검토합니다. |
| Q2 | 커밋 메시지 기본 규칙을 CLAUDE.md의 `[타입] 한국어 제목` 규칙으로 고정할지, 저장소별 최근 커밋에서 추론할지 결정해야 합니다. | 저장소 커밋에서 추론하되, 추론이 불가능하면 기본 규칙을 사용합니다. |
| Q3 | ~~푸시 이후 PR 생성까지 지원할지~~ | **결정 (v0.2)**: GitHub·Gitea 대상으로 지원. Claude Code가 생성·수정합니다 (5.6.1). |
| Q4 | MCP 서버 관리 화면(목록, 상태, 켜기/끄기)이 필요한지 결정해야 합니다. | MVP에서는 `system/init`의 MCP 상태 표시만 제공합니다. |
| Q5 | 병렬 세션(worktree) 확장 시점을 정해야 합니다. | **결정 (2026-10-20)**: 작업 공간 설계서 `docs/design/PARALLEL-WORKTREE-UX.md` v0.3대로 구현 (P0~P4). |
| Q6 | Gitea 호스트 판별과 도구 선택: `tea` CLI와 Gitea MCP 중 무엇을 기본으로 할지 결정해야 합니다. | 설정에 Gitea 도메인을 등록하고, 사용 가능한 도구를 자동 탐지합니다 (MCP 우선). |
| Q7 | 기존 v0.1 결정 "LSP 비목표"와 TS 진단(5.10)의 경계를 유지할 방법 | 진단·재시작만 제공하고 자동완성·정의 이동은 계속 비목표로 둡니다. |

---

## 12. 참고 자료

- [Claude Code: Run programmatically (headless)](https://code.claude.com/docs/en/headless)
- [Claude Code CLI reference](https://code.claude.com/docs/en/cli-reference)
- [Claude Code model configuration](https://code.claude.com/docs/en/model-config)
- [Claude Code status line (rate_limits 필드)](https://code.claude.com/docs/en/statusline)
- [Claude Agent SDK TypeScript reference](https://code.claude.com/docs/en/agent-sdk/typescript)
- [Feature request: headless 환경의 구독 사용률 노출 (anthropics/claude-code#78476)](https://github.com/anthropics/claude-code/issues/78476)
- [Feature request: SDK 사용자에게 버킷별 사용률 노출 (anthropics/claude-code#50518)](https://github.com/anthropics/claude-code/issues/50518)
- [Desktop Apps for Coding Agents: The 2026 Landscape](https://aidenapp.org/desktop-app-for-coding-agents)
- [Nimbalyst (GitHub)](https://github.com/nimbalyst/nimbalyst)
- [Crystal → Nimbalyst (GitHub)](https://github.com/stravu/crystal)
- [opcode](https://opcode.sh/)
- [Best Claude Code GUI in 2026 (Nimbalyst blog)](https://nimbalyst.com/blog/best-claude-code-gui-tools-2026/)
- [Claude Code usage limits 정리 (TrueFoundry)](https://www.truefoundry.com/blog/claude-code-limits-explained)
