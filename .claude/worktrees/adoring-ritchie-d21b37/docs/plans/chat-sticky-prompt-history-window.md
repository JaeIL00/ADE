# 채팅: 프롬프트 고정 헤더 · 긴 대화 숨김 개발 계획

- 작성일: 2026-10-15
- 상태: 계획. 코드 변경 없음.
- 범위: 아래 2항목. 각 항목은 **요구사항 → 현재 구조 → 변경 방향 → 주요 파일 → 테스트 → 결정 필요** 순서로 적는다.

| # | 항목 | 크기 | 우선순위 |
|---|---|---|---|
| 1 | 스크롤 중 해당 턴의 사용자 프롬프트를 상단에 고정 (sticky prompt) | M | 1 |
| 2 | 긴 대화는 오래된 턴을 숨기고, 원하면 다시 불러오기 (history window) | L | 2 (0단계 측정 후 확정) |

1은 단독으로 끝낼 수 있다. 2는 1의 고정 헤더를 "프롬프트 목록" 진입점으로 쓰므로 **1 → 2 순서**로 한다.

---

## 공통: 현재 채팅 구조

- `src/renderer/features/chat/ChatPanel.tsx`: **턴 단위 가상 스크롤** (`@tanstack/react-virtual` `useVirtualizer`, `estimateSize` 160, `overscan` 4). 행은 `absolute` + `translateY(row.start)`, `measureElement`로 실제 높이 측정. `getItemKey`는 **지정 안 함**(기본값 = index).
- `src/renderer/features/chat/AssistantTurn.tsx`: 턴 = `UserMessage`(오른쪽 말풍선 + 첨부 + 수정·되감기 버튼) → `TurnMarker` → 블록·도구 레인. `turn.userText`가 `null`인 턴도 있음.
- `src/renderer/features/chat/use-follow-scroll.mts`: 바닥 따라가기. 해제는 사용자 의도(휠 위·키·스크롤바 끌기)로만, 재개는 바닥 도달로. 순수 함수 `nextFollow` + 단위 테스트.
- `src/renderer/stores/chat.mts`: `turns: readonly ChatTurn[]`에 **세션 전체 턴**을 보관. 스트리밍 조각마다 `state.turns.with(index, …)`로 배열 전체를 복사.
- 이어가기(M3-03): `sessions.replay`(`src/shared/ipc/agent.contract.mts`)가 JSONL 전체를 `ReplayItem[]`으로 돌려주고 `local.hydrate`가 한 번에 쌓음. 재구성 턴 id는 `past-${n}` (`src/hosts/agent/replay.mts`).
- `turns`를 읽는 곳: `ChatPanel`(첫 프롬프트 → 브랜치 이름 제안), `RewindSheet`, `Composer`(마지막 턴·되감기 대상), `ContextCost`(세션 전체 토큰 합계), `use-chat-controller`(첨부 다시 보내기).
- 성능 기준선(`docs/perf/M5-results.md`): 메시지 1,000개에서 이어가기 70ms, 맨 위까지 스크롤 p95 14ms, DOM 턴 8개.

---

## 1. 프롬프트 고정 헤더 (Sticky Prompt)

### 요구사항 (해석)

> 화면 맨 위 줄을 차지하고 있는 턴의 사용자 프롬프트를 상단에 고정한다.

- 아래로 스크롤: 지금 읽는 응답이 속한 턴, 즉 바닥에서는 **가장 최근 프롬프트**가 고정된다.
- 위로 스크롤: 어떤 프롬프트 말풍선이 화면 중간에 있으면, 그 위(화면 상단)에는 **이전 턴의 AI 응답**이 보이므로 고정 헤더는 **이전 턴의 프롬프트**로 바뀐다.
- 해당 턴의 원래 말풍선이 화면에 보이면 고정 헤더는 숨긴다 (같은 내용 두 번 금지).
- 다음 턴의 말풍선이 올라오면 고정 헤더를 위로 밀어내며 교체한다 (iOS 섹션 헤더처럼).

```
┌──────────── ChatScroll ────────────┐
│ ▌ 프롬프트 B (고정, 1~2줄)        │ ← 상단 줄이 턴 B 안에 있음
│   …턴 B의 AI 응답…                 │
│                    [프롬프트 C]    │ ← 턴 C의 원래 말풍선
│   …턴 C의 AI 응답…                 │
└────────────────────────────────────┘
위로 스크롤해 [프롬프트 C]가 아래로 내려가도 상단은 계속 B.
아래로 스크롤해 [프롬프트 C]가 상단에 닿으면 B를 밀어내고 C로 교체.
```

### 변경 방향

**방식: 오버레이 1개 (권장)** vs CSS `position: sticky` (각 턴 안)

| | 오버레이 1개 | 턴마다 CSS sticky |
|---|---|---|
| 구현 | 스크롤 위치로 대상 턴 계산 | 말풍선에 `sticky top-0` |
| 고정 시 모양 | 자유 (1~2줄 요약, 첨부 개수 칩) | 말풍선 그대로 고정됨. 긴 프롬프트·첨부 타일이 화면을 덮음. 요약 모양으로 바꾸려면 "고정됨" 감지(`scroll-state` 컨테이너 쿼리 또는 IntersectionObserver)가 추가로 필요 |
| 수정 중 말풍선 | 영향 없음 | 편집기(`MessageEditor`)까지 고정됨 |
| 테스트 | 순수 함수로 단위 테스트 가능 | 브라우저에서만 확인 가능 |

→ **오버레이 방식**을 쓴다. 이 코드베이스의 패턴(`nextFollow`처럼 순수 함수 + 얇은 훅)과 맞고, 2번 항목의 "프롬프트 목록" 진입점으로도 쓸 수 있다.

#### 1-1. 대상 턴 계산 (순수 함수)

`src/renderer/features/chat/sticky-prompt.mts` (신규)

```typescript
// 턴 위치 (가상 스크롤 측정값)
type TurnSpan = { readonly index: number; readonly start: number; readonly end: number };

// 고정 헤더 상태: 보일 턴과 밀려 올라간 거리
type StickyState = { readonly index: number; readonly shift: number } | null;

/**
 * @param active - 상단 줄(scrollTop)을 포함하는 턴
 * @param promptBottom - 그 턴의 말풍선 아래쪽 위치 (스크롤 좌표)
 * @param headerHeight - 고정 헤더 높이
 * @returns 말풍선이 보이면 null, 다음 턴이 닿으면 shift < 0
 */
export const stickyPromptAt = (active: TurnSpan, promptBottom: number, scrollTop: number, headerHeight: number): StickyState => …
```

- 상단 턴: `virtualizer.getVirtualItemForOffset(scrollTop)` (측정 캐시에서 이분 탐색, 렌더 안 된 턴도 가능).
- `userText === null`인 턴: 앞쪽으로 가장 가까운 프롬프트 있는 턴을 쓴다 (`promptOwnerOf(turns, index)` 순수 함수).
- 말풍선 아래쪽: 상단 턴의 `[data-component=UserMessage]` 하나만 `getBoundingClientRect`로 읽음 (상단 턴은 항상 렌더되어 있음).
- 밀어내기: `shift = min(0, active.end - scrollTop - headerHeight)`.

#### 1-2. 훅 · 컴포넌트

- `use-sticky-prompt.mts` (신규): `ChatScroll`의 `onScroll`에서 `requestAnimationFrame` 1회로 계산.
  - **React 상태는 `index`만** (턴이 바뀔 때만 리렌더). `shift`는 ref로 `style.transform`을 직접 바꿔 스크롤 프레임마다 리렌더하지 않음.
  - 내용 높이가 바뀌어도(`virtualizer.getTotalSize()`) 다시 계산.
- `StickyPrompt.tsx` (신규):
  - 위치: `ChatScroll`을 `relative` 래퍼로 감싸고 그 안에 `absolute inset-x-0 top-0`. 폭은 대화 산문 폭(`max-w-(--prose-w)`)에 맞춤.
  - 모양: `glass-l3-sm` 표면, 프롬프트 본문 `line-clamp-2`, 첨부가 있으면 `첨부 N` 칩. 아래쪽 경계는 그라데이션으로 내용과 구분.
  - 동작: 누르면 그 턴의 시작으로 이동(`virtualizer.scrollToIndex(index, { align: "start" })`). 이때 따라가기는 `userUp`으로 해제.
  - 접근성: `button`, `aria-label="프롬프트로 이동: {앞 40자}"`. 원래 말풍선의 복제이므로 `aria-live` 없음.
  - 토큰: 새 색·간격 값을 만들지 않고 기존 토큰만 사용 (`tokens.css`, `theme.css`).
- `ChatPanel.tsx`: 래퍼 추가, `onScroll`에서 따라가기·고정 헤더 둘 다 호출.

#### 1-3. 경계 상황

- 대화가 1턴이고 말풍선이 보임 → 헤더 없음.
- 스트리밍 중 바닥 따라가기 → 상단 턴이 최신 턴이면 최신 프롬프트 고정 (요구사항 그대로).
- `ResumeDivider`·`RewindMark`는 턴 행 안에 있으므로 계산에 영향 없음.
- `TodoList`·`RewindSheet`는 `ChatScroll` 바깥 위쪽이라 겹치지 않음.
- 말풍선 수정 중(`MessageEditor`)인 턴이 상단이면: 편집기가 보이는 동안은 헤더 숨김(말풍선 위치 계산을 `MessageRow`까지 포함).

### 주요 파일

- `src/renderer/features/chat/sticky-prompt.mts` (신규): `stickyPromptAt`, `promptOwnerOf`
- `src/renderer/features/chat/use-sticky-prompt.mts` (신규)
- `src/renderer/features/chat/StickyPrompt.tsx` (신규)
- `src/renderer/features/chat/ChatPanel.tsx`: 래퍼·연결
- `src/hosts/agent/fake/scenarios.mts`: 긴 답변 여러 턴 시나리오 (e2e용)

### 테스트

- 단위 `sticky-prompt.test.mts`
  - 말풍선이 보이면 `null`
  - 말풍선이 위로 사라지면 그 턴, `shift = 0`
  - 다음 턴 시작이 헤더 높이 안으로 들어오면 `shift < 0`
  - `userText === null` 턴은 앞 턴 프롬프트
- e2e `e2e/chat-sticky-prompt.e2e.mts` (작업 끝에 한 번 실행)
  1. 긴 답변 3턴 → 바닥에서 고정 헤더 = 3번째 프롬프트
  2. 2번째 턴 응답 중간으로 스크롤 → 헤더 = 2번째 프롬프트
  3. 3번째 말풍선이 화면 중간 → 헤더 = 2번째 프롬프트
  4. 헤더 클릭 → 해당 말풍선이 상단에 보이고 헤더 사라짐, "최신으로" 버튼 표시
- 성능: 기존 `e2e/perf/chat.e2e.mts` 1,000개 스크롤 p95가 회귀하지 않는지 확인.

### 결정 필요

- 헤더 클릭 동작: **해당 프롬프트로 이동(권장)** vs 헤더 안에서 전체 펼치기.
- 헤더 줄 수: **2줄(권장)** vs 1줄.

---

## 2. 긴 대화: 오래된 턴 숨김 (History Window)

### 요구사항 (해석)

- 한 세션의 턴이 많아지면 오래된 턴은 화면 목록에서 빠진다. 맨 위까지 올려도 처음 턴은 보이지 않는다. 목적은 성능.
- 맨 위에 도달했을 때 이전 대화를 보고 싶으면 볼 수 있는 방법을 제공한다 (아래 리서치 결과로 결정).

### 먼저 짚을 점: DOM은 이미 가상화됨

현재도 DOM에는 턴 8개 정도만 있다(M5 측정). 그래서 "화면에서만 숨기기"는 성능 이득이 거의 없다. 이득이 나는 곳은 **렌더러 메모리에서 빼는 것**이다.

| 비용 | 지금 | 오래된 턴을 store에서 빼면 |
|---|---|---|
| 스트리밍 조각마다 `turns.with()` 배열 복사 | O(전체 턴) | O(창 크기) |
| 렌더러 힙 (Markdown 원문·도구 결과·diff) | 세션 전체 | 창 크기만 |
| 이어가기: IPC 전송량 + `local.hydrate` reduce | JSONL 전체 | 마지막 창만 |
| 가상 스크롤 측정 캐시·추정 높이 | 전체 턴 | 창 크기 |
| `ContextCost` 합계 계산 (`turns.flatMap`) | 매 변경마다 전체 | 숨긴 합계 + 창 |

→ **"숨김" = renderer store에서 제거하고, 필요하면 JSONL에서 다시 불러오기**로 정의한다.

### UX 리서치: 맨 위에서 이전 대화를 어떻게 보여줄까

| 패턴 | 사례 | 장점 | 확인된 문제 |
|---|---|---|---|
| A. 위로 무한 스크롤 (자동 로드) | Slack·Discord, ChatGPT 웹(2026-08 변경) | 끊김 없음 | ChatGPT 사용자 불만: 스크롤바가 불러온 부분만 나타냄, Home 키가 불러온 맨 위까지만 감, 프롬프트 목차(TOC)가 사라져 긴 대화 탐색이 어려워짐 |
| B. "이전 메시지 불러오기" 버튼 | Cursor, GitHub PR 타임라인("N hidden items · Load more") | 성능 경계가 명확, 사용자가 원할 때만 로드 | Cursor 사용자 불만: 불러온 뒤 **읽던 위치가 아니라 새 묶음 맨 위로 튐** → 위·아래 반복 스크롤 |
| C. 별도 전체 기록 뷰어 | Claude Code CLI 기록 보기, 커뮤니티 세션 뷰어 | 본 대화 성능과 완전히 분리 | 맥락 전환. 뷰어가 없으면 막다른 길: Claude Desktop에서 긴 세션의 이전 기록이 UI로 접근 불가하다는 이슈 보고 |
| D. 프롬프트 목록·점프 | ChatGPT의 (예전) 오른쪽 TOC | 처음으로 바로 이동, 긴 대화 탐색에 가장 효과적 | 단독으로는 읽던 흐름을 이어 보기 어려움 |

정리:

1. **막다른 길이 가장 나쁘다** (Claude Desktop 이슈). 숨긴 기록에 닿는 경로는 반드시 있어야 한다.
2. 불러오기 방식보다 **불러온 뒤 위치 유지**(scroll anchoring)가 만족도를 좌우한다 (Cursor).
3. 지연 로딩을 하면 **전체 길이를 알려주고 처음으로 바로 가는 수단**(목차)이 필요하다 (ChatGPT).
4. TanStack Virtual 공식 채팅 가이드: 안정적인 키(`getItemKey`) + 끝 기준 고정(`anchorTo: "end"`)으로 앞쪽 추가 시 보던 항목을 제자리에 둔다. index 키는 쓰지 말 것.

### 권장 UX: B + D, 위치 유지

```
┌──────────── ChatScroll (맨 위) ────────────┐
│  ─── 이전 대화 128턴 숨김 ───               │  ← HistoryBoundary (첫 가상 행)
│  [ 이전 20턴 불러오기 ]  [ 프롬프트 목록 ]  │
│                                             │
│                       [프롬프트 129]        │
│  …                                          │
```

- **HistoryBoundary**: 창 위에 숨긴 턴이 있을 때 첫 가상 행으로 표시. 숨긴 턴 수 + 버튼 2개.
  - `이전 20턴 불러오기`: JSONL에서 앞 20턴을 불러와 앞에 붙임. **보던 턴이 화면에서 움직이지 않음** (Cursor 문제 회피).
  - `프롬프트 목록`: 세션 전체 프롬프트(앞 120자·시각)를 목록으로. 고르면 그 턴 주변을 불러와 이동 (ChatGPT TOC 문제 회피). 1번 고정 헤더에도 같은 목록 진입 버튼을 둔다.
- **자동 로드 안 함** (기본): 사용자가 "숨김"을 성능 목적으로 원했고, 경계가 보이는 쪽이 예측 가능하다. 자동 로드는 결정 필요 항목으로 남김.
- **다시 줄이기**: 불러온 턴은 사용자가 바닥으로 돌아와 따라가기 상태가 되면 다시 창 크기로 줄인다. 읽는 중(따라가기 해제)에는 절대 줄이지 않는다 (읽던 내용이 사라지면 안 됨).
- **과거 보기 모드**: 목록에서 먼 과거로 점프하면 창이 최신과 이어지지 않는다. 이때 아래쪽에도 경계 행(`이후 N턴 · 최신으로`)을 두고, "최신으로"는 최신 창을 다시 불러온다.

### 변경 방향

#### 0단계. 측정 (먼저, 수치로 창 크기 결정)

`e2e/perf/chat.e2e.mts`에 큰 세션 시나리오 추가 (턴 200 · 1,000 · 5,000, 턴마다 도구 결과·코드 블록 포함):

- 스트리밍 조각 1개 처리 시간(`dispatch` → 커밋), 50ms 넘는 long task
- 렌더러 힙(`performance.memory`·`process.getProcessMemoryInfo`)
- 이어가기: `sessions.replay` 응답 크기·시간, `local.hydrate` 시간

**판단**: 5,000턴에서도 기준 안이면 창 크기를 크게(예: 200) 잡고 2번 항목은 우선순위를 낮춘다. 기준을 넘는 지점의 절반 정도를 `MAX_LIVE_TURNS`로 잡는다. 초기 가정값: `MAX_LIVE_TURNS = 60`, `TRIM_TO = 40`(매 턴마다 자르지 않게 여유).

#### 1단계. store: 창 + 숨긴 턴 메타

`src/renderer/stores/chat.mts`

```typescript
// 창 밖(앞쪽)에 숨긴 턴 정보
type HiddenHistory = {
  readonly before: number; // 창 앞에 숨긴 턴 수
  readonly after: number; // 과거 보기 모드에서 창 뒤에 숨긴 턴 수
  readonly totals: SessionTotals; // 숨긴 턴의 토큰·비용 합 (ContextCost용)
  readonly firstPrompt: string | null; // 브랜치 이름 제안용
  readonly loading: "before" | "around" | "latest" | null;
};
```

- 새 동작 (모두 순수 reducer, 단위 테스트):
  - `local.trim`: 앞에서 `turns.length - TRIM_TO`개 제거, `before`·`totals` 누적.
  - `local.prepend`: 불러온 `ReplayItem[]`을 턴으로 재구성해 앞에 붙임 (`local.hydrate`와 같은 reduce 재사용).
  - `local.window`: 과거 보기 모드 창 교체 (`before`·`after` 함께 갱신).
- 절대 위치를 쓰는 값 보정: `resumed.turnCount`, `rewound.turnCount`는 `before`를 빼서 창 안 index로 계산 (`ResumeDivider`·`RewindMark` 위치).
- `turns`를 읽는 곳 수정:
  - `ChatPanel` 첫 프롬프트 → `hidden.firstPrompt ?? turns.find(...)`
  - `ContextCost` → `hidden.totals + 창 합계`
  - `RewindSheet`·`Composer`·`use-chat-controller`는 창 안 턴만 다루므로 그대로 (되감기 버튼은 렌더된 턴에만 있음).
- **자르는 시점**: `turn.end` 처리 직후, `following === true`이고 `turns.length > MAX_LIVE_TURNS`일 때. 따라가기 상태는 `use-follow-scroll`이 알고 있으므로 `ChatPanel`에서 `local.trim`을 보낸다(store가 스크롤 상태를 모르게).
- **세션 id가 없으면 자르지 않음**: 아직 JSONL에 기록되지 않은 대화는 다시 불러올 수 없다.

#### 2단계. Host: 범위 재생 + 프롬프트 목록

`src/shared/ipc/agent.contract.mts`, `src/hosts/agent/replay.mts`

- `sessions.replay` 입력에 범위 추가 (생략하면 지금처럼 전체 → 하위 호환):
  ```typescript
  { cwd, sessionId, range?: { before?: string; around?: string; last?: number; limit: number } }
  // before/around: 기준 사용자 메시지 uuid
  ```
  출력: `{ items, totalTurns, hiddenBefore, hiddenAfter }`.
- **턴 연결 키는 순번이 아니라 사용자 메시지 uuid**: 라이브 턴 id와 재구성 턴 id(`past-${n}`)가 다르고, 숨김 프롬프트(`HIDDEN_PREFIXES`)·압축 경계 때문에 순번이 어긋날 수 있다. `ReplayItem`의 `prompt`에 `uuid`를 추가하고 라이브 턴의 `userMessageId`와 맞춘다. (구현 첫 작업: 라이브 `userMessageId`와 JSONL `uuid`가 같은 값인지 확인.)
- `sessions.prompts` (신규): `{ uuid, text(앞 120자), at, turn }[]` — 프롬프트 목록용. JSONL 전체를 파싱하되 본문·도구 결과는 버리므로 가벼움.
- Host 쪽 캐시: 마지막으로 파싱한 세션 1개의 재구성 결과를 파일 `mtime`·크기 기준으로 보관 → 연속 "이전 20턴" 요청이 매번 JSONL 전체를 다시 파싱하지 않게.
- 이어가기(`use-chat-controller.mts`)는 `range: { last: TRIM_TO }`로 시작 → 큰 세션 이어가기가 빨라짐.
- e2e용 가짜 Host(`src/hosts/agent/fake/`)도 같은 범위 계약 지원.

#### 3단계. 가상 스크롤: 안정 키 + 앞쪽 추가 시 위치 유지

`ChatPanel.tsx`

- `getItemKey: (index) => turns[index].id` 추가 — **필수**. 지금은 index 키라 앞에 턴이 붙으면 측정 캐시가 한 칸씩 어긋나 높이가 튄다.
- 위치 유지 2안 (스파이크로 결정):
  1. `anchorTo: "end"` (설치된 `@tanstack/virtual-core` 3.17.11에 있음). `followOnAppend`는 쓰지 않고 기존 `use-follow-scroll`을 유지 — 사용자 의도 감지가 e2e로 검증되어 있음. 두 로직이 충돌하지 않는지 확인.
  2. 직접 고정: 앞쪽 추가 직전 상단 턴의 `key`와 화면 내 오프셋을 기억 → `useLayoutEffect`에서 같은 키의 새 `start`로 `scrollTop` 보정.
- `HistoryBoundary`를 첫 가상 행으로 (`count = turns.length + (before > 0 ? 1 : 0)`), 과거 보기 모드면 마지막 행에도.
- 1번 고정 헤더 계산은 경계 행을 건너뛰도록 `index` 보정.

#### 4단계. UI

- `HistoryBoundary.tsx` (신규): 숨긴 턴 수, `이전 20턴 불러오기`(로딩 중 스피너), `프롬프트 목록`.
- `PromptNavigator.tsx` (신규): 기존 `Sheet`(`src/renderer/components/ui/Sheet.tsx`) 또는 명령 팔레트 스타일 목록. 검색 입력 + 프롬프트 목록(가상 스크롤). 고르면 창에 있으면 바로 이동, 없으면 `around`로 불러온 뒤 이동.
- 단축키(선택): `src/shared/shortcuts.mts`에 `chat.promptList` 추가 여부는 결정 필요.

### 주요 파일

- `src/renderer/stores/chat.mts`: `hidden` 상태, `local.trim`·`local.prepend`·`local.window`
- `src/renderer/features/chat/ChatPanel.tsx`: `getItemKey`, 경계 행, 자르기 트리거, 위치 유지
- `src/shared/ipc/agent.contract.mts`, `src/shared/domain/replay.mts`: 범위 재생 계약, `prompt.uuid`
- `src/hosts/agent/replay.mts`: 범위 자르기, 프롬프트 목록, 캐시
- `src/renderer/features/chat/HistoryBoundary.tsx`, `PromptNavigator.tsx` (신규)

### 테스트

- 단위
  - `chat.test.mts`: `local.trim`(숨긴 수·합계 누적, 세션 id 없으면 그대로), `local.prepend`(순서·중복 없음), `resumed`/`rewound` 보정
  - `replay.test.mts`: `before`/`around`/`last` 범위, 숨김 프롬프트가 끼어도 uuid 기준으로 정확, 범위 생략 시 기존 결과와 동일
- e2e `e2e/chat-history-window.e2e.mts` (작업 끝에 한 번)
  1. 턴 70개 세션 이어가기 → 맨 위에 "이전 대화 30턴 숨김"
  2. `이전 20턴 불러오기` → 클릭 전 상단 턴의 화면 위치가 ±2px 안에서 유지
  3. 바닥으로 돌아오면 다시 줄어듦, 읽는 중에는 줄지 않음
  4. 프롬프트 목록에서 1번째 프롬프트 선택 → 해당 말풍선 표시, 아래쪽 "최신으로" 경계 → 누르면 최신 창
- 성능: 0단계 시나리오를 다시 돌려 전/후 비교표를 `docs/perf/`에 기록.

### 결정 필요

1. 맨 위 도달 시 **버튼(권장)** vs 자동 로드. 자동 로드를 고르면 다시 줄이기 정책이 더 중요해짐.
2. 창 크기 `MAX_LIVE_TURNS`/`TRIM_TO` — 0단계 측정 후 확정 (초기 가정 60/40).
3. 프롬프트 목록(D)을 이번 범위에 넣을지. 넣지 않으면 "처음으로" 가려면 버튼을 여러 번 눌러야 함 → **넣는 것을 권장**.
4. 0단계 결과 5,000턴에서도 문제가 없으면 2번 항목 전체를 보류할지.

---

## 진행 순서

1. ✅ 계획 (이 문서)
2. ✅ **1번 고정 헤더** — `sticky-prompt.mts`(+ 단위 테스트), `use-sticky-prompt.mts`, `StickyPrompt.tsx`, e2e `chat-sticky-prompt.e2e.mts`, fake 시나리오 "긴 답변". 헤더 클릭 = 프롬프트로 이동, 2줄
3. ✅ **2번 0단계 측정** — `e2e/perf/chat-history.e2e.mts`, 결과 `docs/perf/chat-history-results.md`. 5,000턴에서도 스트리밍 p95 14ms·long task 없음, 이어가기 0.4초, 메모리만 +약 100MB → 계획 기준상 **우선순위 낮춤**. 진행하면 창 크기 200/150. → 메모리 상한 목적으로 진행 결정 (창 200/150)
4. ✅ 2번 1~2단계 — Host `pageReplay`·`promptList`, 계약 `sessions.replay`(range)·`sessions.prompts`, store `history`·`local.trim/prepend/jump/restore`, 턴 연결 키 `sourceId`(라이브 `userMessageId` = JSONL uuid)
5. ✅ 2번 3~4단계 — `getItemKey`, 경계 행(`HistoryBoundary`), 보던 턴 위치 유지(`use-history-window.mts`), `PromptNavigator`, 고정 헤더의 목록 버튼. e2e `chat-history-window.e2e.mts`. 적용 후 측정은 `docs/perf/chat-history-results.md`
   - 계획과 다른 점: 과거 보기는 최신 창을 JSONL에서 다시 읽지 않고 그대로 보관(`parked`) 후 복원 → 되감기 버튼·사용량·진행 중 턴이 그대로. 응답 중에는 창 밖 프롬프트로 이동 막음. Host 재생 캐시는 측정상 필요 없어 넣지 않음

6. ✅ 디자인 리뷰 반영 — 과거 보기 중 부유 "최신으로" 숨김(아래 경계가 유일한 출구), 고정 헤더 목록 버튼을 `IconButton`(툴팁·hover)으로, 고정 헤더에 위 꺾쇠·테두리, 경계 문구 "N턴 더 있음"·"이전 N턴 보기", 프롬프트 목록에 창 밖 항목 흐리게·"⏎ 불러와서 이동"·일치 개수

## 참고 자료

- [TanStack Virtual — Chat 가이드](https://tanstack.com/virtual/latest/docs/chat): `anchorTo: "end"`, `getItemKey`, `followOnAppend`, `isAtEnd`
- [Cursor 포럼 — Chat history aggressively older-message'd](https://forum.cursor.com/t/ux-chat-history-aggressively-older-messaged/65074): 불러온 뒤 위치가 튀는 문제
- [OpenAI 커뮤니티 — Long conversation navigation regressed](https://community.openai.com/t/long-conversation-navigation-regressed-table-of-contents-disappeared-and-older-messages-only-load-progressively/1391666): 점진 로딩·스크롤바·TOC 문제
- [Claude Desktop이 긴 대화의 이전 기록을 표시하지 않음 (이슈)](https://claudeissues.com/issue/67434-claude-desktop-does-not-display-earlier-session-history-for-long-conversations-a): 막다른 길 사례
- [MUI X Chat — Message list](https://mui.com/x/react-chat/headless/message-list/): 앞쪽 추가 시 뷰포트 유지
