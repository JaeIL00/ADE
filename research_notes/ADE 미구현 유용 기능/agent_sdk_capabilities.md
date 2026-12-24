# Claude Agent SDK · Claude Code 기능 중 claude-ade가 쓰지 않는 것 (2026-12-01 기준)

표기 규칙
- 출처 약어: **d.ts** = [node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts](../../node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts), **tools.d.ts** = [sdk-tools.d.ts](../../node_modules/@anthropic-ai/claude-agent-sdk/sdk-tools.d.ts), **adapter** = [src/hosts/agent/sdk-adapter.mts](../../src/hosts/agent/sdk-adapter.mts), **service** = [src/hosts/agent/claude-service.mts](../../src/hosts/agent/claude-service.mts), **bridge** = [src/hosts/agent/approval-bridge.mts](../../src/hosts/agent/approval-bridge.mts), **host** = [src/hosts/agent/index.mts](../../src/hosts/agent/index.mts), **SDK-CL** = [SDK CHANGELOG](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md), **CLI-CL** = [Claude Code CHANGELOG](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md). 숫자는 줄 번호.
- "미사용(0건)" = `grep -rnF --include='*.mts' --include='*.tsx' -- '<이름>' src`에서 테스트와 `/fake/`를 뺀 결과가 0건 (2026-12-01 작업 트리).
- "0.3.285 지원"은 설치된 타입 정의에 있다는 뜻. 실제 모델 호출로 확인하지는 않음(읽기 전용 조사).

## 설치된 0.3.285는 무엇을 제공하고, 앱은 그중 무엇을 쓰지 않는가

### Takeaway
앱은 query 하나를 스트리밍 입력으로 쓰는 기본 경로(모델·권한 모드·승인·질문·되감기·백그라운드 작업·컨텍스트 분류)는 잘 쓰지만, `Query`의 제어 메서드 약 절반과 세션 함수 대부분, 사내 MCP 도구, 훅 33종 중 32종, 제안·MCP elicitation·대화상자 콜백은 쓰지 않는다. 비용이 낮고 효과가 큰 것은 `applyFlagSettings`(대화 중 effort), `getContextUsage` 상세, `usage_EXPERIMENTAL…`, `permission_denied`/`permission_denials`, `promptSuggestions`, `createSdkMcpServer`, 서브에이전트 기록이다.

### Cited Findings

#### 0. 버전 조합
- 설치 SDK 0.3.285, 번들 CLI 2.1.285(2026-09-29 빌드) — [package.json:42](../../package.json), [manifest.json](../../node_modules/@anthropic-ai/claude-agent-sdk/manifest.json)
- 이 Mac의 `claude --version`은 2.1.322이고, 앱은 번들이 아니라 탐지한 사용자 CLI를 `pathToClaudeCodeExecutable`로 먼저 쓴다(없을 때만 번들). 따라서 CLI 쪽 기능은 2.1.322, 호스트 쪽 API·타입은 0.3.285를 따른다 — host:108-109, adapter:717 부근
- 런타임 내보내기: `query, startup, prewarm(@alpha), tool, createSdkMcpServer, listSessions, getSessionInfo, getSessionMessages, listSubagents, getSubagentMessages, forkSession, renameSession, tagSession, deleteSession, importSessionToStore, InMemorySessionStore, foldSessionSummary, resolveSettings, filterEscalatingDefaultMode, HOOK_EVENTS, EXIT_REASONS, USAGE_*_PREFIXES, ORG_POLICY_LIMIT_PREFIXES, AbortError` — d.ts 전체
- V2 세션 API(`unstable_v2_*`)는 제거됨. 쓰지 말 것 — [SDK-CL](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md)

#### 1. 앱이 이미 쓰는 것 (중복 제안 방지)
- Options: `cwd, model, permissionMode, thinking, effort, includePartialMessages, includeHookEvents, enableFileCheckpointing, perTaskStopAffordance, agentProgressSummaries, settingSources, env, pathToClaudeCodeExecutable, resume, sessionId, resumeSessionAt, additionalDirectories, settings(plansDirectory·outputStyle), systemPrompt(append), canUseTool, hooks(PreToolUse/Bash 하나)` — adapter:688-726, service:92-93, 399
- 일회성 호출 4개(커밋 메시지, 계획 초안, 작업 공간 이름, 리뷰 스킬 추천)에서 `outputFormat(json_schema), maxTurns, tools: [], persistSession:false, settingSources:[]` — [commit-message.mts:84](../../src/hosts/agent/commit-message.mts), [plan-draft.mts](../../src/hosts/agent/plan-draft.mts), [workspace-slug.mts:45-49](../../src/hosts/agent/workspace-slug.mts), [review-skills.mts:99-103](../../src/hosts/agent/review-skills.mts)
- Query 메서드: `interrupt, close, setModel, setPermissionMode, supportedModels, supportedCommands, initializationResult(출력 스타일 이름만), stopTask, backgroundTasks, getContextUsage, rewindFiles, reconnectMcpServer, mcpServerStatus` — service:37-56
- 세션 함수: `listSessions, getSessionInfo, getSessionMessages, forkSession(upToMessageId 포함)` — host:8, 144-147
- 도구 처리: `AskUserQuestion`(preview 포함)과 `TaskCreate/TaskUpdate/TodoWrite`, 권한 모드 5종(`auto` 포함) — bridge:110 부근, [question.mts:41](../../src/shared/domain/question.mts), [agent.mts:15](../../src/shared/domain/agent.mts)
- 핀·보관·제목은 SDK가 아니라 앱 자체 메타로 관리 — [session.mts:58, 91-102](../../src/shared/domain/session.mts)

#### 2. Query 메서드: 미사용 또는 부분 사용
| API (d.ts 줄) | 하는 일 | 0.3.285 | 앱 사용 | 가능해지는 사용자 기능 |
| --- | --- | --- | --- | --- |
| `applyFlagSettings()` (2938) | 세션 중에 플래그 계층 설정 병합. `effortLevel`, `ultracode`, `fastMode`, `outputStyle`, `permissions` 등 | 지원 | 미사용(0건). `chat.setConfig`는 model·permissionMode만(service:598-612), 화면은 "effort·thinking은 다음 대화부터"([ConfigBar.tsx:382](../../src/renderer/features/composer/ConfigBar.tsx)) | 대화 중 effort 즉시 변경, ultracode 토글, 대화 중 출력 스타일 변경 |
| `getContextUsage({detail})` (3023) | 범주 외에 `memoryFiles, mcpTools, agents, skills, systemPromptSections, messageBreakdown(도구별 호출·결과 토큰), autoCompactThreshold, isAutoCompactEnabled, apiUsage`(d.ts 3935-4028) | 지원 | 부분: `categories`와 합계만 변환(adapter:640-665), 나머지 0건 | "무엇이 컨텍스트를 먹나": CLAUDE.md·MCP 도구·스킬별 토큰, 도구 결과별 토큰, 자동 압축까지 남은 양 |
| `usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET()` (3043) | `/usage` 구조화 데이터: 5시간·7일·모델별(`model_scoped`)·추가 사용량, 24시간/7일 `behaviors`(cache_miss, long_context, subagent_heavy…), 스킬·에이전트·플러그인·MCP별 비중(d.ts 4208-4416) | 지원(실험) | 미사용(0건). 앱은 `rate_limit_event`와 자체 JSONL 집계 | 첫 턴 전에도 한도 표시, 모델별 주간 한도, "무엇이 한도를 쓰나" |
| `supportedAgents()` (3006) | 쓸 수 있는 서브에이전트 이름·설명·모델 | 지원 | 미사용(0건) | `@에이전트` 자동완성, 에이전트 선택기 |
| `accountInfo()` (3107) | 로그인 계정·구독 종류 | 지원 | 미사용(0건) | 탭·상태줄에 구독 종류와 로그인 확인 (개인정보 표시 주의) |
| `toggleMcpServer()` (3152) | MCP 서버 켜고 끄기 | 지원 | 미사용(0건). 다시 연결만 있음(service:576) | 대화별 MCP 켜기·끄기, 컨텍스트 절약 |
| `setMcpServers()` (3194) | 대화 중 동적 MCP 추가·제거 | 지원 | 미사용(0건) | 대화 중 도구 묶음 붙이기 |
| `setMcpPermissionModeOverride()` (2871) | 특정 MCP 서버만 더 엄격하게('default'/'auto') | 지원 | 미사용(0건) | 전체 허용 모드에서도 특정 서버는 묻기 |
| `readMcpResource()` (3165, @alpha) + `McpServerStatus.tools[]._meta.ui` (1226-1277) | MCP Apps UI 리소스 읽기, 서버별 도구·주석(readOnly·destructive)·scope·source | 지원(alpha) | 미사용. 앱은 name/status/error만(service:582-590) | MCP 서버 상세 화면, MCP 위젯 |
| `reloadPlugins({holdOnCacheImpact})` (3083), `reloadSkills()` (3091), `reloadOutputStyles()` (3101) | 디스크 변경 반영 | 지원 | 모두 0건 | 스킬·플러그인 편집 뒤 새 대화 없이 반영 |
| `updateSettings()` (2953) | 설정 **파일** 안전 저장 (outputStyle, effortLevel만) | 지원 | 0건(앱의 동명 함수는 앱 설정용) | 기본값으로 저장 |
| `readFile()` (3064) | 세션 파일 시스템에서 읽기 | 지원 | 앱 SDK 호출 없음 | 로컬 앱에는 이점 적음 |
| `reinitialize()` (2988), `seedReadState()` (3129), `streamInput()` (3201) | 재접속·읽기 상태 | 지원 | 0건 | 로컬 stdio 앱에는 이점 적음 |
| `interrupt()` 반환값 `still_queued` (2847) | 중단 뒤에도 실행될 대기 메시지 uuid | 지원 | 반환값 버림(service:570), `still_queued` 0건 | Esc 뒤 "이 대기 메시지는 곧 실행됨" 표시·취소 |
| `rewindFiles()` (3116) | 파일 되감기, dryRun 미리보기 | 지원 | Host에는 `code`·`both`·미리보기까지 구현(service:474, 498)됐지만 **Renderer는 `mode:"conversation"`만 호출**([use-chat-controller.mts:369](../../src/renderer/features/chat/use-chat-controller.mts)), `chat.rewindPreview` 호출 0건 | 파일도 함께 되돌리기(이미 구현된 백엔드에 UI만 연결) |

#### 3. Options: 미사용
| API (d.ts 줄) | 하는 일 | 앱 | 기능 |
| --- | --- | --- | --- |
| `promptSuggestions` (2059) | 턴마다 다음 프롬프트 예측 1개. `result` 뒤 `prompt_suggestion`으로 옴. 첫 턴·계획 모드·오류 뒤·한도 근처에서는 안 옴 | 0건 | 입력창 유령 글 제안. 부모 프롬프트 캐시를 쓰지만 구독 한도에는 포함됨([interactive-mode](https://code.claude.com/docs/en/interactive-mode)) |
| `forwardSubagentText` (1862) | 서브에이전트 글·생각까지 전달 | 0건. 부모가 있으면 본문을 버림(adapter `onAssistantContent`의 `streamed \|\| parent`) | 서브에이전트 대화 펼쳐 보기 |
| `agents`, `agent` (1569, 1553), `AgentDefinition` (38-107) | 코드로 서브에이전트 정의: `model, effort, tools, disallowedTools, skills, memory, background, maxTurns, permissionMode, omitClaudeMd, observer` | 0건 | 앱 내장 리뷰어·검증자, 읽기 전용 메인 에이전트 탭. 단계(정의·구현·검토)별 에이전트 |
| `mcpServers` + `createSdkMcpServer()`/`tool()` (1950, 608, 9644) | 프로세스 안 MCP 도구 | SDK 옵션으로는 0건(15건은 신뢰 화면) | Claude가 앱을 직접 조작: 편집기 열기, 터미널 출력·진단 읽기, 작업 단계 갱신, 병합 준비 상태 조회 |
| `hooks` (1723) | 콜백 훅 33종 | PreToolUse/Bash 하나만(service:92) | 4절 참고 |
| `onElicitation` (1744) | MCP 서버의 폼·URL 인증 요청. 없으면 **자동 거절** | 0건 | MCP 로그인·입력 폼 |
| `onUserDialog` + `supportedDialogKinds` (1758, 1780) | CLI 차단 대화상자(예: `refusal_fallback_prompt`). 선언하지 않으면 아예 안 옴 | 0건 | 거부 시 다른 모델로 다시 시도 선택 |
| `sandbox` (2181) | Bash 샌드박스(macOS Seatbelt) 파일·네트워크 제한 | SDK 옵션 0건(1건은 Electron 창) | 탭별 샌드박스 토글. 0.3.325부터 자동 승인은 명시해야 함(아래) |
| `fallbackModel` (1677) | 과부하 시 대체 모델(쉼표 목록, 턴마다 본 모델부터 다시 시도) | 0건 | 과부하 때 자동 대체 |
| `maxBudgetUsd` (1925) | 예상 비용 상한, `error_max_budget_usd` | 0건 | 자동 작업의 안전 상한. 구독에서는 실제 청구가 아닌 추정값 기준 |
| `taskBudget` (1933, @alpha) | 모델이 남은 토큰을 알고 마무리하게 함 | 0건 | 긴 자율 작업 예산 |
| `planModeInstructions` (1988) | 계획 모드 본문 교체 | 0건 | 앱의 "정의 단계" 전용 계획 절차 |
| `permissionPrompts: 'none'` (2007) | 물을 사람이 없을 때 즉시 거부(분류기는 유지) | 0건 | 무인 실행 탭 |
| `projectConfigRoot` (1534) | 워크트리에서 설정·훅·스킬을 **신뢰한 원래 체크아웃**에서 읽음 | 0건 | 워크트리 중심 앱에 적합: 남의 브랜치가 가져온 훅·`.mcp.json`을 실행하지 않음 |
| `resumeDropsTurn` (2139) | 되감기가 의도한 턴 외의 항목을 버리면 거부 | 0건 | 되감기 때 대기 메시지·작업 알림 유실 방지 |
| `plugins` (2022), `skills` (2262) | 로컬 플러그인 주입, 스킬 화이트리스트 | 0건 | 앱 번들 플러그인, 탭별 스킬 제한 |
| `startup()`(9457) / `prewarm()`(2812, @alpha) | CLI 미리 띄우기 | 0건 | 새 탭 첫 응답 단축 |
| `toolConfig.askUserQuestion.previewFormat:'html'` (1697, 9654) | 질문 미리보기를 HTML로 | 0건(markdown preview는 사용) | UI 시안 비교 질문 |
| `thinking.display` (9618-9643), `settings.showThinkingSummaries` (d.ts 9066) | 생각 요약 표시 방식 | 0건. `{type:'adaptive'}`만 넘김(adapter:696-700) | 생각 본문 요약 표시 |
| `betas`(1709), `verbatimPrompts`(1886), `sessionStore`(1822, @alpha), `spawnClaudeCodeProcess`(2431), `debugFile`(2275)·`stderr`(2280), `toolAliases`, `disallowedTools`, `strictMcpConfig`, `managedSettings`, `title`(2409), `forkSession` 옵션 | 개별 용도 | 전부 0건 | `stderr/debugFile`은 "대화가 멈췄습니다" 진단, `spawnClaudeCodeProcess`는 컨테이너·원격 실행, `title`은 작업 이름 지정. `betas`의 1M은 Sonnet 4/4.5 전용이라 이점 없음 |
| `SDKUserMessage.priority` ('now'\|'next'\|'later'), `shouldQuery:false`, `pasted_content`/`inline_pastes`, `origin` (6158-6240) | 끼어들기 시점, 턴 없이 문맥만 추가, 붙여넣기 표시, 사람이 친 입력 표시 | 0건. 메시지는 text·image 블록만([input-queue.mts](../../src/hosts/agent/input-queue.mts)) | "지금 끼어들기/다음 턴" 선택, `!` 명령 결과를 턴 없이 추가, PDF `document` 블록 첨부 |

#### 4. 훅 이벤트 33종 (`HOOK_EVENTS`, d.ts 952)
`PreToolUse, PostToolUse, PostToolUseFailure, PostToolBatch, Notification, UserPromptSubmit, UserPromptExpansion, SessionStart, SessionEnd, Stop, StopFailure, SubagentStart, SubagentStop, PreCompact, PostCompact, PreModelSwitch, PostModelSwitch, PermissionRequest, PermissionDenied, Setup, TeammateIdle, TaskCreated, TaskCompleted, Elicitation, ElicitationResult, ConfigChange, WorktreeCreate, WorktreeRemove, InstructionsLoaded, CwdChanged, FileChanged, DirectoryAdded, MessageDisplay`
- 앱이 콜백으로 등록한 것은 `PreToolUse`(Bash 병합·승인 차단) 하나 — service:78-93
- 효과가 큰 미사용 훅: `Stop`(입력에 `last_assistant_message`, `background_tasks`, **`session_crons`**; `additionalContext`로 계속시킬 수 있음, d.ts 9474-9500) → 검증 통과 전 멈춤 방지·예약 목록. `PreCompact/PostCompact` → 압축 전에 작업 단계 보존. `InstructionsLoaded` → 어떤 CLAUDE.md·규칙이 읽혔는지. `ConfigChange` → 설정 변경 알림. `WorktreeCreate/Remove` → 에이전트 격리 워크트리를 앱 규칙으로 생성. `CwdChanged` → Claude가 `EnterWorktree`했을 때 파일 탐색기 동기화. `PermissionDenied`, `PreToolUse.updatedInput`/`permissionDecision:'defer'`, `SessionStart.initialUserMessage·sessionTitle·watchPaths` — d.ts 2454, 2735, 6434, 9849

#### 5. 세션 함수 미사용
- `renameSession`, `tagSession`, `deleteSession`(d.ts 3244, 9575, 665): 0건. 앱 제목·보관은 자체 저장이라 CLI `/resume`과 공유되지 않음 — [session.mts:100](../../src/shared/domain/session.mts)
- `listSubagents`, `getSubagentMessages`(1145, 932): 0건. 지난 대화 다시 보기에서 `parent_tool_use_id`가 있으면 제외 — [replay.mts:24](../../src/hosts/agent/replay.mts) → 지난 서브에이전트 기록 열람이 가능해짐
- `resolveSettings`(3300): 0건 → 설정 출처(`ProvenanceEntry`)별 "이 값은 어디서 왔나" 화면
- `getSessionMessages`의 `includeSystemMessages`(900): 미사용 → 다시 열 때 시스템 항목 복원 — [sessions.mts](../../src/hosts/agent/sessions.mts)

#### 6. 타입에는 없지만 런타임에 있는 것 (내부 API, 사용 비권장)
- sdk.mjs에 존재하지만 d.ts에서 제거된 메서드: `askSideQuestion`(/btw), `generateSessionTitle`, `cancelAsyncMessage`, `getSettings`, `enableRemoteControl`, `launchUltrareview`, `getHooksListing`, `listPermissionRules`, `enableChannel`, `getMemoryDialog`, `setPromptSuggestionsPaused`, `submitFeedback`, `mcpAuthenticate`, `setCwd`, `getPlan`, `exportConversation` — 이름별로 d.ts 0건·[sdk.mjs](../../node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs) 1건 이상 확인
- 일부는 제어 요청 타입만 공개됨: `SDKControlCancelAsyncMessageRequest`(3865), `SDKControlGetHooksListingRequest`(4034), `SDKControlListPermissionRulesRequest`(4580), `SDKControlRenameSessionRequest`(4908) — d.ts. `cancel_async_message`는 CHANGELOG에 공개된 기능이나 `Query` 메서드 타입은 없음 — SDK-CL

### Inferences
- **ultracode 키워드**: SDK 앱이 사람 입력에 `origin:{kind:"human"}`을 찍어야만 키워드가 작동한다([workflows](https://code.claude.com/docs/en/workflows)). 앱은 `origin`을 찍지 않으므로(input-queue.mts) 지금은 키워드로 워크플로가 시작되지 않는다.
- **비용 표시 오류 가능성(코드 확인, 실행 미확인)**: SDK 0.3.277부터 이어 연 세션의 `total_cost_usd`는 이전 턴 누계에서 시작한다([SDK-CL](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md), d.ts의 `total_cost_usd` 주석). 앱은 시작할 때마다 `costSoFar: 0`(adapter:74, service:405)이고 첫 결과에서 차감하므로(adapter:417), 이어 연 뒤 첫 턴에 과거 비용 전체가 한 턴 비용으로 보일 수 있다.
- **턴 합치기**: 가까이 보낸 메시지는 한 턴으로 합쳐질 수 있고 `user_message_uuids`로 알려 준다(d.ts 5423-5440). 앱은 메시지마다 `pendingUser`를 1씩 늘리고 init마다 하나만 줄이며(adapter:81, `onInit`), `user_message_uuid*`를 읽지 않는다. 합쳐지면 다음 자동 턴이 사용자 턴으로 보이거나 되감기 지점이 어긋날 수 있다.
- 우선순위 제안(효과/비용): ① `applyFlagSettings`(effort 즉시) ② 컨텍스트 상세 ③ 권한 거부 표시 ④ 파일 되감기 UI 연결 ⑤ `createSdkMcpServer`로 앱 도구 ⑥ `promptSuggestions` ⑦ 서브에이전트 기록 ⑧ `usage_EXPERIMENTAL…` ⑨ `onElicitation` ⑩ `projectConfigRoot`.

### Gaps
- `thinking.display`를 생략했을 때 구독 세션의 최신 모델에서 생각 본문이 실제로 비는지 확인하지 못함(모델 호출 금지). 문서는 interactive 세션이 기본적으로 redacted thinking을 받는다고만 설명 — [model-config](https://code.claude.com/docs/en/model-config).
- `taskBudget`(@alpha, beta 헤더)이 구독 OAuth에서 허용되는지 문서에서 찾지 못함.

## 받지만 화면에 드러내지 않는 메시지·필드는 무엇인가

### Takeaway
어댑터는 `SDKMessage` 중 system 하위 14종과 최상위 5종만 변환하고 나머지는 이름만 한 번 로그에 남기고 버린다(adapter `default:` 두 곳, service:209). 특히 `permission_denied`, `informational`, `tool_progress`, `active_goal`, `model_refusal_*`, `conversation_reset`, `commands_changed`가 버려진다.

### Cited Findings

#### 1. 통째로 버려지는 메시지 (adapter:462-640의 case에 없음, 각 이름 0건)
| type/subtype (d.ts) | 내용 | 화면에 내면 |
| --- | --- | --- |
| `system/permission_denied` (5457) | auto 분류기·규칙·dontAsk가 묻지 않고 거부한 도구, 사유 | auto 모드에서 "왜 막혔나" 카드. `auto`를 제공하면서 거부 근거가 없음 |
| `system/informational` (5183) | 경고·제안(Stop 훅 차단, 새 버전에서는 설정 파일 미적용·관리 훅 실패 등) | 경고 배너 |
| `system/notification` (5408) | CLI 알림 큐(우선순위) | 토스트 |
| `tool_progress` (6053) | 실행 경과 초, 서브에이전트 **API 재시도 중**(`subagent_retry`) | 긴 도구 경과 시간, 서브에이전트 멈춤 이유 |
| `tool_use_summary` (6074) | 앞선 도구 묶음 요약 | 접힌 도구 그룹 제목 |
| `system/commands_changed` (3717) | 명령 목록 변경 | 자동완성 즉시 갱신 |
| `conversation_reset` (5065) | `/clear`, 계획 종료 후 초기화 | 화면 초기화. 지금은 `/clear`를 보내도 화면이 모름(추론) |
| `system/model_refusal_fallback`·`_no_fallback` (5355, 5392) | 거부 후 모델 전환, 회수된 메시지 uuid | 모델 바뀜 표시, 철회된 답 제거 |
| `system/local_command_output` (5213) | `/usage` 같은 로컬 명령 출력 | 명령 결과 표시 |
| `system/memory_recall` (5248) | 불러온 메모리 파일 | "기억을 사용함" 표시 |
| `active_goal` (3560; 유니온에는 없음) | `/goal` 조건·반복 수·마지막 사유 | 목표 진행 칩 |
| `system/session_state_changed` (5795) | `idle/running/requires_action` 권위 신호 | 탭 상태 정확도 |
| `prompt_suggestion` (5564) | 옵션을 켜야 옴 | 입력 제안 |
| `auth_status` (3681), `system/plugin_install` (5551), `system/elicitation_complete` (5093), `system/files_persisted` (5102), `system/hook_progress` (5142), `system/worker_shutting_down` (6322), `system/mirror_error` (5339), `control_request_progress` (4940) | 상태성 | 낮음. `hook_progress`는 느린 훅의 중간 출력 |

#### 2. 메시지는 쓰지만 버리는 필드
| 메시지 | 버리는 필드 | 근거 |
| --- | --- | --- |
| `result` | `permission_denials`, `modelUsage`(창 크기만 사용), `queued_turn_count`, `terminal_reason`의 구체 값(`prompt_too_long`, `blocking_limit`, `stop_hook_prevented`, `budget_exhausted`…), `num_turns`, `ttft_ms`, `fast_mode_state`, `origin`, `local_command` | adapter `onResult`·`endingOf`·`contextOf`; d.ts 5672-5745, 9613 |
| `result.usage`를 턴 토큰으로 사용 | SDK 주석: 메인 루프만이며 서브에이전트 제외, `modelUsage`가 맞는 집계 | adapter `usageOf`; d.ts 5672 이하 |
| `system/init` | `plugins`, `plugin_errors`, `skills`, `agents`, `output_style`, `terminal_slash_commands`, `capabilities`, `fast_mode_*`, `apiKeySource`, `view_mode` | adapter `onInit`(135-150); d.ts 5843-5920 |
| `system/init` 중 변환했지만 화면이 안 읽음 | `tools`, `slashCommands`, `cliVersion`은 스토어에 저장만 되고 읽는 곳 없음 | [chat.mts:547-549](../../src/renderer/stores/chat.mts), Renderer 검색 |
| `task_started` | `workflow_name`, `prompt`, `spawn_depth` | adapter:522-538; d.ts 5982 |
| `task_updated` | `error`, `description`, `end_time`, `total_paused_ms` | adapter:540-550; d.ts 6018 |
| `task_notification` | `reason:'worker_restart'`, `resource_links` | adapter:562-579; d.ts 5927 |
| `api_retry` | `no_response`(대기 시간) | adapter:592; d.ts 3576 |
| `rate_limit_event` | `seven_day_opus/sonnet/overage_included` 구분(화면은 주간/5시간 두 가지), `surpassedThreshold`, `overageDisabledReason`, `errorCode:'credits_required'`, `canUserPurchaseCredits`, `limitScope` | adapter `toRateLimitInfo`; d.ts 5587; [use-limit.mts:31](../../src/renderer/features/usage/use-limit.mts) |
| `canUseTool` options | `agentID`(서브에이전트 요청 표시), `mcpServer{name,source}`, `blockedPath`, `description`, **`defaultToNo`**, **`suppressAlwaysAllowRule`**, `matchedAskRule` | bridge:13-20; d.ts 213-303 |
| `user.tool_use_result` | 도구별 구조화 출력. TaskCreate id만 사용. `structuredPatch`(Edit/Write), Bash `gitOperation`(커밋·푸시·PR), `timedOutAfterMs`, `persistedOutputPath` 등 버림 | adapter `onUser`; tools.d.ts 3287, 3315, 3331, 3408 |
| `user` 일반 본문·`origin` | `tool_result` 블록만 변환 → 동료 세션 메시지(`peer`)·채널·예약 실행(`scheduled-trigger`)이 왜 시작됐는지 표시 안 됨 | adapter `onUser`; d.ts 5278 |
| `assistant.error` | 5종만 실패 카드로, `rate_limit`, `verification_required` 등은 일반 처리 | adapter `FAILURE_OF`; d.ts 3679 |
| 도구 카드 | `ReportFindings`, `Workflow`, `Monitor`, `CronCreate`, `ScheduleWakeup`, `EnterWorktree`, `SendMessage`, `Artifact`, `ProposeGoal`, `PushNotification` 전용 처리 0건 → `other` | [tool.mts](../../src/shared/domain/tool.mts) `toToolCall`, [tool-summary.mts:17-30](../../src/renderer/features/chat/tool-summary.mts) |
| `ModelInfo` | `supportsAutoMode`, `resolvedModel` 미사용. `supportsFastMode`는 저장만 되고 화면에서 안 씀 | [models.mts:96](../../src/shared/domain/models.mts); d.ts 1384-1419 |

### Inferences
- `defaultToNo`와 `suppressAlwaysAllowRule`은 CLI가 "한 키로 승인하게 하지 말라"·"항상 허용을 보이지 말라"고 명시한 안전 힌트인데 앱이 무시한다. 기능이라기보다 안전 결함에 가깝다(R3 작업의 "항상 허용"은 앱 자체 규칙으로 이미 막음).
- (호스트가 요청해 켤 수 있다는 전제) `ReportFindings`(file, line, summary, failure_scenario, verdict, outcome; tools.d.ts 1036-1070)를 파싱하면 `/code-review` 결과를 편집기 줄 주석과 병합 준비 카드에 바로 연결할 수 있다.
- Bash `gitOperation`은 앱이 폴링하지 않고도 커밋·푸시·PR 생성을 감지하게 해 준다.

### Gaps
- 사용자 CLI 2.1.322가 0.3.285 타입에 없는 메시지를 얼마나 보내는지는 실행해야 알 수 있음(앱 로그 "무시한 SDK 메시지"로 확인 가능).

## 최근 6개월(2026-06 ~ 11) Claude Code 기능 중 무엇이 해당하고, SDK 호스트가 구독 로그인으로 쓸 수 있는가

### Takeaway
SDK에서 바로 되는 것은 auto 모드, 동적 워크플로(승인 필요), `/goal`, `/code-review`(로컬), Monitor·백그라운드 작업, 세션 예약(`/loop`·`CronCreate`), 스킬·플러그인, advisor, 세션 간 메시지, mods의 훅이다. 안 되는 것은 agent teams, `/ship`·`/steward`, computer use, mods 그리기이고, 예약 작업(routines)·ultrareview는 클라우드에서 돈다.

### Cited Findings
기간 기준: CLI 2.1.160 = 2026-06-01, 2.1.333 = 2026-11-30 (npm `time` 메타데이터, [npm](https://www.npmjs.com/package/@anthropic-ai/claude-code))

| 기능 | SDK 호스트 + 구독 로그인 | 근거 | 앱 현황 → 가능한 기능 |
| --- | --- | --- | --- |
| **auto mode** | 가능. `permissionMode:'auto'`. 2.1.283부터 터미널·VS Code의 기본 시작 모드. 모델 지원 필요 | [permission-modes](https://code.claude.com/docs/en/permission-modes), d.ts 2471 | 모드 선택은 있음. 거부 사유 표시(`permission_denied`), `supportsAutoMode` 확인이 없음 |
| **동적 워크플로 / ultracode** | 가능. 유료 플랜 전체(Pro는 `/config`에서 켜야 함). SDK에서는 묻지 않고 일반 권한 평가 → `canUseTool` 승인으로 시작 | [workflows](https://code.claude.com/docs/en/workflows) | `Workflow` 0건. 워크플로 진행 화면(`workflow_name`, `task_type:'local_workflow'`), ultracode 토글(`applyFlagSettings({ultracode:true})`), 크기 지침(`workflowSizeGuideline`). 구독 한도를 많이 씀 |
| **`/goal`** (목표까지 계속) | 가능. 비대화형·데스크톱에서 동작한다고 명시 | [goal](https://code.claude.com/docs/en/goal) | `ProposeGoal`·`active_goal` 0건. 작업 완료 조건을 goal로 걸고 진행 칩 표시. 문서상 비대화형은 유휴 중 자동 점검이 없음 |
| **`/loop`, `CronCreate`, `ScheduleWakeup`** (세션 예약) | 프로세스가 살아 있는 동안 가능. `--resume` 때 복원, 반복은 30일(2.1.330 이후) | [scheduled-tasks](https://code.claude.com/docs/en/scheduled-tasks), CLI-CL 2.1.330 | 0건. 예약 목록 UI는 `Stop` 훅의 `session_crons`로. **앱의 유휴 정지와 충돌**(아래 추론) |
| **Desktop scheduled tasks** | Claude Desktop 앱 자체 기능. SDK에는 로컬 호스트가 자기 예약 실행을 선언하는 길이 있음: `CLAUDE_CODE_HOST_SCHEDULED_RUN=1` + `origin.subkind:'scheduled-trigger'` | [desktop-scheduled-tasks](https://code.claude.com/docs/en/desktop-scheduled-tasks), d.ts 5278 이하 | 앱이 직접 cron을 돌려 "예약 작업" 탭 구현 가능 |
| **Cloud scheduled tasks (구 routines, `/schedule`)** | 클라우드 전용 실행. claude.ai 구독 필요. `RemoteTrigger` 도구로 관리 | [routines](https://code.claude.com/docs/en/routines), [tools-reference](https://code.claude.com/docs/en/tools-reference) | 0건. 앱은 링크·목록 정도 |
| **Remote Control** | 구독 전용(API 키 불가). 문서는 "VS Code 확장이나 Agent SDK 앱이 호스팅한 세션"을 언급(그 세션은 포크 불가). 공개 타입에는 켜는 메서드가 없고, 런타임 `enableRemoteControl`은 비공개, `/bridge`는 `@alpha` | [remote-control](https://code.claude.com/docs/en/remote-control), [bridge.d.ts](../../node_modules/@anthropic-ai/claude-agent-sdk/bridge.d.ts) | 0건. 안전한 길은 터미널에서 `claude remote-control`을 별도 실행 |
| **agent teams** | **불가**: 비대화형·Agent SDK 세션에서는 팀원을 만들지 않고 일반 서브에이전트로 실행 | [agent-teams](https://code.claude.com/docs/en/agent-teams), [claude-code-features](https://code.claude.com/docs/en/agent-sdk/claude-code-features) | 제외. `TeammateIdle` 훅도 무의미 |
| **세션 간 메시지** (`SendMessage`, 2.1.224+) | `-p` 세션도 받은 편지함 소켓을 열어 수신 가능. 승인 창을 못 띄우므로 보류되면 5분 뒤 만료, `crossSessionInbound:'accept'`로 무인 수신 | [cross-session-messaging](https://code.claude.com/docs/en/cross-session-messaging) | 0건. 작업 공간 탭끼리 위임·완료 알림. 동료 메시지(`origin.kind:'peer'`) 표시가 먼저 필요 |
| **백그라운드 세션 / agent view** | `--bg`는 `-p`와 함께 못 씀(대화형 전용). 단 `claude agents --json --all`은 외부 프로그램이 상태를 읽는 공식 방법 | [agent-view](https://code.claude.com/docs/en/agent-view) | 0건. 앱 밖 터미널·백그라운드 세션을 층 1 그리드에 읽기 전용으로 |
| **서브에이전트 포크·백그라운드** | 가능. 2.1.302부터 `subagent_type:"fork"`가 SDK에서도 기본 켜짐 | SDK-CL 0.3.302 | 작업 목록은 있음. 포크 표시 없음 |
| **Monitor 도구** | 가능(백그라운드 명령의 출력 줄마다 Claude에 전달, WebSocket도) | [tools-reference](https://code.claude.com/docs/en/tools-reference), tools.d.ts 2950 | 0건. 개발 서버 로그·CI 감시를 작업 목록에 전용 표시 |
| **워크트리** | `EnterWorktree/ExitWorktree` 도구, `settings.worktree{baseRef, symlinkDirectories, sparsePaths, bgIsolation}`(d.ts 7095-7120), SDK 재개 때 격리 복귀 | [worktrees](https://code.claude.com/docs/en/worktrees) | 앱은 자체 워크트리. 서브에이전트 격리(`isolation`)와 경로 동기화 미처리 |
| **`/code-review`(로컬)** | 가능. SDK에서는 앞에서 기다리며 결과를 응답에 포함. `--fix`, `--comment`, `--max-findings` | [code-review-local](https://code.claude.com/docs/en/code-review-local) | 앱은 스킬 이름 설정만. `ReportFindings` 구조화 표시가 빠짐(호스트가 findings list를 요청해야 이 도구가 쓰임, Gaps 참고). 문서는 `REVIEW.md`를 읽지 않는다고 하나 2.1.333 CHANGELOG는 로컬 리뷰가 기본 브랜치의 루트 `REVIEW.md`를 따른다고 함(**불일치**, CHANGELOG가 더 최신) |
| **`/simplify`, `/verify`, `/security-review`, `/batch`** | 스킬이라 명령 전송으로 가능(세션 `slash_commands`에 있을 때) | [commands](https://code.claude.com/docs/en/commands), [agent-sdk/skills](https://code.claude.com/docs/en/agent-sdk/skills) | 명령 메뉴로 노출됨. 병합 준비 단계의 버튼으로 연결 가능 |
| **ultrareview** | 클라우드. `claude -p '/code-review ultra'`는 결과를 기다리지 않음 → `claude ultrareview` 하위 명령 사용. Pro/Max/Ultra 무료 3회 뒤 사용 크레딧 | [ultrareview](https://code.claude.com/docs/en/ultrareview) | 0건. 사용자 확인을 받은 뒤 하위 명령 실행 가능 |
| **`/ship`, `/steward`** (2.1.330+) | **불가**: 사람이 직접 친 줄에서만 시작, `claude -p`나 프로그램에서는 시작 안 함 | [ship-command-troubleshooting](https://code.claude.com/docs/en/ship-command-troubleshooting) | 앱의 병합 준비 흐름으로 대체 |
| **Claude in Chrome** | `/login` 구독 필요(API 키·setup-token 불가), `--chrome` | [chrome](https://code.claude.com/docs/en/chrome) | 0건. SDK 세션 지원 문구는 찾지 못함 |
| **computer use** | **불가**: 대화형 세션 필요, `-p` 불가 | [computer-use](https://code.claude.com/docs/en/computer-use) | 제외 |
| **Artifacts** | 구독 `/login` 필요. Agent SDK·`-p`에서는 **기본 꺼짐** | [artifacts](https://code.claude.com/docs/en/artifacts) | 0건. `settings.enableArtifact`(d.ts `Settings`)가 SDK에서 켜는 방법인지 미확인 |
| **Channels** (연구 미리보기) | claude.ai 또는 Console 인증. 개인 Pro/Max는 세션마다 `--channels`로 켬, `-p`에서도 실행(질문·계획 승인 도구는 꺼짐). Bun 필요 | [channels](https://code.claude.com/docs/en/channels) | 0건. `extraArgs`로 넘길 수는 있으나 질문 도구를 잃는 부작용 |
| **Plugins** | 가능(`settingSources`, `plugins`, `reloadPlugins`) | [agent-sdk/plugins](https://code.claude.com/docs/en/agent-sdk/plugins) | 설치 플러그인 스킬 목록만 읽음. 오류(`plugin_errors`)·다시 읽기 없음 |
| **Mods** (2.1.287 도입, 문서상 2.1.321+) | SDK에서 **훅은 실행, 그리기는 안 됨** | [mods overview](https://code.claude.com/docs/en/plugins/mods/overview) | 사용자가 설치한 mod가 앱에서도 도구 호출을 바꿀 수 있는데 표시가 없음 |
| **Skills** | 가능. MCP 서버 스킬은 2.1.332 베타 | [agent-sdk/skills](https://code.claude.com/docs/en/agent-sdk/skills), CLI-CL | 사용 중. `reloadSkills`·`commands_changed` 미사용 |
| **advisor** | 가능. SDK에서 `/advisor <model>` 텍스트 형식(2.1.260+), `advisorModel` 설정 | [advisor](https://code.claude.com/docs/en/advisor) | 0건. 모델 옆 "조언 모델" 선택. 실험 기능 |
| **fast mode** | 비대화형은 `settings:{fastMode:true}`로 시작한 세션에서만. 구독은 **사용 크레딧을 켜야** 하고 그 크레딧에서 과금 | [fast-mode](https://code.claude.com/docs/en/fast-mode) | 값만 저장. 추가 과금이라 확인 절차 필요 |
| **사용 한도 자동 이어가기** (2.1.234+) | 대화형 세션 + 구독에서 기본 켜짐. SDK 세션 동작은 문서에 없음 | [interactive-mode](https://code.claude.com/docs/en/interactive-mode), d.ts 9159 | 앱은 풀릴 때 알림만([use-limit.mts](../../src/renderer/features/usage/use-limit.mts)). 호스트가 `rejected`+`resetsAt`로 직접 이어 보내기 구현 가능 |
| **prompt suggestions** | 가능(SDK 옵션) | d.ts 2059 | 0건 |
| **`/btw` 곁가지 질문** | 명령은 터미널 오버레이. 공개 SDK 메서드 없음(런타임 `askSideQuestion`만) | [commands](https://code.claude.com/docs/en/commands), sdk.mjs | 0건. 공개 API만으로는 `forkSession`+도구 없는 일회성 query로 대체 |
| **voice** | 터미널 기능, Claude.ai 계정 필요, 음성 전사 서비스. SDK 표면 없음 | [voice-dictation](https://code.claude.com/docs/en/voice-dictation) | `getUserMedia` 0건. macOS 받아쓰기로 대체 |
| **메모리(auto memory / dream)** | 가능(설정) | d.ts 9054, 9062 | `memory_recall` 0건. `#`로 CLAUDE.md에 추가하는 기능만 있음 |
| **checkpoint/rewind** | 가능 | d.ts 3116 | 백엔드만(위 표) |
| **sandbox** | 가능 | d.ts 2181, [sandboxing](https://code.claude.com/docs/en/sandboxing) | 0건 |
| **Code Mode** (2.1.323 실험) | 사용자 CLI 2.1.322보다 새 버전. SDK 지원 여부 문구 못 찾음 | [code-mode](https://code.claude.com/docs/en/code-mode), CLI-CL 2.1.323 | 해당 없음 |
| **Claude Code 클라우드, PR Steward, Claude Approvals, 관리형 Code Review, Claude Ship** | 클라우드/GitHub App 제품 | [문서 색인](https://code.claude.com/docs/llms.txt) | SDK 대상 아님 |
| **PushNotification** | 로컬 세션 데스크톱 알림, 휴대폰 푸시는 Remote Control 또는 클라우드 필요 | [tools-reference](https://code.claude.com/docs/en/tools-reference) | 0건. 앱이 도구 호출을 받아 macOS 알림으로 표시 가능 |

### Inferences
- **예약·목표와 유휴 정지의 충돌**: 앱은 보이지 않는 작업 공간이 10분 동안 응답·승인·백그라운드 작업이 없으면 CLI를 닫는다([idle-park.mts](../../src/hosts/agent/idle-park.mts), `IDLE_PARK_MS=600_000`). 판단에 `session_crons`·예약 깨우기가 들어가지 않으므로 `/loop`·`CronCreate`·`ScheduleWakeup`은 정지되면 실행되지 않는다. 예약 기능을 넣으려면 이 조건을 먼저 고쳐야 한다. 지금도 Claude가 스스로 예약하면 조용히 사라질 수 있다.
- CLI 2.1.333부터 SDK 세션은 호스트가 사라지면 백그라운드 명령·모니터·깨우기도 끝난다(CLI-CL 2.1.333). 앱 종료 뒤에도 이어지는 작업은 클라우드 예약이나 별도 프로세스가 필요하다.
- 무인 작업의 구독 한도 소모가 가장 큰 제약이므로 워크플로·ultracode·fast mode에는 예산 표시가 함께 있어야 한다.

### Gaps
- Chrome 연동, Artifacts 활성화, `autoContinueAtUsageLimit`이 SDK(stream-json) 세션에서 실제로 동작하는지 공식 문구를 찾지 못함. 실행 스파이크 필요.
- `ReportFindings`를 켜는 공개 방법: 문서는 "findings list를 요청하는 호스트 앱"에서만 이 도구로 보고한다고 하고(터미널과 `-p` 텍스트·JSON 출력은 글로 보고, [code-review-local](https://code.claude.com/docs/en/code-review-local)), 요청하는 방법은 공개 문서에서 찾지 못함. 번들 CLI 바이너리에 문자열 `CLAUDE_CODE_REPORT_FINDINGS`가 있으나 문서화되지 않았고 동작을 확인하지 않음.

## 0.3.285보다 새 SDK는 무엇을 더하는가

### Takeaway
최신은 0.3.333(2026-11-30)으로 설치본보다 약 두 달 뒤다. 새 공개 함수는 적고(`archiveSession/unarchiveSession`, `matchDeniedModels`, `BUILTIN_TOOL_NAMES`), 대부분 메시지 필드·버그 수정·기본값 변경이다. 올릴 때 주의할 호환성 변경이 몇 가지 있다.

### Cited Findings
- npm 최신 0.3.333, 2026-11-30 게시. 0.3.297·298·313·320 등 빈 번호는 CHANGELOG에는 있으나 npm 시간표에 없음 — [npm](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk), SDK-CL
- 설치 d.ts와 [0.3.333 sdk.d.ts](https://unpkg.com/@anthropic-ai/claude-agent-sdk@0.3.333/sdk.d.ts)를 비교한 새 내보내기: `archiveSession`, `unarchiveSession`, `matchDeniedModels`, `BUILTIN_TOOL_NAMES`, `LEGACY_TOOL_NAME_ALIASES`, `PreSkillShellCommandHookInput`, `SDKSessionWritesLostMessage`, `SDKControlSetPermissionModeResponse`. 제거된 내보내기는 없음.
- 사용자 기능에 도움이 되는 추가 (모두 [SDK-CL](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md)):
  - 0.3.333 `tool_progress.description`; `getSubagentMessages()`가 병렬 도구를 빠뜨리던 문제 수정; `gitOperation.pr.changed`
  - 0.3.332 `PreSkillShellCommand` 훅; `setPermissionMode()`가 실제 적용된 `{mode}` 반환
  - 0.3.331 Edit/Write 결과가 `canUseTool`의 `updatedInput` 변경을 알림; 전경 서브에이전트 `output_file`
  - 0.3.330·329·326·325 `system/informational` 태그 경고(설정 미적용, 관리 훅 실패, 잘못된 도구 규칙, `hook_no_verdict`)
  - 0.3.325 `archiveSession()`/`unarchiveSession()`과 `archived` 필드; `reloadPlugins({refuseIfBusy})`
  - 0.3.317 훅 `onFailure:"block"`(콜백이 던지면 막음), `session_writes_lost` 메시지
  - 0.3.318 `credential_expires_at`(로그인 만료 시각)
  - 0.3.312 AskUserQuestion `unanswered`; `autoMode`·`useAutoModeDuringPlan` 설정 타입
  - 0.3.305 `get_usage` 응답에 `recommendations`·`fix`
  - 0.3.304 `getContextUsage()`에 안정 id·스킬/에이전트 파일 경로·MCP 지침 토큰
  - 0.3.301 `reloadPlugins({addPlugins})`, 사내 MCP 도구별 `permission_policy`
  - 0.3.299 `CronCreate/CronList.nextFireAt`
  - 0.3.292 서브에이전트 메시지 `agent_id`, `task_started.parent_task_id`, `run_id` → 중첩 에이전트 트리
  - 0.3.323 `tool_progress` 하트비트를 긴 훅에도
- 올릴 때 주의 (SDK-CL):
  - **0.3.333** `mcpServersDelivery` 기본값 `'initialize'`: 2.1.326 미만 CLI를 직접 띄우며 stdio/HTTP/SSE `mcpServers`를 넘기는 앱은 깨짐. 이 Mac의 CLI는 2.1.322
  - **0.3.327** 보낼 수 없는 옵션 거부, 훅 옵션은 배열이어야 함
  - **0.3.325** `sandbox` 켜도 Bash 자동 승인은 `autoAllowBashIfSandboxed:true`가 있어야 함
  - **0.3.302** 포크 서브에이전트 기본 켜짐(`CLAUDE_CODE_FORK_SUBAGENT=0`으로 끔)
  - **0.3.300** 훅의 `updatedInput` 검증; `thinking:{type:'disabled'}`가 끌 수 없는 모델에서는 adaptive로 실행
  - **0.3.286** `permissionMode` 생략 시 설정의 `defaultMode`를 따름(앱은 항상 명시하므로 영향 적음); 사람의 `priority:'now'` 메시지는 실행 중 명령을 백그라운드로 옮기고 같은 턴에 합류
  - **0.3.318** `agentProgressSummaries`가 최대 5분 늦어질 수 있음
  - **0.3.331** `rewindFiles()`가 관리 설정에서 꺼져 있으면 거부, 복원 실패 뒤 파일을 지우던 버그 수정; **0.3.326**부터 샌드박스가 켜져 있으면 일부 파일을 건너뜀

### Inferences
- 파일 되감기 UI를 열려면 0.3.331의 "복원 실패 뒤 파일 삭제" 수정이 있는 버전으로 올리는 편이 안전하다. 파일 되감기 자체는 CLI 프로세스가 수행하므로 **사용자 CLI 버전도** 2.1.331 이상이어야 한다.
- `archiveSession`은 앱의 자체 보관 상태를 CLI와 공유할 기회다.

### Gaps
- 0.3.333의 `sdk-tools.d.ts`·런타임 동작은 비교하지 않음(내보내기와 멤버 이름만 비교).

## 정책·기술 제한은 무엇을 배제하는가

### Takeaway
ADR 0001의 결정(구독 로그인 유지, 비배포 개인 도구)은 그대로 전제한다. 현재 공식 안내상 구독으로 로그인한 Agent SDK 사용은 구독 한도에서 차감되며, "제3자에게 로그인·한도를 제공"하는 기능과 자격 증명을 다루는 기능은 넣지 말아야 한다.

### Cited Findings
- ADR 0001: A안(현행 유지), `ANTHROPIC_API_KEY` 주입 금지, `--bare` 금지, 비배포 — [0001-subscription-login-terms.md](../../docs/adr/0001-subscription-login-terms.md). 코드도 API 키를 제거 — adapter `withoutApiKey`
- Agent SDK 개요의 제한 문구는 여전함: 사전 승인 없이 제3자 개발자가 제품에 claude.ai 로그인·한도를 제공할 수 없음 — [agent-sdk/overview](https://code.claude.com/docs/en/agent-sdk/overview)
- 법적 안내: OAuth는 구독자 본인의 "ordinary use of Claude Code and other native Anthropic applications"용이고, SDK로 제품을 만드는 개발자는 API 키를 써야 하며, 자격 증명·세션 토큰을 수집·저장·중개하면 안 됨. 구독 한도는 "ordinary, individual usage of Claude Code and the Agent SDK"를 전제로 함. 최종 사용자가 수정하지 않은 Claude Code 바이너리에 자기 구독으로 로그인하는 것은 막지 않음. 예고 없이 집행할 수 있음 — [legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance)
- 과금: 2026-06-15에 예고됐던 Agent SDK 별도 크레딧 전환은 보류. 2026-10-07 갱신 기준 구독 로그인 상태의 Agent SDK·`claude -p`는 계속 구독 한도에서 차감. Max·Ultra·Team에 월 API 크레딧이 생겼으나 **API 키로 쓸 때만** 적용 — [지원 문서 15036540](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)
- 상표: SDK 제품에 "Claude Code" 이름·ASCII 아트를 쓰지 말 것 — [agent-sdk/overview](https://code.claude.com/docs/en/agent-sdk/overview)
- 기술 제한(SDK 모드에서 불가 또는 기본 꺼짐): agent teams, `/ship`·`/steward`, computer use, mods 그리기, `--bg`(-p와 함께), `/theme` 같은 터미널 전용 명령, Artifacts(기본 꺼짐) — 위 표의 출처들
- **백그라운드 Bash 시간 제한**: CLI 2.1.285+에서 `-p`·Agent SDK 앱 등은 백그라운드 명령을 기본 30분(모델이 준 `timeout`은 최대 2시간) 뒤 멈춤. 터미널·데스크톱 앱·VS Code의 로컬 세션은 제한 없음. `BASH_DEFAULT_TIMEOUT_MS`(1800000 초과)와 `BASH_MAX_TIMEOUT_MS`(7200000 초과)로만 늘릴 수 있음 — [tools-reference](https://code.claude.com/docs/en/tools-reference). 앱은 이 변수를 설정하지 않음(0건) → Claude가 띄운 개발 서버가 30분 뒤 꺼질 수 있음(실행 미확인)
- 구독 **덕분에** 쓸 수 있는 것: Remote Control, Artifacts, Chrome, 클라우드 예약은 API 키로는 불가하고 `/login` 구독이 필요 — [remote-control](https://code.claude.com/docs/en/remote-control), [artifacts](https://code.claude.com/docs/en/artifacts), [chrome](https://code.claude.com/docs/en/chrome), [routines](https://code.claude.com/docs/en/routines)

### Inferences — ADR 0001이 제약하는 기능
- 하지 말 것: 앱 안의 자체 claude.ai 로그인 창(런타임 `claude_authenticate` 등), 토큰 읽기·저장, 여러 계정 한도 돌려 쓰기, 다른 사람에게 배포, API 키·`--bare` 전제 기능, 구독의 월 API 크레딧 사용.
- 주의할 것: 24시간 무인 루프·대규모 워크플로·자동 이어가기는 "ordinary, individual usage"와 긴장이 있으므로 기본 꺼짐 + 사용자 시작 + 한도 표시가 적절하다.
- 추가 비용이 생기는 것(명시 동의 필요): fast mode, ultrareview 무료분 이후, 추가 사용량(`overage`).

### Gaps
- 개인용 비배포 SDK 앱을 명시적으로 허용하거나 금지하는 문구는 이번에도 찾지 못함(ADR의 관찰과 같음).
- 보류된 과금 변경의 재개 일정은 발표된 것을 찾지 못함.
