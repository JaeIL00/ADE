# M0 기술 검증 결과

IMPLEMENTATION_PLAN.md 6장의 스파이크 13개 결과. 각 행: 합격/불합격, 근거(녹화·로그 경로), 불합격이면 ADR.

**M0 완료 (2026-09-29)**: 13개 모두 기록. S11만 불합격이었고 사용자 결정(ADR 0001 A)으로 해소. 모델 매트릭스는 하드코딩 대신 `supportedModels()`로 동적 구성(S4), fixture 12개(S12).

| ID | 질문 | 결과 | 근거 | ADR |
| --- | --- | --- | --- | --- |
| S1 | 구독 로그인으로 SDK `query()` 동작·지연 | **합격** | `spikes/s1-query-latency.mts` (2026-09-29, haiku, 5회씩): 인증 오류 없음(`apiKeySource: "none"`). 첫 `text_delta`까지 SDK 평균 33,459ms / CLI 직접 33,444ms → **추가 지연 ≈ 15ms**. 단, 둘 다 33초가 걸린 원인은 사용자 전역 SessionStart 훅(아래 메모) | — |
| S2 | `rate_limit_event` 형태·빈도 | **합격 (형태 확보, 빈도는 세션당 1회)** | `spikes/s2-rate-limit.mts` (2026-09-29, haiku 3턴): 이벤트는 **첫 턴에 1번만** 옴. `rate_limit_info`: `status`(allowed)·`rateLimitType`(five_hour)·`resetsAt`(초)·`overageStatus`·`overageDisabledReason`·`isUsingOverage`·`unifiedWindows.five_hour/seven_day.{utilization(0~1), resetsAt}` | — |
| S3 | 이미지 첨부 | **합격** | `spikes/s3-image.mts` (2026-09-29, haiku): 스트리밍 입력 `SDKUserMessage.message.content`에 `{type:"image", source:{type:"base64", media_type:"image/png"}}` + text 블록 → "A red circle on the left and a blue square on the right." (fixture `spikes/fixture-shapes.png`) | — |
| S4 | thinking·effort 모델별 매트릭스 | **합격** | `spikes/s4-models.mts` (2026-09-29): **`Query.supportedModels()`가 호출 없이** 계정별 모델 목록과 `supportedEffortLevels`·`supportsAdaptiveThinking`·`supportsFastMode`·`supportsAutoMode`·`resolvedModel`을 줌. 이 계정: default(→opus-5[1m]), opus[1m], claude-fable-5-1[1m], sonnet(→sonnet-5) = effort 5단계·adaptive thinking 지원, **haiku(4.5) = effort 미지원**. 모델마다 `thinking: {type:"disabled"}` + 최저 effort 1회 호출 → 모두 성공, thinking 블록 0 | — |
| S5 | `canUseTool` 왕복과 중단 | **합격** | `spikes/s5-can-use-tool.mts` (2026-09-29, haiku, `settingSources: []`): 3초 대기 후 허용 → Edit 반영. 거부 `message`가 `tool_result`(is_error) 원문으로 들어가 다음 응답에 반영, `result.permission_denials`에 기록. 대기 중 `interrupt()` → `signal` abort, `result` `error_during_execution`·`terminal_reason: "aborted_tools"` 후 **SDK 반복자가 예외를 던짐** | — (설계 반영: 아래 메모) |
| S6 | 파일 체크포인트 되감기 | **합격 (세 방식 모두)** | `spikes/s6-rewind.mts` (2026-09-29, haiku): `enableFileCheckpointing` + 사용자 메시지에 직접 지정한 `uuid`. 3턴 편집(v1→v2→v3) 후 `rewindFiles(2번째 uuid)` → v1 복원. `dryRun: true`는 `filesChanged`·`insertions`·`deletions` 미리보기, 실제 실행 결과는 `canRewind`·`skippedLinks`만. 대화: 새 `query({ resume, resumeSessionAt: 1번째 턴 마지막 assistant uuid })` → 모델이 v1만 기억. 둘 다 = 두 방식 조합 | — (M4-08은 SDK 체크포인트 방식) |
| S7 | SDK 번들 바이너리 키체인 접근 | **합격** | `spikes/s7-bundled.mts` (2026-09-29): `pathToClaudeCodeExecutable` 없이 번들 CLI 2.1.280 실행 → 확인 창 없이 인증(`apiKeySource: none`), 11초에 응답 | — (K5: 번들 바이너리를 대체 경로로 유지, `asarUnpack` 유지) |
| S8 | 커밋 메시지 일회성 호출 | **합격** | `spikes/s8-commit-message.mts` (2026-09-29, haiku): `maxTurns: 1`·`tools: []`·`persistSession: false`·`outputFormat: json_schema` → 7.6초, `result.structured_output`에 유효한 객체, 세션 파일 생성 안 됨. `num_turns`는 2(구조화 출력 단계 포함). 단, 모델이 제목을 `body`에 넣음 → 스키마 필드에 `description` 필요 | — |
| S9 | 백그라운드 작업 관찰 | **합격** | `spikes/s9-background.mts` (2026-09-29, haiku): Bash `run_in_background` → `system/task_started`(task_id·tool_use_id·description·`is_backgrounded`)·`background_tasks_changed`(목록), 종료 시 `task_updated`(status completed·end_time)·`task_notification`(status·`output_file`). **완료 후 사용자 메시지 없이 새 턴이 시작됨**(`init` → 응답 → `result`) | — |
| S10 | TS 7 `tsc --lsp --stdio` 진단 | **합격 (pull 방식)** | `spikes/s10-ts-lsp.mts` (2026-09-28): 서버 `typescript-go` 7.0.2, `diagnosticProvider` 있음(`workspaceDiagnostics: false`), `textDocument/diagnostic` pull로 타입 오류 2개 + 미사용 변수 수신. `publishDiagnostics` push는 빈 배열 1회뿐 → **push에 의존하면 안 됨** | — (설계 반영: 아래 메모) |
| S11 | 이용 약관 | **불합격(허용 확인 안 됨) → 사용자 결정: A. 구독 로그인 유지 (2026-09-29)** | Agent SDK 문서: 사전 승인 없이 제3자 제품의 claude.ai 로그인 제공 불가, API 키 사용 권장. 소비자 약관(2025-10-08): API 키·명시적 허용 외 자동화 접속 금지. 비배포 개인 도구에 대한 명시적 허용 문구 없음 | [0001](../adr/0001-subscription-login-terms.md) |
| S12 | 어댑터 테스트용 녹화 | **합격** | `spikes/s12-fixtures.mts`·`spikes/lib/sanitize.mts` (2026-09-29): 녹화 12개를 `src/hosts/agent/__fixtures__/*.jsonl`({t, message})로 정리 — 텍스트+훅, 여러 턴, 이미지, thinking 끔, 승인 허용·거부, 승인 중 중단, 여러 턴 편집·되감기, 구조화 출력, 백그라운드 작업, 미로그인, 서브에이전트+adaptive thinking. 홈 경로·임시 경로·이메일·사용자 이름 치환, 훅 출력 200자로 자름. `fixtures.test.mts`가 구조·개인 정보 없음 검사. TodoWrite·api_retry 흐름은 녹화되지 않음(M2에서 보강) | — |
| S13 | 로그인 상태·CLI 호환 범위 판별 | **합격** | `spikes/s13-auth-status.mts` (빈 `CLAUDE_CONFIG_DIR`로 격리): **`claude auth status --json`** 이 한도 소모 없이 `loggedIn`·`authMethod`(claude.ai/none)·`subscriptionType`(max)·`orgName` 반환 (미로그인도 exit 0 + `loggedIn: false`). SDK `Query.accountInfo()`는 로그인 시 `subscriptionType: "Claude Max"`, 미로그인 시 `tokenSource: "none"`. 미로그인 `query()`는 assistant 텍스트·`result.result` "Not logged in · Please run /login", `terminal_reason: "api_error"` 후 반복자 throw. 최소 CLI 버전 출처: SDK `package.json`의 `claudeCodeVersion`(2.1.280), CLI 2.1.278로도 동작 | — |
| S15 | 질문(HITL)·작업 목록·백그라운드 전환 (헤드리스) | **합격** | `spikes/s15-hitl-tasks.mts`·`spikes/s15b-bypass.mts` (2026-10-15, haiku, CLI 2.1.286): **AskUserQuestion은 `canUseTool`로 들어오고** `{behavior:"allow", updatedInput:{...input, answers:{질문:답}}}`을 돌려주면 tool_result가 "Your questions have been answered" → 모델이 그 답으로 진행. `bypassPermissions`에서도(SDK 경고와 달리) AskUserQuestion은 `canUseTool` 호출됨. **CLI 2.1.28x는 TodoWrite 대신 `TaskCreate`/`TaskUpdate`** (id는 `tool_use_result.task.id`). 백그라운드 Bash·Agent: `task_started`(`task_type` local_bash/local_agent, `tool_use_id`, `is_backgrounded`), `task_updated`, `task_notification.usage`. 포그라운드 서브에이전트도 `task_started`(is_backgrounded false)가 옴. `Query.backgroundTasks(toolUseId)` = Ctrl+B, `Query.getContextUsage()` = /context 구성 | — (설계 반영: 아래 메모) |

## 메모

### S15 → 대화 개요·질문 카드·백그라운드 전환 (2026-10-15)

- 질문 카드: 승인 브리지가 `AskUserQuestion`을 `question.request`로 보내고 `chat.answer`(답 또는 건너뛰기) 응답을 `updatedInput.answers`로 돌려줌. 건너뛰기는 거부 사유로 알려 모델이 질문 없이 진행. "기타"는 CLI처럼 항상 직접 입력 칸으로 제공(여러 개면 쉼표로 이음).
- 작업 목록: 어댑터가 `TaskCreate` 결과의 id로 목록을 만들고 `TaskUpdate`로 상태를 바꿔 기존 `todo.update`로 내보냄 (TodoWrite 경로도 유지). 지난 대화 재생은 JSONL에 구조화 결과가 없어 본문 "Task #N created"에서 id를 읽음.
- 백그라운드: 작업 목록(작업 탭·개요)은 `backgrounded`인 작업만 보이고, 턴이 끝나면 남은 포그라운드 작업은 지움. 실행 중인 메인 대화 Bash·Agent 카드의 "백그라운드로"가 `jobs.background` → `backgroundTasks(toolUseId)`. `agentProgressSummaries`를 켜서 서브에이전트 진행 한 줄 요약 표시.
- 컨텍스트 구성: `chat.contextUsage` → `getContextUsage()`. 분류는 이름이 아니라 `kind`(used·free·buffer·deferred)로.

### S10 → M4.5 설계 반영

- DiagnosticsService의 TS 7 어댑터는 **pull(`textDocument/diagnostic`)** 로 구현합니다. 파일을 열거나 바꿀 때(`didOpen`·`didChange` 후) 해당 파일을 pull합니다.
- `workspaceDiagnostics: false`라 **프로젝트 전체 문제 목록은 LSP만으로 얻을 수 없습니다**. 문제 패널(TS-02)의 "전체" 범위는 (a) 열린 파일 + 최근 변경 파일만 pull, (b) `tsc --noEmit -p` 별도 실행 결과 병합 중에서 M4.5 착수 때 정합니다. (a)가 기본, (b)는 수동 "전체 검사" 버튼 후보.
- 미사용 변수 같은 제안성 진단도 오므로 `severity`·`tags(Unnecessary)`로 걸러 오류·경고만 문제 패널에 넣습니다.
- 서버→클라이언트 요청(`workspace/configuration` 등)에 응답해야 멈추지 않습니다.

### S1 → M2 설계 반영 (2026-09-29)

- **사용자 훅이 대화 시작·끝을 막음**: 이 PC의 `~/.claude/settings.json`에 SessionStart·Stop 훅으로 등록된 `~/.claude/hooks/sync-ccusage.sh`가 30초 제한에 걸려 `outcome: "cancelled"`(exit 1)로 끝납니다. 그래서 요청 전 약 29초, 응답 뒤 `result`까지 약 30초가 더 걸립니다 (`time_to_request_ms` 163, `duration_api_ms` 2,292, `duration_ms` 33,467).
  - 앱이 사용자 설정을 건드리지는 않습니다. 대신 **M2 채팅 화면은 `hook_started`·`hook_response` 시스템 메시지(SessionStart는 항상 옴)를 받아 "hook 실행 중 · sync-ccusage" 같은 진행 상태를 보여 줘야** 멈춘 것처럼 보이지 않습니다. 다른 이벤트 훅은 `includeHookEvents: true`로 받습니다.
  - 응답 본문(`assistant`)은 2초대에 오므로 텍스트는 바로 보여 주고, 턴 완료(`result`)는 Stop 훅이 끝난 뒤에 옵니다 — "응답 완료, hook 실행 중" 상태가 필요합니다.
- **init 메시지 키**: `cwd, session_id, tools, mcp_servers(이름·status: connected/failed/needs-auth), model, permissionMode, slash_commands, apiKeySource, claude_code_version, output_style, agents, skills, plugins, capabilities, memory_paths, fast_mode_state` 등. MCP 상태 표시(needs-auth 다수)에 그대로 사용 가능.
- **`rate_limit_event`가 1턴 대화에서도 옴** (S2 선행 확인): `rate_limit_info.unifiedWindows.five_hour.utilization`(0.02)·`seven_day.utilization`(0.05)·`resetsAt`·`overageStatus` 포함 → 사용량 표시(US-01)에 직접 사용 가능.
- 새 메시지 종류: `system/post_turn_summary`(status_category·status_detail), `system/status`(requesting).

### S5 → M2 설계 반영 (2026-09-29)

- 읽기 전용 도구(Read)는 `default` 모드에서 `canUseTool`을 거치지 않음 → 승인 카드는 변경·실행 도구에서만 뜸.
- `canUseTool`의 `options.title`·`displayName`·`decisionReason`을 승인 카드 문구에 그대로 사용 (앱이 문장을 재구성하지 않음).
- 중단: `interrupt()` → 대기 중인 승인 콜백의 `signal`이 abort되므로 **승인 카드는 abort 시 즉시 "중단됨"으로 닫아야** 함. 이어서 `[Request interrupted by user for tool use]` 사용자 메시지와 `result`(error_during_execution, aborted_tools)가 오고, `for await` 반복자가 `Claude Code returned an error result`로 **throw** → AgentSession은 이 예외를 오류가 아닌 "중단된 턴"으로 분류해야 함 (`terminal_reason` 기준).
- 새 메시지 종류: `system/thinking_tokens`(추정 토큰 수, thinking 진행 표시에 사용), `system/task_summary`(detail: "Reading a.txt" — 진행 한 줄 요약), `post_turn_summary.status_category`(completed·blocked·review_ready)·`needs_action`.

### S8·S13 → 설계 반영 (2026-09-29)

- 커밋 메시지(M4-05): 스키마에 `title`("한 줄 제목, 예: [feat] 로그인 추가")·`body`("본문, 제목 제외") `description`을 넣어 필드 혼동 방지. 결과는 `result.structured_output` 사용 (`result.result`는 JSON 문자열).
- 로그인 상태(ST-02): Main의 `cli.info`에 `claude auth status --json` 결과(`loggedIn`, `authMethod`, `subscriptionType`)를 더함. 이메일은 표시하지 않고 구독 종류만 표시. 미로그인이면 "터미널에서 `claude` 실행 후 `/login`" 안내.
- 대화 중 인증 만료: `terminal_reason: "api_error"` + "Not logged in" → 로그인 안내 배너 (반복자 throw는 AgentSession이 잡아 분류).

### S6 → M4-08 설계 반영 (2026-09-29)

- **SDK 체크포인트 방식 채택** (Workspace 스냅샷 불필요). AgentSession은 사용자 메시지마다 `uuid`를 직접 만들어 보내고 대화 목록에 보관 → `RewindSheet`의 되감기 지점이 됨.
- `RewindSheet`: 먼저 `rewindFiles(uuid, { dryRun: true })`로 바뀔 파일·줄 수를 보여 주고, 확인 후 실제 실행 (실제 실행 결과에는 파일 목록이 없음).
- 대화 되감기: 현재 `query`를 닫고 `resume: sessionId` + `resumeSessionAt: <되감기 지점 직전 assistant uuid>`로 새 `query` 시작. 세션 파일이 필요하므로 대화 세션은 `persistSession` 기본값(true) 유지.

### S3·S9 → M2 설계 반영 (2026-09-29)

- 첨부(UP-02): 이미지는 base64 블록으로 스트리밍 입력에 넣음. 원본은 `uploads/<sessionId>/`에 보관(UP-03).
- 백그라운드 작업(CH-14): `background_tasks_changed.tasks`로 상단 "백그라운드 작업 n개" 표시, `task_notification.output_file`은 "출력 보기"에서 Workspace Host가 읽음 (PTY 링 버퍼 대신 파일).
- **자발적 턴**: 백그라운드 완료 알림에 모델이 스스로 이어서 답하므로, AgentSession은 사용자 입력 없이 시작된 턴(`init` 재수신)을 "자동 이어짐" 턴으로 받아들여야 함 (턴 경계는 `result` 기준).

### S4 → M2 설계 반영 (2026-09-29)

- `shared/domain/models.mts`를 **하드코딩하지 않음**: 세션 시작 시 `supportedModels()` 결과를 받아 설정 바(CF-01~04)의 모델·effort 선택지를 만듦. 계정·CLI 버전에 따라 목록이 달라짐(Fable 5.1 포함). 호출 실패 시에만 기본 목록(opus·sonnet·haiku) 사용.
- effort 선택지는 `supportedEffortLevels`로 활성/비활성 (haiku는 effort 컨트롤 숨김). 모델을 바꿔 선택 effort가 범위 밖이면 가장 가까운 하위 단계로 조정 (목업 12-04).
- thinking: 이 계정의 모든 모델이 `disabled`를 받아들임 → 목업 12-04의 "Opus는 thinking을 끌 수 없음" 잠금은 적용하지 않음(모델 정보에 해당 제약 필드가 생기면 반영). 켬 = `{type:"adaptive"}`(지원 모델) 또는 `enabled`.
- 설정 창의 모델 선택지(현재 opus·sonnet·haiku 고정)도 M2에서 `supportedModels()` 결과로 교체.

### S2·S7 → 설계 반영 (2026-09-29)

- 사용량(US-01·02): `rate_limit_event`는 **세션 첫 턴에 한 번**만 옴 → 스토어는 마지막 값과 **수신 시각**을 보관하고 "마지막 수신 13:02"로 표시 (DS 목업의 값 없음·오래된 값 상태가 기본). `utilization`은 0~1 비율(×100 표시). 한도 근접 시 추가 이벤트가 오는지는 실제 사용 중 확인.
- 번들 바이너리(K5): 사용자 CLI를 찾지 못하면 SDK 번들 CLI로 실행 가능 → 설정 창 "claude 실행 파일"에 "앱 내장 CLI 사용" 대체 경로를 둘 수 있음. 기본은 사용자 설치 CLI (사용자 설정·플러그인과 같은 버전).
