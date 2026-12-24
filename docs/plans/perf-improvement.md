# 성능 개선 계획

- 작성일: 2026-10-01
- 근거: [성능 감사 보고서](../../reports/performance_audit_20261001_1406.md) (정적 분석 + 2차 검수)
- 검토: 실리콘밸리 B2C 서비스 개발 팀장 페르소나(AI 에이전트)의 리뷰를 반영했다. 실제 사람의 검토가 아니다.
- 상태: 계획. 코드 변경 없음.

항목 번호(1~22, P3)는 감사 보고서의 번호다. 마일스톤은 기존 제품 마일스톤(M1~M5)과 겹치지 않게 **PF0~PF6**으로 부른다.

---

## 1. 팀장 리뷰 요약

**결론: 감사는 정확하지만 순서가 사용자 기준이 아니다.**

1. 성능 목록에 **버그가 섞여 있다.** 3(큰 Write에서 렌더 예외), 4(호스트 메모리 누수), 11(토스트가 터미널을 만듦)은 성능이 아니라 버그다. 회귀 테스트와 함께 먼저 내보낸다.
2. **시작 속도는 지금 문제가 아니다.** 기존 측정(`docs/perf/M5-results.md`)은 `ready-to-show` 277ms, 시작 화면 475ms로 3초 목표를 크게 밑돈다. 감사가 "먼저 고칠 것"에 넣은 8(코드 캐시)과 12·13(번들 분할)은 미룬다.
3. **기준 측정이 없다.** 감사가 다루는 시나리오(긴 도구 턴 스트리밍, 큰 파일 타이핑, 터미널 대량 출력, 대량 untracked, 큰 세션 재개) 중 어느 것도 런타임 수치가 없다. 그런데 측정 도구는 이미 저장소에 있다(`e2e/perf/`, `e2e/git-load.e2e.mts`의 git shim, `ADE_TRACE`).
4. **지금 작업 중인 blame 변경은 그대로 커밋하면 안 된다.** 10번 문제를 새로 들여온다.

### 우선순위 조정

| 항목 | 감사 | 조정 | 이유 |
|---|---|---|---|
| 3 `lineDiff` 스택 초과 | P1 | **버그, 최우선** | 큰 Write 카드가 렌더 예외. 세션이 저장되므로 다시 열어도 실패할 가능성(미확인) |
| 4 프라미스 체인 누수 | P1 | **버그, 최우선** | 긴 세션에서 호스트 메모리가 계속 증가 |
| 11 토스트 구독 | P2 | **버그, 최우선** | 터미널 자동 생성·재시도 반복 가능성 + 토스트마다 모든 턴 리렌더 |
| 19 턴마다 스킬 재스캔 | P2 | 버그 묶음 | 주석 의도("첫 턴 뒤")와 코드가 다름. 수정 쉬움 |
| 10 blame runner | P2 | **blame 커밋 전 필수** | 지금 들어오려는 회귀 |
| 2 스트리밍 턴 재계산 | P1 | 유지 | 핵심 사용 흐름의 끊김 |
| 6 키 입력 비용 | P1 | 유지 | 타이핑 지연 |
| 1 이벤트 이중 전달 | P1 | 유지 | 싸다. 단, 전후 측정 필수 |
| 14 PTY 흐름 제어 | P2 | **올림** | 대량 출력 시 앱 멈춤·Ctrl+C 지연은 사용자가 바로 느낌. 재현 먼저 |
| 18 세션 재개 | P2 | **올림** | 긴 세션 메모리 문제의 본체. 기존 1,000개 테스트는 작은 텍스트뿐이라 못 잡음 |
| 5 git 파서 | P1 | **초점 변경** | 일반 저장소(5천 건 16ms)는 체감 없음. 진짜 문제는 `--untracked-files=all` 무제한 → **상한 + `truncated`가 본 수정** |
| 7 코드 검색 | P1 | ①만 유지 | `staleTime` + 최소 2글자만 지금. 취소는 뒤로, ripgrep은 제품 결정 |
| 8 코드 캐시 | P1 | **내림(실험만)** | 시작이 이미 빠름. 패키징 앱 측정 후 판단 |
| 12·13 번들 분할 | P2 | **보류** | 얻는 ms 대비 Suspense·청크 로드 실패 경로가 늘어남 |
| 17·21·22(env 캐시) | P2 | 보류 | 22의 env 캐시는 오래된 환경 버그 위험이 더 큼 |

### 지금 하지 않는 것

8(실험 제외), 12, 13, 17, 21, 22, 그리고 P3의 pty 호스트 지연 생성 · Git 패널 가상화 · Workspace 셸 분리 · 이미지 IPC 경로 · 패키징 정리. PF0 측정값이 예산을 넘을 때만 다시 꺼낸다.

예외: 미사용 `electron-store` 의존성 제거는 비용 없는 정리라 아무 때나 한다(`IMPLEMENTATION_PLAN.md`에 이미 제거 후보로 적혀 있음).

---

## 2. 원칙

### 2.1 함수형 규칙과 선형화의 조정

현재 lint 메시지는 "while 대신 고차 함수나 **재귀**"를 권한다(`eslint.config.mts:13`). 3번과 4번은 둘 다 그 재귀에서 나왔다.

- 규칙은 **모듈 경계**에서 지킨다: 순수 함수, 입력 불변, `readonly` 반환.
- **순수 함수 내부의 지역 가변 누적은 허용**한다. `line-diff.mts`의 `buildTable`이 이미 `forEach` 안에서 `row[j] = …`를 쓰고 있어 선례가 있다.
- 가능하면 `flatMap`/`map`. 안 되면 `reduce`에서 `acc.push(x); return acc`. `forEach`·`reduce`는 이미 허용이라 lint 변경은 필요 없다.
- **입력 크기에 비례하는 깊이의 재귀는 금지**한다. 비동기 펌프는 체인을 반환하지 않는 `iterator.next().then(step)` 형태로 쓴다.
- 이 결정을 `docs/adr/`에 ADR로 남긴다. **→ 개발자 결정 필요(5절 Q7).**
- 파서를 선형화할 때는 기존 fixture에 대해 **이전 구현과 결과가 같다**는 테스트를 먼저 두고, 그다음 옛 코드를 지운다.

### 2.2 배포·되돌리기

서명 없는 dmg, 자동 업데이트·텔레메트리 없음 → 회귀는 사용자가 발견하고 재설치로 고친다. 그래서:

- **관심사 하나에 커밋 하나.** `git revert`가 깔끔해야 한다.
- 직전 dmg를 보관한다.
- `PanelBoundary`가 잡은 렌더 오류가 `electron-log`에 남는지 확인한다.
- 모든 수정 커밋·PR 본문에 관련 측정의 **전/후 수치**를 적는다.

### 2.3 시작 전 정리

작업 트리에 수정 파일 15개(blame 작업)가 있고 `main`에 제목이 "ㅇ"인 커밋이 있다. blame 작업을 PF2에서 정리해 커밋하기 전까지는 **PF1 변경과 섞이지 않게 stash하거나 브랜치로 분리**한다. 그러지 않으면 PF1 diff를 검토·되돌릴 수 없다.

---

## 3. 마일스톤

의존 관계: 3 → 2 (예외를 던지는 함수를 메모해도 소용없음) · 11 → 2의 측정 (토스트 연쇄가 턴 메모를 깨 수치를 오염) · 1 → 스트리밍 최종 측정 · 10 → blame 커밋 → 9 · 15 → 14.

### PF0. 기준 측정 — 크기 M

감사의 "런타임 확인 필요" 8개 질문을 여기서 닫는다.

- [ ] `npm run perf` 스크립트: `build:e2e` + `playwright test --grep @perf --workers=1` (현재 `workers: 2`라 잡음이 있음)
- [ ] 새 `@perf` 시나리오 (`e2e/perf/`)
  - [ ] **긴 도구 턴**: 가짜 에이전트(`src/hosts/agent/fake/scenarios.mts`)에 도구 200개 턴 추가. `chat.e2e.mts`의 rAF 프레임 간격 샘플러로 스트리밍 중 p95·최대 프레임 시간 기록
  - [ ] **타이핑**: 1MB 파일에 `page.keyboard.type`, `PerformanceObserver`의 `longtask` 기록
  - [ ] **PTY 대량 출력**: `yes | head -c 50M`, `app.getAppMetrics()`로 렌더러 메모리, Ctrl+C까지 걸린 시간
  - [ ] **대량 untracked**: `.gitignore` 없는 5만 파일 폴더에서 `fs.changed` 후 상태 반영 시간
  - [ ] **spawn 횟수**: `git-load.e2e.mts`의 git shim으로 "파일 10개 stage → `blame`·`gh`·`status` 실행 횟수"
  - [ ] **큰 세션 재개**: 큰 도구 결과가 섞인 세션 fixture
- [ ] 호스트 계측: `ADE_TRACE`일 때 `perf_hooks.monitorEventLoopDelay` 히스토그램과 RPC별 소요 시간 로그 (현재 `ADE_TRACE`는 메인 시작 단계만)
- [ ] 패키징 dmg 설치본의 첫 화면 시간 (`M5-results.md`에 남은 숙제)
- [ ] 3번: 렌더러에서 스택 초과가 나는 실제 줄 수, 그 세션을 다시 열 때 동작
- [ ] 11번: 마지막 터미널 탭을 닫고 토스트를 띄웠을 때 재현 여부
- [ ] 예산 초안을 `docs/perf/`에 기록

**예산 초안** (기존 4개에 추가, PF0 수치를 보고 확정)

| 지표 | 목표 |
|---|---|
| 도구 200개 턴 스트리밍 프레임 | p95 < 50ms, 최대 < 100ms |
| 1MB 파일 타이핑 | 50ms 넘는 long task 없음 |
| 호스트 이벤트 루프 블록 | < 100ms |
| 에이전트 호스트 메모리 | 델타 10만 건당 증가량 기록 후 상한 설정 |
| PTY 대량 출력 중 Ctrl+C | < 500ms |

**완료 기준**: 위 수치가 `docs/perf/`에 기록되고, 예산이 문서화되고, 감사의 미확인 질문 8개에 답이 있다.

### PF1. 버그 묶음 — 크기 M

각각 별도 커밋 + 회귀 테스트.

- [ ] **3** `lineDiff`: `walk`를 비재귀·선형으로, `buildTable`의 `[row, ...rows]` 제거
  - 테스트: `lineDiff("", 5만 줄)`이 예외 없이 반환 + 시간 상한
  - `DiffPreview` 렌더 줄 수 상한도 같이 (5만 줄 DOM은 별개 문제)
- [ ] **4** `forEachAsync` → 체인을 반환하지 않는 펌프. `commit-message.mts`의 `lastResult`도 같은 수정. P3의 `streamed` Set을 턴 시작 시 초기화
  - 테스트: 20만 건을 흘린 뒤 `global.gc()` 후 힙 확인. 불안정하면 구조 테스트(재귀 프라미스를 반환하지 않음)로 대체
- [ ] **11** `useToast` 구독 제거: 모듈 수준 `createToastManager()` 또는 안정적인 `add`만 노출. `HostRecovery.tsx`도 동일
  - 테스트: `terminal.e2e.mts` — 하단 패널 열기 → 마지막 탭 닫기 → 토스트 발생 → 탭 수 0 유지. 실패 반복은 가짜 `pty.create` 실패로 확인
- [ ] **19** 스킬·모델 재조회를 `sessionId` 변경 시에만

**완료 기준**: 5만 줄 Write가 오류 없이 렌더된다 · 20만 메시지 동안 에이전트 호스트 힙이 평탄하다 · 토스트가 터미널을 만들지 않는다 · 스킬 스캔이 세션당 1회다.

### PF2. blame 정리 + Git 이벤트 — 크기 M

- [ ] **10** `git.blame`을 경로별 coalesced runner로 (`hunksRunner`와 같은 방식)
- [ ] `useGitBlame` 구독을 `Workspace.tsx`에서 `BlameStatusItem`으로 이동 (탭·dirty 전환 때 셸 전체 리렌더 방지)
- [ ] **그다음** blame 기능 커밋 (작업 트리 정리)
- [ ] **9** `git.changed`에 `{head, index, refs}` 구분. PR 조회·blame은 head/refs일 때만 무효화. `pr.lookup`에 coalesced runner
  - 주의: **덜 무효화하면 오래된 PR·blame이 보인다.** 과잉 조회보다 나쁘다. 브랜치 전환·커밋·push 각각에 대한 테스트 필요

**완료 기준**: 파일 10개 stage 시 `gh` 0회, `blame` 0회 (git shim 집계) · 경로당 동시 blame 최대 1개.

### PF3. 스트리밍 — 크기 S~M

- [ ] **1** `useHostPing`의 별도 연결 제거, 기존 클라이언트 재사용. 전후 측정
  - 확인: 포트마다 부수 효과가 있는 핸들러가 없는지 (5절 Q6)
- [ ] **2** `Markdown`·`ToolCard`·`ThinkingBlock`·`DiffPreview`를 `memo`, `lineDiff`·`renderItems`·`toLanes`를 `useMemo`. Task 카드의 `children`은 props로 바꿔 메모가 깨지지 않게
- [ ] `markdown-blocks.mts`·`tool-groups.mts`의 reduce-spread 선형화

**완료 기준**: 도구 200개 턴에서 프레임 p95 < 50ms, 최대 < 100ms · 스트림 이벤트당 전달 1회.

### PF4. 타이핑·탐색기 — 크기 S~M

- [ ] **6-a** 스토어: 탭이 안 바뀌면 `state` 그대로 반환, `use-diagnostics`의 `subscribe`에 `tabs` 동일성 확인 (별도 커밋)
- [ ] **6-b** Monaco: `options` 모듈 상수화, dirty를 `getAlternativeVersionId()`로 판정해 전환 시에만 dispatch (별도 커밋)
  - 주의: **dirty 판정은 데이터 유실 방지 로직이다.** 변경 전에 `editor.test.mts`·`editor.e2e.mts`가 저장, 되돌리기로 clean 복귀, 외부 재로드를 덮는지 먼저 확인
- [ ] **16** `useDirEntries`에 `combine`

**완료 기준**: 1MB 파일 타이핑 중 50ms 넘는 long task 없음 · 키 입력마다 `EditorArea`가 리렌더되지 않음.

### PF5. 호스트 멈춤 — 크기 M

- [ ] **5-a** 파서 3종(status, diff, numstat) 선형화. fixture 동일 결과 테스트 + `*.bench.mts`
- [ ] **5-b** status 결과 상한 + `truncated` 플래그 + UI 안내 (별도 커밋 — IPC 계약과 UI가 바뀜, 5절 Q8)
- [ ] **7-①** 코드 검색 `staleTime: Infinity` + 최소 2글자
- [ ] **20** untracked 줄 수를 프로세스 안에서 계산
- [ ] **18** `replaySession` 선형화. 도구 결과 텍스트 상한은 PF0 수치를 보고 결정

**완료 기준**: untracked 5만 건에서 호스트 루프 블록 < 100ms · 벤치에서 파서가 선형 · 2만 메시지 재개가 예산 이내.

`*.bench.mts`는 `verify`에 넣지 않는다. 실제 게이트는 넉넉한 상한의 `expect(elapsed).toBeLessThan(...)` 단위 테스트다.

### PF6. 터미널 — 크기 S(15) / L(14)

- [ ] **15** `pty.resize`를 cols/rows 변경 시에만, 50~100ms 트레일링 디바운스
- [ ] **14** ack 기반 흐름 제어 — **PF0 재현에서 문제가 확인될 때만**
  - 주의: 흐름 제어는 터미널을 교착시킬 수 있다. 가장 위험한 변경

**완료 기준**: 드래그가 끝날 때 resize RPC 1회 · (14를 한다면) 대량 출력 중 렌더러 메모리가 유한하고 Ctrl+C < 500ms.

### 보류

8(패키징 측정 후 한 줄 실험), 12, 13, 17, 21, 22, P3 나머지. PF0 수치가 예산을 넘으면 재검토.

---

## 4. 회귀 방지

CI가 없다(`.github/`에는 PR 템플릿만). 1인 개발 기준 현실적인 게이트:

- **dmg를 만들기 전에 `npm run perf` 실행**, 결과를 `docs/perf/`에 덧붙인다. `@perf` 테스트는 이미 임계값을 단언하지만 어디에도 연결되어 있지 않다.
- 빠른 게이트는 `verify`에 포함되는 단위 테스트의 시간 상한(3, 5).
- 감사가 "이미 효율적"이라고 한 경로(델타 배칭, coalesced runner, 지연 import)는 건드릴 때 PF0 시나리오로 전후를 비교한다.

---

## 5. 시작 전 결정·확인이 필요한 것

| # | 질문 | 영향 |
|---|---|---|
| Q1 | 큰 Write 카드가 있는 세션은 다시 열어도 실패하는가? 렌더러의 실제 임계 줄 수는? | 3의 긴급도. PF0에서 확인 |
| Q2 | 마지막 터미널 탭을 닫으면 하단 패널이 열린 채인가? 11의 반복이 재현되는가? | 11의 심각도. PF0에서 확인 |
| Q3 | 실제 세션은 어떤 모양인가 — 세션당 메시지 수, 가장 큰 도구 결과, 턴당 도구 수 | 예산을 추측이 아닌 실제 값으로 |
| Q4 | 지금 사용자는 누구인가? 본인뿐이면 PF0를 가볍게. 다른 사람이 dmg를 설치한다면 오류 보고가 어떻게 돌아오는가 | PF0 범위, 2.2 |
| Q5 | 시작 475ms가 패키징(asar) 빌드에서도 유지되는가 | 8·12·13의 재검토 여부 |
| Q6 | 1번의 추가 포트가 정확성에도 영향을 주는가 (포트마다 부수 효과가 있는 핸들러) | PF3 |
| Q7 | **지역 가변 누적 ADR을 받아들이는가** | 아니라면 PF1·PF5의 선형화를 `flatMap`만으로 해야 하고, `lineDiff`의 walk는 다른 설계가 필요 |
| Q8 | status가 잘렸을 때 UI 문구는? `.gitignore` 추가를 제안할 것인가 | PF5-b |

Q7은 PF1을 시작하기 전에 답이 필요하다. 나머지는 PF0에서 닫는다.

---

## 6. 확인 범위

- 팀장 리뷰가 코드로 확인한 것: 1, 3, 4, 5(무제한 untracked), 6, 8, 10, 11, 그리고 측정 인프라의 존재. 7, 9, 14~22와 P3은 감사 보고서를 그대로 받아들였다.
- 이 계획을 쓰면서 다시 확인한 것: `e2e/perf/` 3개 파일과 `@perf` 태그, `M5-results.md`의 277ms/475ms, `playwright.config.mts`의 `workers: 2`, lint의 재귀 권장 문구, `docs/adr/` 존재, `.github/`에 CI 없음, `buildTable`의 지역 가변 선례.
- 확인하지 못한 것: 모든 런타임 수치. 우선순위 조정은 판단이며 PF0 측정으로 바뀔 수 있다.

---

## 7. 진행 기록 (2026-10-01)

ADR 채택: [0002 지역 가변 누적 허용](../adr/0002-local-mutable-accumulator.md). 측정 결과: [PF0-results.md](../perf/PF0-results.md). 커밋은 하지 않았다(작업 트리에 blame 작업과 함께 있음).

| 단계 | 항목 | 상태 | 회귀 테스트 |
| --- | --- | --- | --- |
| PF0 | `npm run perf`, 큰 입력 시나리오 5개, Host 이벤트 루프 추적(`ADE_TRACE=1`) | 완료 | `e2e/perf/scale.e2e.mts` |
| PF0 | 패키징 dmg 첫 화면 측정 | **미착수** | — |
| PF1 | 3 `lineDiff` 비재귀·선형, 펼친 diff 2,000줄 상한 | 완료 | `line-diff.test.mts` |
| PF1 | 4 프라미스 체인 (`async-iter.mts`, `commit-message.mts`), `streamed` 턴마다 초기화 | 완료 | `async-iter.test.mts`, `sdk-adapter.test.mts` |
| PF1 | 11 토스트 관리자 고정 참조 | 완료 | `Toast.test.tsx`, `terminal.e2e.mts` (수정 전 코드에서 실패 확인) |
| PF1 | 19 스킬·모델 재조회를 세션이 바뀔 때만 | 완료 | `session-change.test.mts` |
| PF2 | 10 blame 경로별 runner, 구독을 `WorkspaceStatusBar`로 이동 | 완료 | `handlers.test.mts` |
| PF2 | 9 `git.changed`에 `head`/`index` 구분, `pr.lookup` runner | 완료 | `watcher.test.mts`, `workspace-events.test.mts`, `git-load.e2e.mts` D (stage 10회에 blame·PR 조회 0회, 커밋 후 재조회) |
| PF3 | 1 `useHostPing`이 기존 연결 재사용 | 완료 | `useHostPing.test.mts` (문구만) |
| PF3 | 2 스트리밍 턴 메모 경계, 분할 함수 선형화 | 완료 | `memo-boundaries.test.tsx`, `markdown-blocks.test.mts`, `tool-groups.test.mts`, perf 도구 200개 턴 |
| PF4 | 6-a 변화 없는 `edited`는 상태 유지, `options` 상수화 | 완료 | `editor.test.mts`, perf 1MB 타이핑 |
| PF4 | 6-b dirty를 버전 id로 판정 | **하지 않음** | 측정상 필요 없음 (긴 작업 0건) |
| PF4 | 16 `useDirEntries` `combine` | 완료 | — |
| PF5 | 5-a 파서 3종 선형화 | 완료 | 각 파서 테스트 |
| PF5 | 5-b status 5,000개 상한 + `omitted`, Git 패널 안내 | 완료 | `status-parser.test.mts`, perf untracked 5만 개 |
| PF5 | 7-① 검색 `staleTime: Infinity` | 완료 | — |
| PF5 | 7-① 최소 2글자 | **하지 않음** | 한 글자 한국어 낱말 검색이 막힘 |
| PF5 | 20 untracked 통계 동시 8개로 제한 | 완료 | `commands.test.mts` |
| PF5 | 18 `replaySession` 선형화 | 완료 | `replay.test.mts` |
| PF5 | 18 도구 결과 상한·페이지 로드 | **하지 않음** | 측정상 필요 없음 (9MB 대화 0.4초) |
| PF6 | 15 `pty.resize` 변화 시에만 + 80ms 뒤 | 완료 | `resize-notifier.test.mts` |
| PF6 | 14 PTY 흐름 제어 (`pty.ack`, 상한 10만 자·하한 1만 자, 3초 뒤 스스로 풀림) | 완료 | `flow-control.test.mts`, `sessions.test.mts`, perf 터미널 대량 출력 |

5-b 결정 사항(Q8): 상한은 5,000개, 추적 중인 변경을 먼저 남긴다. 안내 문구는 "변경이 너무 많아 N개는 목록에 표시하지 않았습니다. 빌드 결과나 의존성 폴더라면 .gitignore에 추가하세요."

검증: 타입 체크·린트·포맷·일반 빌드 통과, 단위 테스트 1,029개 통과, perf 10개 통과.

e2e(perf 제외 84개)는 실행마다 1~2개가 달라가며 실패했다(82/84, 83/84). 실패한 테스트는 단독 재실행에서 통과했고, 수정 전 커밋(HEAD)을 따로 빌드해 같은 조건으로 돌려도 실패했다.

| 테스트 | 현재 | 수정 전(HEAD) |
| --- | --- | --- |
| `recovery` Renderer 강제 종료 후 복구 | 전체 실행 1회, 단독 4회 중 1회 실패. 이후 12회 통과 | 12회 중 2회 실패 |
| `file-ops` 끌어 놓기 | 테스트를 고친 뒤 14회 통과 | 8회 중 1회 실패 |
| `explorer` 1만 파일 1초 | 워커 2개에서 5회 중 2회 초과(1,039·1,238ms), 워커 1개 6회 통과(366ms) | 8회 통과 |
| `m1-exit` 외부 수정 배너 | 전체 실행 1회 실패, 이후 5회 통과 | 8회 통과 |
| `git` 커밋·푸시 | 전체 실행 1회 실패, 이후 53회 통과 | 재지 않음 |

`explorer`·`m1-exit`·`git`은 수정 전 실패를 재현하지 못했으므로 이번 변경과 무관하다고 단정할 수 없다. 측정 당시 시스템 부하가 높았다(load average 20 이상).
