# 목업 작성 규칙 (에이전트·디자이너 공통)

이 폴더의 HTML 목업은 개발자가 **피그마처럼** 보는 파일입니다. `shared/viewer.js`가 캔버스(이동·확대), 레이어 목록, Inspect 패널(크기·색·토큰 역추적·CSS)을 자동으로 붙입니다.

## 1. 반드시 읽을 것

- `../DESIGN_SYSTEM.md` v0.2 — 0.1 우선순위, 5장 간격, 6.2~6.3 구분선·떠 있는 패널, 7.5 27 표현, 8.4 변형 전환, 9장 아이콘 사전, 10장 레이아웃, 11.19~11.28 신규 컴포넌트
- `../PRD.md` v0.2 — 1.4 UX 우선순위, 요구사항 ID (프레임의 `data-prd`에 기재). 신규: CH-11~17, GT-13~15, PR-01~07, TS-01~07, LY-01~05
- `shared/components.css` — 사용할 수 있는 클래스 전체
- `shared/partials.js` — `<x-titlebar>` 등 공통 파셜과 속성
- `02-workspace.html` — 기준 예시 페이지

## 2. 페이지 뼈대 (그대로 복사)

```html
<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>NN 페이지명 · Claude ADE</title>
  <link rel="stylesheet" href="shared/tokens.css">
  <link rel="stylesheet" href="shared/components.css">
  <link rel="stylesheet" href="shared/viewer.css">
  <style>/* 페이지 전용 스타일: .pNN- 접두어, 토큰(var(--*))만 사용 */</style>
</head>
<body>
<main class="board">
  <section class="group" data-title="NN-A 그룹명" data-desc="그룹 설명 (HTML 허용)">
    <div class="frame" data-name="NN-01 상황 이름" data-prd="CH-01, CH-02" style="width:1440px;height:900px">
      ... 앱 화면 ...
      <span class="pin" style="left:100px;top:200px">1</span>
      <div class="notes">
        <p><b>상황</b>: 언제 이 화면이 되는지 (트리거·단축키)</p>
        <p><span class="pin-ref">1</span>핀 설명</p>
        <ul><li>동작·상태 전이·수치</li></ul>
      </div>
    </div>
  </section>
</main>
<script src="shared/partials.js"></script>
<script src="https://cdn.jsdelivr.net/npm/lucide@0.460.0/dist/umd/lucide.min.js"></script>
<script src="shared/viewer.js"></script>
</body>
</html>
```

## 3. 프레임 종류

| 종류 | 크기 | 내용 |
| --- | --- | --- |
| 전체 창 | `1440×900` | `<div class="app">` + 파셜로 앱 전체. "상황"을 맥락 속에서 보여줄 때 |
| 컴포넌트 근접 | 자유 (예: `480×640`) | `<div class="cmp">`(배경 `--bg-window`) 또는 `<div class="cmp surface">` 안에 컴포넌트 상태를 나열. 상태 비교용 |

- 한 페이지에 두 종류를 섞습니다: 상황 = 전체 창, 상태 변형 = 근접 프레임.
- 다크 모드 확인이 중요한 프레임은 `data-theme="dark"`를 프레임에 지정해 1개 이상 포함합니다.
- 창 비활성은 `data-window-focus="blur"`, 투명도 줄이기는 `data-material="tinted"`.

## 4. 전체 창 뼈대 (v0.2: 대화 중심)

```html
<div class="app">                    <!-- no-side / no-review(대화 집중) / no-chat(검토만) -->
  <x-titlebar></x-titlebar>          <!-- project, branch, ahead, behind, protected, hide-side|hide-bottom|hide-review -->
  <div class="app-body">             <!-- 배치는 grid-area로 고정: DOM 순서 무관 -->
    <x-activitybar active="explorer"></x-activitybar>  <!-- explorer|git|sessions|usage|settings, git="4" -->
    <x-explorer></x-explorer>        <!-- 또는 직접 <aside class="sidepanel">…</aside> -->
    <x-chat state="running"></x-chat><!-- 가운데 대화 패널. title, bypass, bottom, todo="none|done|running" / 안에 <template class="messages"> 와 <x-composer> -->
    <div class="main">               <!-- 오른쪽 검토 패널. no-term 이면 하단 패널 없음 -->
      <x-editor></x-editor>
      <x-terminal active="terminal"></x-terminal>  <!-- 하단 패널: active="terminal|problems|jobs", problems="3", jobs="1" -->
    </div>
  </div>
  <x-statusbar></x-statusbar>        <!-- state, five, week, ctx, cost, reset, cli, ts="ok|busy|restart|stale", ts-errors, jobs -->
</div>
```

- 기본 너비(1440 창): 액티비티 44 · 사이드 240 · **대화 632 (x 296~928)** · 검토 500 (x 934~1434). 하단 패널은 y 589부터.
- 패널 크기 바꾸기: `.app`에 `style="--side-w:…; --review-w:…"`, `.main`에 `style="--term-h:…"`.
- `<x-composer>` 속성: `state="running"`, `focus`, `static`(떠 있지 않은 근접 프레임용), `model`, `effort`, `mode`, `mode-icon`, `mode-class`(mode-plan|mode-accept|mode-auto|mode-bypass), `mode-input`(mode-bash|mode-memory). 안에 내용을 넣으면 입력 영역(칩·필드)을 대체합니다.
- 입력창은 **대화 패널 바닥에 떠 있습니다**(absolute). 메뉴·팔레트는 `.composer-wrap` 기준으로 `bottom: calc(100% …)` 위치를 잡습니다.
- 절대 위치 요소(핀·툴팁·메뉴)의 좌표는 위 기본 너비 기준으로 계산하세요. v0.1(채팅 오른쪽 400px) 좌표는 모두 틀립니다.

## 5. 작성 규칙 (v0.2)

1. **색·간격·반경·그림자는 토큰만.** hex, rgb 직접 사용 금지 (터미널 ANSI·썸네일 그라디언트 같은 콘텐츠 표현은 예외).
2. **간격은 의미 토큰 우선**: `--inset-panel`(12) `--inset-content`(16) `--inset-card`(12) `--inset-dialog`(24) `--inset-page`(40) `--stack-xs/sm/md/lg/xl`(4/8/12/16/24) `--pane-gap`(6). 기본 토큰은 `--space-1~10`. **허용 px: 0 1 2 3 4 6 8 12 16 24 32 40 48** 외 금지 (절대 위치 좌표·프레임 크기는 예외).
3. **바 높이는 3단계**: `--bar-lg`(44, 타이틀 바) `--bar-md`(32, 모든 패널 헤더·탭·도구 카드 헤더·배너) `--bar-sm`(24, 상태 바·브레드크럼·진행 줄). 38/36/34/30/28px 바 금지.
4. **정렬선**: 패널 안 헤더·섹션 헤더·행 아이콘의 시작 = 패널 왼쪽 + 12px(`--inset-panel`). 행 선택 배경은 8px에서 시작.
5. **구분선 예산 (DESIGN_SYSTEM 6.2)**: 바와 콘텐츠 사이, 패널과 패널 사이에 1px 선 금지. 재질·여백으로 구분.
6. **아이콘 사전 (DESIGN_SYSTEM 9.4)** 만 사용. 금지: `square-pen` `sparkle` `circle-alert` 브랜드 로고. 새 대화 `message-square-plus`, 대화 목록 `messages-square`, 모델 `cpu`, effort `signal`, AI 생성 `sparkles`, 되감기 `history`, 변경 취소 `undo-2`, 재시작 `refresh-cw`, 경고 `triangle-alert`, 오류·차단 `octagon-alert`, 권한은 `shield` 계열만.
7. **아이콘만 있는 버튼은 `title`(단축키 포함) + `aria-label` 필수.**
8. **27 표현 규칙 (DESIGN_SYSTEM 7.5)**: 떠 있는 요소는 `glass-l3`(edge+highlight 포함), 툴바 버튼 묶음은 `.tb-group` 캡슐, 패널 안 카드 반경은 동심원.
9. **components.css·partials.js를 수정하지 마세요.** 필요한 스타일은 페이지 `<style>`에 `.pNN-` 접두어로 추가하고, 공통화가 필요하면 최종 보고에 적습니다. 공통 클래스로 표현 가능한 것은 새로 만들지 마세요.
10. 주요 요소에 Inspect용 속성: `data-component`(React 컴포넌트 이름), `data-spec`(레이어 이름), `data-note`(수치·동작).
11. 아이콘은 `<i data-lucide="name"></i>` (Lucide 0.460). 크기 `i12 i14 i20 i32 i48`. Claude 마크 `<i class="claude-mark"></i>`. 이모지 금지.
12. 문구는 DESIGN_SYSTEM 13장: 버튼은 동사, 오류는 원인+다음 행동, 기술 용어 원문 유지, 사과 금지.
13. 프레임 이름 `NN-번호 상황`, 노트에 **상황(트리거) · 동작 · 수치 · 다음 상태**.
14. 목업 데이터 세계관: 프로젝트 `my-app`, 브랜치 `feat/login-form`, 로그인 폼 구현 대화, `src/components/LoginForm.tsx`, `src/api/auth.mts`, `src/hooks/useAuth.mts`, `src/App.tsx`.
15. JS는 뷰어·파셜 외에 쓰지 않습니다 (정적 목업).

### v0.2 공통 클래스 (components.css 끝부분)

`.todo-strip .todo-head .todo-list .todo-item(.done/.now/.flash)` · `.turn-summary .turn-head .turn-files .turn-file .turn-actions` · `.msg-row .checkpoint-btn .rewind-mark .rewind-option(.on)` · `.job-row .cmd .who .port .el` · `.hook-line(.blocked)` · `.prob-head .prob-row(.selected) .code-id .loc .problems(.stale)` · `.ts-err .ts-warn` · `.code .line.g-add/.g-mod/.g-del/.g-claude` · `.pr-card .pr-top .pr-title .pr-meta .host-pill .pr-actions .skeleton` · `.rule-row .rule` · `.tb-group` · `.split-handle(.h/.drag) .split-guide` · `.mode-chip(.bash/.memory)` · `.composer.mode-bash/.mode-memory` · `.chat.running`(Claude Glow) · `.chat-header.scrolled` · `.spin`

## 6. 검증

1. 정적 검사: `python3 mockups/tools/check.py mockups/NN-page.html` — ✗(실패)는 반드시 0, △(경고: 토큰 밖 간격·라벨 없는 버튼)도 최대한 없앱니다.
2. 화면 확인: `python3 -m http.server 4173 --directory mockups` 후 `http://localhost:4173/NN-page.html`.
3. 브라우저 콘솔에서 `vw.focus("f-1-1", 1, 0, 0)`(프레임 ID, 배율, 프레임 기준 dx, dy)로 특정 프레임을 원하는 배율로 볼 수 있습니다. 좌표 측정은 `frame.getBoundingClientRect()` 기준 차이로 계산하세요.
