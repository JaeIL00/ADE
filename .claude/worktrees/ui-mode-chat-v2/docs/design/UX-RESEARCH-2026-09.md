# Claude ADE UX 개선 디자인 리서치

> 작성일: 2026-09-29 · 대상 버전: 0.1.0 (M5-07 이후) · 관점: iOS·macOS 27 HIG(Liquid Glass 계열) 기반 데스크톱 앱 UX
> 근거: 현재 코드(`src/renderer/**`), `DESIGN_SYSTEM.md`, QA 캡처(`test-results/qa/1440-dark.png`)

---

## 0. 요약

| # | 문제 | 원인 (코드 근거) | 해결 방향 | 우선순위 |
|---|------|------------------|-----------|----------|
| 1 | AI 응답·도구·코드가 한 덩어리로 보임, 코드 블록이 촌스러움 | 본문이 `text-body 13px`(채팅용 `text-chat 14px` 토큰 미사용), 코드 블록에 구문 강조 없음, 도구 줄과 본문 위계 차이가 적음 | **3레인 위계**(산문 · 활동 · 아티팩트) + 코드 카드 재설계 | P0 |
| 2 | `/` 스킬 목록에서 이름과 설명이 섞임 | `TriggerMenu`가 이름·설명·출처를 **한 줄**에 나열, 선택 행을 `bg-accent`로 채워 설명 대비가 사라짐 | **2줄 행** + 출처별 섹션 + 일치 글자 강조 + 미리보기 | P0 |
| 3 | 모델 버전이 안 보임 | `toModelOptions`가 SDK `displayName`(“Opus”)만 라벨로 사용, `resolvedModel`·`description` 버림 | `resolvedModel`에서 **버전 파생** → “Opus 5.5” + 메뉴에 설명·최신 표시 | P0 |
| 4 | `@` 파일 멘션 없음 | 주석·토큰(`--trigger-menu-max-h`)엔 “@ 파일”이 있으나 트리거·파일 검색 RPC 미구현 | `@` 트리거 → 퍼지 파일 검색 → **인라인 파일 토큰** | P0 |
| 5 | 톱니바퀴 무반응 · 상단 검색 무반응 | `AppShell`이 `<ActivityBar />`, `<TitleBar />`에 `onOpenSettings`·`onOpenPalette`를 넘기지 않음. 팔레트 컴포넌트 자체가 없음 | 톱니 → 설정 창 연결, **통합 커맨드 팔레트** 신규 | P0 (톱니) / P1 (팔레트) |
| 6 | 스크롤바가 어색함 | 스크롤바 CSS가 전무 → Chromium 기본(불투명 트랙, 두꺼운 막대) | macOS **오버레이 스크롤바** 재현 (얇음·자동 숨김·hover 확장) | P1 |
| 7 | 프로젝트 전환 불가 | `TitleBar`의 프로젝트 이름이 `<span>`(비활성 요소) | **프로젝트 스위처 팝오버** (최근 목록은 `projects.recent` IPC 재사용) | P1 |

**디자인 원칙 (이번 개선 전체에 적용)**

1. **내용이 먼저, 크롬은 뒤로** — 유리(L1/L3)는 탐색·도구 층에만. 대화 본문은 불투명·고대비.
2. **위계는 크기보다 색·굵기·간격으로** — 13/14px 사이 작은 차이 대신, 레인마다 확실히 다른 “질감”을 준다.
3. **보이는 것은 눌린다** — 버튼처럼 생긴 요소는 반드시 동작하고, 누를 수 있는 요소는 누를 수 있게 생겨야 한다(affordance).
4. **키보드 우선, 마우스 동등** — 모든 팝업은 ↑↓/↩/Esc/Tab, `aria-activedescendant` 패턴 유지(ARCH 9.3).

---

## 1. 대화 가독성 & 코드 블록

### 1.1 현재 상태

- `Markdown.tsx`: 본문 `text-body`(13px/20). DS에 채팅 전용 `text-chat`(14px/22)이 정의돼 있으나 **어디에서도 쓰지 않음**.
- `CodeBlock.tsx`: `bg-surface-sunken` + 1px 테두리 + 언어 라벨 + 복사. **구문 강조 없음**(주석: “Shiki로 이월”). 줄 번호·파일명·접기 없음.
- `ToolLine`/`ToolCard`: 본문과 같은 좌측 정렬·비슷한 밝기라 산문과 도구 실행 기록이 한 흐름으로 섞임. QA 캡처에서 “로그인 폼을 만들겠습니다.”(산문)와 “읽기 src/greet.ts”(활동)가 거의 같은 무게.
- 인라인 코드: `bg-surface-sunken px-1` — 다크 모드에서 배경(#232325)과 sunken(#18181A)의 차이가 작아 잘 안 보임.

### 1.2 진단

사용자가 스크롤하며 찾는 것은 세 종류다: **“Claude가 뭐라고 했나”(산문)**, **“무엇을 했나”(활동)**, **“결과물이 뭔가”(코드·diff)**. 지금은 세 가지가 같은 폰트·같은 들여쓰기·비슷한 명도로 이어져 **스캔 경로가 없다**. 코드 블록은 단색 텍스트 + 얇은 헤더라 “터미널 출력 붙여넣기”처럼 보이는 것이 촌스러움의 본질.

### 1.3 레퍼런스

| 제품 | 배울 점 |
|------|---------|
| Xcode 26 Coding Intelligence | 산문은 넓게, 코드는 **카드 + 파일명 헤더 + 적용 버튼**. 변경은 diff로만 표시 |
| Claude.ai / Claude 데스크톱 | AI 응답엔 말풍선 없음(전체 너비 읽기), 사용자만 말풍선. 코드 카드는 hover 시 복사 |
| Cursor / Zed Agent Panel | 도구 실행을 **접히는 한 줄 요약**(“3개 파일 읽음”)으로 묶고 산문보다 한 단계 흐리게 |
| iOS 메시지·메모 | 본문 17pt 기준 22~24pt 행간, 한 줄 60~75자 — 읽기 폭 제한이 가독성의 핵심 |

### 1.4 해결안 — 3레인 위계

```
┌─ 대화 열 (max 760px, 읽기 폭 ~68ch) ─────────────────────────┐
│                                        ┌──────────────────┐ │
│                                        │ 로그인 폼 만들어줘 │ │ ← 사용자: 말풍선(우측)
│                                        └──────────────────┘ │
│ ✳︎ Claude                                                    │ ← 턴 마커 (caption, tertiary)
│                                                              │
│ 로그인 폼을 만들겠습니다. 먼저 기존 파일을 읽습니다.         │ ← ① 산문: 14/22, primary
│                                                              │
│ │ ◦ 파일 2개 읽음                                  ✓  ⌄      │ ← ② 활동: 12/16, secondary
│ │ ◦ 편집 src/login.ts                  +1 −0     ✓           │    좌측 1px 타임라인 레일
│                                                              │
│ ╭─ TS  src/login.ts ───────────────── ⧉ 복사  ↗ 열기 ─╮      │ ← ③ 아티팩트: 카드
│ │  1  export const LoginForm = () => {                 │      │    구문 강조 + 줄 번호
│ │  2    return <form>…</form>;                       │      │
│ │  3  };                                               │      │
│ ╰──────────────────────────────────────────────────────╯      │
└──────────────────────────────────────────────────────────────┘
```

**① 산문 레인**
- 폰트 `text-chat`(14/22)로 교체. 문단 간격 `stack-sm`(8px) → `stack-md`(12px).
- 굵기는 regular(400). QA 캡처처럼 본문이 굵어 보이면 위계가 사라짐 — 제목(h1~h3)만 semibold.
- 읽기 폭: 대화 열 `--content-max 760px` 유지, 산문만 `max-width: 68ch` 권장.
- 턴 시작에 `✳︎ Claude` 마커(caption, tertiary) — 긴 대화에서 턴 경계를 즉시 인지. 말풍선은 사용자에게만.

**② 활동 레인**
- 폰트 `text-callout`(12/16), 색 `fg-secondary`, 아이콘 12px.
- 좌측에 1px `separator` **타임라인 레일** + 들여쓰기 `inset-card` → 산문과 수직 축이 분리됨.
- 연속된 도구는 기본 접힘 요약(“3단계 · 읽기 2, 편집 1”), 실행 중인 항목만 펼침. 실패만 `danger` 색으로 강조.

**③ 아티팩트 레인 (코드 카드 재설계)**

| 요소 | 현재 | 제안 |
|------|------|------|
| 컨테이너 | `rounded-md(8)` · sunken · 1px 테두리 | `rounded-lg(12)` · 라이트 `surface-sunken` / 다크 `#141416`(한 단계 더 깊게) · 테두리 대신 `inset 0 0 0 0.5px separator` |
| 헤더 | 언어 텍스트 + 복사 | **언어 배지**(TS/PY 등 2~3자, mono caption, `accent-subtle` 칩) + **파일명**(있을 때, 펜스 메타 `ts title=src/a.ts` 또는 직전 도구 경로에서 추론) + 우측 액션 |
| 액션 | 복사(항상 표시) | 복사 · 줄바꿈 토글 · **편집기에서 열기** — 헤더 hover/포커스 시에만 불투명(평소 tertiary) |
| 구문 강조 | 없음 | 기존 `shiki-theme.mts`(claude-ade-light/dark) 재사용, **블록이 닫힌 뒤** 하이라이트(ARCH 13 준수), 스트리밍 중엔 plain |
| 줄 번호 | 없음 | 5줄 이상일 때 표시, `fg-tertiary`, 선택 불가(`user-select:none`) |
| 길이 | 전체 표시 | 24줄 초과 시 접기 + 하단 페이드 + “N줄 더 보기” |
| 폰트 | 12.5/19 | 유지(`text-code`), `font-feature-settings: "calt" 0`(합자 오인 방지) |
| 가로 스크롤 | 기본 스크롤바 | 6장의 오버레이 스크롤바 적용, 우측 끝 페이드로 넘침 암시 |

**인라인 코드**: 배경 `accent-subtle` 대신 중립 `rgba(127,127,127,0.16)` + `rounded-xs` + `px-1` → 라이트·다크 모두 식별 가능(대비 확인 필요).

### 1.5 구현 메모

- `features/chat/Markdown.tsx` — `text-body` → `text-chat`, 문단 간격.
- `features/chat/CodeBlock.tsx` — 헤더·줄번호·접기·Shiki(`theme/shiki-theme.mts`는 이미 존재).
- `features/chat/AssistantTurn.tsx` — 턴 마커, `ReadGroup`/`ToolLine` 레일 래퍼.
- 성능: 하이라이트는 완료 블록만, 결과 메모이즈(메시지 1,000개 스크롤 기준 `docs/perf` 재측정).

### 1.6 수용 기준

- [ ] 5초 스캔 테스트: 긴 턴에서 “Claude의 설명 / 한 일 / 코드”를 사용자 5명 중 4명이 즉시 구분
- [ ] 코드 카드 라이트·다크 모두 구문 강조, 5줄 이상 줄 번호, 24줄 초과 접힘
- [ ] 본문·인라인 코드 대비 WCAG AA(4.5:1) 이상, 대비 증가 모드에서 테두리 강화

---

## 2. `/` 스킬 팔레트

### 2.1 현재 상태

`TriggerMenu.tsx`는 한 행에 `[/name(mono)] [설명(truncate)] [출처 배지]`를 가로로 나열한다.

- 이름 길이가 제각각이라 **설명 시작 위치가 들쭉날쭉** → 눈이 좌측 열을 따라 내려가지 못함.
- 이름(12px mono)과 설명(11px)의 크기 차가 1px뿐 → 한 문장처럼 읽힘.
- 선택 행 전체를 `bg-accent text-on-accent`로 칠해 설명·배지 대비가 같아짐.
- 출처(프로젝트/사용자/플러그인/내장)가 행마다 반복돼 노이즈. 플러그인 스킬 `plugin:skill` 네임스페이스가 이름을 길게 만듦.

### 2.2 레퍼런스

| 제품 | 배울 점 |
|------|---------|
| Raycast / Spotlight | **2줄 행**(제목 + 부제), 섹션 헤더로 그룹화, 우측 상세 미리보기 |
| Slack `/` 명령 | 명령명 굵게 + 인자 힌트 + 한 줄 설명, 출처 앱으로 그룹화 |
| Xcode Open Quickly | **일치 글자 굵게 강조**로 “왜 이 결과인지” 즉시 이해 |
| macOS 메뉴 선택 상태 | 채움 선택은 짧은 한 줄 메뉴에만. 2줄 이상 목록은 옅은 하이라이트가 표준 |

### 2.3 해결안

```
┌─ 스킬 ─────────────────────────────────────────────── 12 ─┐
│ 최근 사용                                                  │ ← 섹션 헤더 (caption, tertiary, uppercase X)
│ ▌/commit                                         ⌘↩ 실행   │ ← 선택: accent-subtle 배경 + 좌측 2px accent 바
│ ▌  Create a git commit                                     │
│  /code-review                                    [low…max] │ ← 인자 힌트 (mono caption)
│    Review the current diff for correctness bugs            │
│ 프로젝트                                                    │
│  /deploy                                                   │
│    스테이징 배포 체크리스트 실행                            │
│ 플러그인 · superpowers                                      │ ← 네임스페이스는 섹션으로 승격
│  /brainstorming                                            │
│    Explores user intent, requirements and design…          │
└────────────────────────────────────────────────────────────┘
```

**행 구조 (2줄, min-height 44px)**
- 1줄: `/`(tertiary) + **이름**(`text-headline` 13px **semibold**, SF Pro — mono 아님), 우측에 인자 힌트(`font-mono text-caption`, tertiary).
- 2줄: 설명 `text-callout` 12px `fg-secondary`, 1줄 말줄임(선택 행은 2줄까지 펼침).
- 일치 글자: 이름·설명 모두 `fg` + semibold(설명은 underline 없이 굵기만).

**그룹화**
- 순서: 최근 사용(최대 5) → 프로젝트 → 사용자 → 플러그인(네임스페이스별) → 내장.
- 출처 배지 제거, 섹션 헤더로 대체. 검색어 입력 중에는 섹션을 유지하되 빈 섹션 숨김.
- 플러그인 스킬은 `plugin:` 접두어를 행에서 떼고 섹션 제목 “플러그인 · {이름}”으로.

**선택 상태**
- `bg-accent` 채움 → `bg-accent-subtle` + 좌측 2px `accent` 인디케이터. 텍스트 색 유지 → 대비 보존. 창 비활성 시 기존 규칙대로 회색화.

**미리보기 (선택, 대화 열 ≥ 640px일 때)**
- 목록 오른쪽 240px 패널: 전체 설명, 인자 형식, 출처 경로(`~/.claude/skills/…`), 마지막 사용 시각.

**크기**: 높이 `--trigger-menu-max-h` 280 → 360px, 폭은 입력창 폭. 결과 수 표시(우상단 caption).

### 2.4 구현 메모

- `components/ui/TriggerMenu.tsx` — `TriggerMenuItem`에 `section`, `hint`, `matches: [start,end][]` 추가, 2줄 레이아웃. `@` 파일 메뉴(4장)도 같은 컴포넌트를 쓰므로 **공용 2줄 행**으로 설계.
- `features/composer/SkillPalette.tsx` — 섹션 정렬, `plugin:` 분리, 최근 사용(electron-store에 이름·시각 저장).
- 퍼지 매칭은 순수 함수로 `shared/`에 두고 테스트.

### 2.5 수용 기준

- [ ] 스킬 30개 이상에서 목표 스킬 찾는 시간 중앙값 30% 단축(현재 대비)
- [ ] 이름 열의 좌측 정렬이 모든 행에서 일치, 설명은 항상 이름 아래
- [ ] 선택 행에서 설명 대비 4.5:1 이상

---

## 3. 모델 버전 표기

### 3.1 현재 상태

- `shared/domain/models.mts` `toModelOptions`: `label = displayName`. SDK가 주는 `displayName`은 “Opus”처럼 계열명뿐인 경우가 있음. `resolvedModel`(예: `claude-opus-5-5`)과 `description`은 **UI에 쓰이지 않음**.
- `ConfigBar`의 `BarMenu`는 옵션의 `label`만 그리고 설명·버전을 버림.
- `FALLBACK_MODELS`(세션 전·오류)는 버전 정보가 없음.

### 3.2 진단

모델 선택은 “비용·속도·품질”의 결정이다. 버전이 없으면 사용자는 (a) 최신인지, (b) 방금 바뀐 기본 모델이 무엇인지, (c) 다른 동료와 같은 모델을 쓰는지 알 수 없다. **버전은 하드코딩하지 말고 런타임 정보에서 파생**해야 새 모델 출시 때 앱 업데이트 없이 반영된다.

### 3.3 해결안

**버전 파생 규칙 (순수 함수)**

```
resolvedModel: "claude-opus-5-5"      → 계열 "Opus",   버전 "5.5"
resolvedModel: "claude-sonnet-5"      → 계열 "Sonnet", 버전 "5"
resolvedModel: "claude-haiku-4-5-20251001" → "Haiku 4.5" (날짜 접미어 무시)
displayName에 이미 숫자 포함 → 그대로 사용
파생 실패 → displayName만 + 툴팁에 원본 ID
```

**설정 바 트리거**: `✳︎ Opus 5.5` — 계열명 regular, 버전 `numeric`(tabular) + `fg` 동일 색. 좁은 폭(< 480px)에서만 버전 생략.

**모델 메뉴 (2줄 항목)**

```
┌──────────────────────────────────────────┐
│ ✓ Opus 5.5                      최신 · 기본 │
│   가장 뛰어난 성능, 복잡한 작업             │
│   Sonnet 5                          최신  │
│   속도와 품질의 균형                        │
│   Haiku 4.5                              │
│   가장 빠름 · effort 미지원                 │
│ ───────────────────────────────────────  │
│   claude-opus-5-5              ⧉ ID 복사  │ ← 현재 모델 전체 ID (mono caption)
└──────────────────────────────────────────┘
```

- 2줄: 이름+버전(13 semibold) / `description`(12 secondary).
- “최신” 배지: 같은 계열 중 가장 높은 버전(목록 안에서 계산). “기본”: SDK `value === "default"`가 가리키는 모델.
- 현재 모델 전체 ID와 복사 버튼을 하단에 — 버그 리포트·동료 공유용.
- 세션 전(FALLBACK)에는 버전 자리 `—` + “세션 시작 후 확인” 툴팁. 모델이 세션 중 자동 변경되면(예: 사용량 한도) 트리거에 1회 강조 애니메이션 + 토스트.
- 상태 바 `ContextCost` 팝오버에도 “모델: Opus 5.5” 한 줄.

### 3.4 구현 메모

- `shared/domain/models.mts` — `ModelOption`에 `family`, `version: string | null`, `isLatest` 추가, `parseModelVersion` 순수 함수 + 테스트(위 표를 테스트 케이스로).
- `features/composer/ConfigBar.tsx` — 모델 메뉴만 전용 2줄 아이템 사용.

### 3.5 수용 기준

- [ ] 설정 바·메뉴·툴팁 어디서든 현재 모델의 버전 확인 가능
- [ ] 새 모델 ID가 SDK에 추가되면 코드 수정 없이 버전 표기
- [ ] 파생 실패 시에도 깨지지 않고 원본 ID 노출

---

## 4. `@` 파일 멘션

### 4.1 현재 상태

- `TriggerMenu` 주석·`--trigger-menu-max-h` 토큰에는 “@ 파일”이 명시돼 있으나, `Composer`는 `/`만 처리.
- `AttachmentChips`는 프로젝트 파일을 `@경로` 칩으로 표시할 수 있음(드래그 첨부 경로) → **표현 수단은 이미 존재**.
- 워크스페이스 호스트는 `fs.list`(디렉터리 단위)만 있고 **프로젝트 전체 파일 검색 RPC가 없음**.

### 4.2 레퍼런스

| 제품 | 배울 점 |
|------|---------|
| Claude Code CLI | `@` → 퍼지 파일 검색, 선택 시 `@src/a.ts`가 프롬프트에 삽입되고 Claude가 경로로 인식 |
| Cursor / Copilot Chat | 선택 결과가 **원자적 토큰(pill)** 으로 변해 Backspace 한 번에 삭제, hover 시 미리보기 |
| Slack / iMessage 멘션 | 트리거는 단어 시작에서만, 목록은 커서 위치에 붙어 뜸 |
| Xcode Open Quickly | 파일명 굵게 + 디렉터리 경로 흐리게, 경로 조각도 매칭 |

### 4.3 해결안

**트리거 규칙**
- 줄 시작 또는 공백 뒤의 `@`에서 열림(이메일 `a@b.com`에서는 열리지 않음).
- `@` 뒤 입력이 쿼리. 공백·Esc로 닫힘. `/`가 포함되면 경로 모드(해당 폴더 하위로 좁힘).

**목록 (TriggerMenu 공용 2줄 행 재사용)**

```
┌─ 파일 ──────────────────────────────────────── 128 ─┐
│ 열린 탭                                              │
│ ▌ TS  login.ts                                       │
│ ▌     src/components                                 │ ← 파일명 semibold / 경로 tertiary
│ 최근 변경                                             │
│   TS  greet.ts                         M             │ ← git 상태 색 표시 재사용
│       src                                            │
│ 검색 결과                                             │
│   📁  components/                     Tab 으로 열기  │ ← 폴더: Tab으로 하위 탐색
└──────────────────────────────────────────────────────┘
```

- 쿼리 없음: 열린 탭 → 최근 변경(git status) → 최근 멘션.
- 쿼리 있음: 퍼지 점수 순(파일명 일치 > 경로 일치), 일치 글자 강조.
- 아이콘은 탐색기 파일 아이콘 재사용, git 상태 문자(M/A/U) 우측.
- `.gitignore` 준수, `node_modules`·빌드 산출물 제외.

**삽입 결과: 인라인 파일 토큰**
- 선택 시 입력창 텍스트에 `@src/components/login.ts` 를 **원자적 토큰**으로 삽입(배경 `accent-subtle`, `rounded-xs`, mono callout). Backspace 1회 = 토큰 전체 삭제.
- 전송 시 평문 `@상대경로`로 직렬화 → Claude Code 관례와 동일해 에이전트가 경로로 인식.
- 토큰 hover: 파일 첫 10줄 미리보기 팝오버. 존재하지 않게 된 파일은 `danger` 밑줄.
- 대안(1차 구현 단순화): contentEditable 대신 기존 `AttachmentChips`에 칩으로 추가하고 텍스트엔 삽입하지 않는 방식 — 구현은 쉽지만 “문장 속 위치” 의미가 사라지므로 **2차에 인라인 토큰으로 전환** 권장.

### 4.4 구현 메모

- 신규 RPC `fs.search({ query, limit })`: 워크스페이스 호스트에서 `git ls-files --cached --others --exclude-standard` 결과를 인덱싱하고 `@parcel/watcher` 이벤트로 갱신. `path-guard`로 루트 밖 경로 차단.
- `features/composer/Composer.tsx` — 트리거 파서를 `/`·`@` 공용 순수 함수로 분리(`parseTrigger(text, caret)`), 메뉴 상태 공유.
- 신규 `features/composer/FileMentionMenu.tsx`(SkillPalette와 대칭 구조).

### 4.5 수용 기준

- [ ] 1만 파일 저장소에서 키 입력 → 결과 표시 50ms 이내
- [ ] `a@b.com` 입력 시 메뉴가 열리지 않음
- [ ] 전송된 프롬프트에 `@상대경로`가 포함되고 Claude가 해당 파일을 읽음(E2E)

---

## 5. 톱니바퀴(설정) & 상단 통합 검색

### 5.1 현재 상태

- `ActivityBar`의 설정 버튼은 `onOpenSettings`를 호출하지만, `AppShell`이 `<ActivityBar />`로 **prop을 넘기지 않아 무동작**. 설정 창 자체는 이미 존재(`main/index.mts`, `#settings`, 메뉴 ⌘,)함 → **배선만 빠진 상태**.
- `TitleBar` 검색 버튼도 `onOpenPalette`가 전달되지 않음. 팔레트 컴포넌트는 **존재하지 않음**. 그런데 ⌘K 단축키 표시(Kbd)까지 보여 “고장난 것처럼” 보임 — 원칙 3 위반.

### 5.2 해결안 A — 톱니바퀴 (즉시)

- 클릭 → 메뉴의 `app.settings`와 **같은 명령 경로**로 설정 창 열기(이미 열려 있으면 앞으로). Renderer → Main에 명령 전송 IPC 하나만 추가.
- macOS 관례상 톱니는 “설정 창 열기” 단일 동작이 맞다. 우클릭 시에만 보조 메뉴(설정… ⌘, / 단축키 / 테마 전환 / 도움말).
- 설정 창이 열려 있으면 톱니에 옅은 활성 표시.

### 5.3 해결안 B — 통합 커맨드 팔레트 (⌘K)

**형태**: 창 중앙 상단(타이틀 바 아래 12% 지점), 폭 640px, `glass-l3` + `rounded-xl(16)`, 스크림 없음(Spotlight식). 열림 모션 160ms `ease-spring` scale 0.98→1 + fade, 동작 줄이기 시 fade만.

```
┌──────────────────────────────────────────────────────────────┐
│ 🔍 login                                                     │
│ [전체] [파일 ⌘P] [명령 >] [대화 #]                            │ ← Segmented 스코프
├──────────────────────────────────────────────────────────────┤
│ 파일                                                          │
│ ▌ TS  login.ts          src/components                    ↩  │
│ 명령                                                          │
│   ⚙  Git: 커밋                                          ⌘↩   │
│   ▣  하단 패널 토글                                      ⌘J   │
│ 대화                                                          │
│   💬 로그인 폼 만들어줘 · 어제                                 │
│      “…LoginForm 컴포넌트를 src/login.ts 에…”                 │ ← 본문 일치 스니펫
├──────────────────────────────────────────────────────────────┤
│ ↑↓ 이동   ↩ 열기   ⌘↩ 옆에 열기   Tab 스코프   Esc 닫기       │
└──────────────────────────────────────────────────────────────┘
```

- **스코프**: 접두어(`>` 명령, `#` 대화, 없음=전체) 또는 Tab으로 Segmented 전환. ⌘P는 파일 스코프로, ⌘⇧P는 명령 스코프로 바로 열기(VS Code 사용자 근육기억).
- **데이터 원천**
  - 파일: 4장의 `fs.search` 재사용.
  - 명령: `shared/shortcuts.mts`의 단축키 레지스트리를 명령 목록으로 승격(라벨·키 이미 존재) + 레이아웃 명령(`layout-commands.mts`).
  - 대화: 세션 제목 + 본문 전문 검색(세션 메타 스토어 → 1차는 제목·첫 메시지, 2차 전문 인덱스).
- **빈 상태**: 최근 파일 5 · 최근 대화 3 · 추천 명령 3.
- 타이틀 바 검색 필드는 **팔레트를 여는 버튼**으로 유지(현재 형태 좋음), 클릭 시 필드가 팔레트로 “확장”되는 matched-geometry 전환 권장.

### 5.4 구현 메모

- `components/layout/AppShell.tsx` — `onOpenSettings`, `onOpenPalette` 배선.
- 신규 `features/palette/CommandPalette.tsx` + `stores/palette.mts`; 결과 병합·랭킹은 순수 함수.
- Base UI `Dialog` 기반(포커스 트랩·복귀). 목록은 `@tanstack/react-virtual`.

### 5.5 수용 기준

- [ ] 톱니 클릭 = ⌘, 와 동일 결과(E2E)
- [ ] ⌘K → 파일/명령/대화가 한 목록에, 각 결과 ↩로 실행
- [ ] 화면 낭독기에서 결과 수·선택 항목 읽힘

---

## 6. 스크롤바

### 6.1 현재 상태

스크롤바 관련 CSS가 전혀 없다. Electron(Chromium)은 macOS의 “스크롤 막대 보기: 자동” 설정을 따르지 않고 **항상 보이는 클래식 스크롤바**를 그릴 수 있어, 유리 표면 위에 불투명 회색 트랙이 얹히는 어색함이 생긴다.

### 6.2 목표 — macOS 오버레이 스크롤바

| 상태 | 폭 | 막대 색 | 트랙 |
|------|----|---------|------|
| 유휴 | 숨김(opacity 0) | — | 투명 |
| 스크롤 중 / 컨테이너 hover | 6px (2px 여백 포함 총 10px 영역) | 라이트 `rgba(0,0,0,.28)` / 다크 `rgba(255,255,255,.28)` | 투명 |
| 막대 hover·드래그 | 10px로 확장 | `.45` | 라이트 `rgba(0,0,0,.04)` |
| 대비 증가 | 8px 고정 표시 | `.55` | `separator` |

- 유휴 후 800ms 뒤 240ms 페이드아웃.
- 막대 모양: `rounded-full`, 양끝 2px 여백(`background-clip: padding-box`)으로 표면 가장자리에서 떠 보이게.
- **레이아웃 흔들림 방지**: 대화 목록은 `scrollbar-gutter: stable` 대신 오버레이 방식(콘텐츠 위에 그림) — 폭이 변하지 않음.

### 6.3 구현 스케치

```css
/* 스크롤 토큰 (tokens.css) */
:root, [data-theme="light"] { --scroll-thumb: rgba(0,0,0,.28); --scroll-thumb-hover: rgba(0,0,0,.45); }
[data-theme="dark"]         { --scroll-thumb: rgba(255,255,255,.28); --scroll-thumb-hover: rgba(255,255,255,.45); }

/* 주의: 표준 scrollbar-color를 지정하면 Chromium은 ::-webkit-scrollbar를 무시하므로 둘 중 하나만 사용 */
::-webkit-scrollbar { width: 10px; height: 10px; background: transparent; }
::-webkit-scrollbar-thumb {
  border: 2px solid transparent; background-clip: padding-box;
  border-radius: 9999px; background-color: transparent;
  transition: background-color var(--duration-base) var(--ease-standard);
}
[data-scrolling] ::-webkit-scrollbar-thumb,
:hover::-webkit-scrollbar-thumb { background-color: var(--scroll-thumb); }
::-webkit-scrollbar-thumb:hover { background-color: var(--scroll-thumb-hover); border-width: 1px; }
::-webkit-scrollbar-corner { background: transparent; }
```

- 스크롤 중 표시는 `scroll` 이벤트에서 `data-scrolling`을 잠깐 붙이는 작은 훅(`useScrollActivity`)으로.
- Monaco·xterm은 자체 스크롤바 → 같은 토큰으로 테마 옵션 맞춤(`scrollbar.verticalScrollbarSize: 10`, `useShadows: false`).
- 시스템 설정 “항상 보기” 사용자는 Main에서 `systemPreferences.getUserDefault("AppleShowScrollBars","string")`를 읽어 `data-scrollbars="always"`로 상시 표시.

### 6.4 수용 기준

- [ ] 대화·탐색기·Git·설정·코드 카드·Monaco·터미널의 스크롤바가 동일한 모양
- [ ] 유휴 시 숨김, hover 시 확장, 대비 증가 시 상시 표시
- [ ] 스크롤바 표시로 레이아웃 폭이 변하지 않음

---

## 7. 프로젝트 스위처

### 7.1 현재 상태

- `TitleBar`의 `폴더 아이콘 + 프로젝트명`은 `<span>` — 눌러도 반응 없음, 눌러질 것처럼 생기지도 않음.
- 최근 프로젝트 데이터는 이미 있음: Main `projects.recent` IPC(`exists` 플래그 포함), 시작 화면 `RecentProjectList.tsx`.

### 7.2 레퍼런스

- **Xcode 26 스킴·목적지 선택기**, **Finder 경로 팝업**: 타이틀 영역의 이름 + `⌄` 셰브론 = “눌러서 바꾸는 곳”이라는 macOS 문법.
- **VS Code / Zed** 최근 프로젝트 전환: 검색 필드 + 최근 목록 + “새 창에서 열기”.

### 7.3 해결안

**트리거**: `📁 basic ⌄` — `<button>`으로 변경, 높이 `control-md`, `rounded-full`, hover `bg-hover`, 셰브론 10px tertiary. 옆에 현재 브랜치(`⎇ main`, caption secondary)를 붙여 컨텍스트 강화(선택).

**팝오버 (glass-l3, 폭 360px, 트리거 아래 정렬)**

```
┌────────────────────────────────────────────┐
│ basic                                      │
│ ~/Desktop/project/basic · ⎇ main           │ ← 현재: 경로 middle-truncate
│ ─────────────────────────────────────────  │
│ 🔍 프로젝트 검색                            │
│ 최근                                        │
│ ▌📁 claude-ade          ~/Desktop/project   │
│  📁 vos                 ~/work             │
│  📁 old-app (없음)      위치 찾기…          │ ← exists=false: 흐리게 + 재지정
│ ─────────────────────────────────────────  │
│  폴더 열기…                          ⌘O    │
│  새 창에서 열기…                    ⌥⌘O    │
│  Finder에서 보기                            │
│  목록에서 제거                              │
└────────────────────────────────────────────┘
```

- 항목 ↩: 현재 창에서 전환 / ⌥↩ 또는 ⌥클릭: 새 창.
- 최근 목록 우클릭: Finder에서 보기 · 경로 복사 · 목록에서 제거.
- 검색은 이름·경로 퍼지(5장의 랭킹 함수 재사용).

**전환 안전장치**
- 에이전트 턴 진행 중, 미저장 편집기 탭, 승인 대기 중 하나라도 있으면 확인 `AlertDialog`: “진행 중인 작업이 있습니다 — [새 창에서 열기] [중단하고 전환] [취소]”. 기본 버튼은 **새 창에서 열기**(데이터 손실 없는 쪽).
- 신뢰하지 않은 폴더는 기존 `TrustSheet` 흐름을 그대로 탐.
- 전환 후 해당 프로젝트의 마지막 레이아웃·열린 탭·마지막 대화 복원.

**보조 진입점**: 앱 메뉴 “파일 › 최근 항목 열기”, 커맨드 팔레트 “프로젝트 전환…”(⌃R).

### 7.4 구현 메모

- `features/titlebar/TitleBar.tsx` — 버튼 + `Popover`(기존 `components/ui/Popover.tsx`).
- 신규 `features/titlebar/ProjectSwitcher.tsx` — `RecentProjectList`의 행 컴포넌트 재사용.
- Main: `projects.open({ root, newWindow })` — 기존 프로젝트 열기 경로와 동일한 신뢰·호스트 재시작 절차.

### 7.5 수용 기준

- [ ] 타이틀 바 프로젝트명 클릭 → 최근 프로젝트로 3클릭 이내 전환
- [ ] 진행 중 작업이 있으면 확인 없이 전환되지 않음
- [ ] 사라진 폴더는 흐리게 표시되고 오류 없이 처리

---

## 8. 공통 디자인 토큰 추가 제안

| 토큰 | 값 | 용도 |
|------|----|------|
| `--code-bg` | 라이트 `var(--bg-surface-sunken)` / 다크 `#141416` | 코드 카드 배경 |
| `--inline-code-bg` | `rgba(127,127,127,0.16)` | 인라인 코드 |
| `--timeline-rail` | `var(--separator)` | 활동 레인 좌측 선 |
| `--scroll-thumb`, `--scroll-thumb-hover` | 6장 표 | 스크롤바 |
| `--trigger-row-h` | 44px | `/`·`@` 2줄 행 |
| `--trigger-menu-max-h` | 280 → **360px** | 트리거 메뉴 |
| `--palette-w` | 640px | 커맨드 팔레트 |
| `--switcher-w` | 360px | 프로젝트 스위처 |

모든 신규 토큰은 `DESIGN_SYSTEM.md` 해당 장과 `mockups/`(05-chat, 07-composer, 13-components)에 먼저 반영한 뒤 구현한다(현 저장소 규칙).

---

## 9. 실행 순서 제안

| 단계 | 범위 | 이유 |
|------|------|------|
| **1주차 — 고장난 것 고치기** | 5A 톱니 배선 · 3 모델 버전 · 6 스크롤바 | 작은 변경으로 “안 되는 것처럼 보이는” 신뢰 문제를 먼저 해소 |
| **2주차 — 읽기 경험** | 1 대화 3레인 + 코드 카드 | 가장 오래 보는 화면. Shiki 테마는 이미 있음 |
| **3주차 — 입력 경험** | 2 스킬 팔레트 2줄 행 → 4 `@` 멘션(같은 `TriggerMenu` 기반) · `fs.search` RPC | 공용 컴포넌트를 한 번에 재설계 |
| **4주차 — 탐색 경험** | 7 프로젝트 스위처 · 5B 커맨드 팔레트(`fs.search` 재사용) | 앞 단계 인프라(검색·랭킹) 재사용 |

각 단계 종료 시: `npm run verify`, QA 캡처(1024/1440 × 라이트/다크/대비 증가/Tinted) 재생성, `docs/perf` 스크롤 성능 재측정.

---

## 부록 A. 현재 코드 근거 위치

| 항목 | 파일 |
|------|------|
| 본문 폰트·코드 분기 | `src/renderer/features/chat/Markdown.tsx` |
| 코드 블록 | `src/renderer/features/chat/CodeBlock.tsx` |
| 턴 렌더링·도구 묶음 | `src/renderer/features/chat/AssistantTurn.tsx` |
| 트리거 메뉴(한 줄 행, 채움 선택) | `src/renderer/components/ui/TriggerMenu.tsx` |
| 스킬 팔레트(출처 배지) | `src/renderer/features/composer/SkillPalette.tsx` |
| 모델 라벨 = displayName | `src/shared/domain/models.mts` (`toModelOptions`) |
| 모델 메뉴(라벨만) | `src/renderer/features/composer/ConfigBar.tsx` (`BarMenu`) |
| 톱니·검색 prop 미전달 | `src/renderer/components/layout/AppShell.tsx` (`<TitleBar />`, `<ActivityBar />`) |
| 설정 창 열기(Main) | `src/main/index.mts` (`app.settings` 명령) |
| 프로젝트명 `<span>` | `src/renderer/features/titlebar/TitleBar.tsx` |
| 최근 프로젝트 IPC | `src/main/ipc.mts` (`projects.recent`) |
| 스크롤바 스타일 | 없음 (`src/renderer/styles/*.css`) |
