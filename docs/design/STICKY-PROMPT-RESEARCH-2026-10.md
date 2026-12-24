# 프롬프트 고정 헤더 개선 리서치

- 작성일: 2026-10-15
- 상태: **A안으로 구현 완료 (2026-10-15).** 결정: 턴 번호(`#289`)는 넣지 않음, 상태 칸은 완료·변경 파일 수, 목록 버튼은 항상 표시, 사람 아이콘 대신 위 꺾쇠만. 밀어내기 전환은 제거, 교차 페이드는 기존 keyframe이 없어 넣지 않음
- 대상: `src/renderer/features/chat/StickyPrompt.tsx` (채팅 고정 헤더, `docs/plans/chat-sticky-prompt-history-window.md` 1번)
- 기준 화면: 디자인 리뷰 반영 후 스크린샷 (고정 헤더 "질문 288", 목록 버튼, 위 꺾쇠, 테두리)

## 1. 현재 문제 (스크린샷 기준)

| # | 문제 | 왜 수준이 낮아 보이나 |
| --- | --- | --- |
| 1 | **헤더에 바탕이 없음.** 알약만 떠 있고 뒤 내용("답 288")이 같은 줄에서 그대로 비침 | 글자끼리 겹쳐 보이는 것은 고정 UI에서 가장 흔한 품질 결함. iOS 26 개발자 포럼에서도 "고정 섹션 헤더와 반투명 상단 바가 겹쳐 글자가 엉킨다"가 대표 불만 |
| 2 | **실제 말풍선과 모양이 같음.** 바로 아래 "질문 289" 말풍선과 크기·위치·모양이 거의 같음 | 고정 헤더가 아니라 "말풍선 하나가 잘못 떠 있는" 버그처럼 읽힘. 헤더라는 역할이 형태로 드러나지 않음 |
| 3 | **크기가 내용 따라 바뀜.** 알약 너비가 프롬프트 길이에 따라 달라지고, 2줄이면 높이도 변함 | 턴이 바뀔 때마다 헤더가 들썩임. 고정 UI는 같은 자리·같은 크기여야 안정적 |
| 4 | **조작이 흩어져 있음.** 목록 버튼은 알약 밖에 따로 떠 있는 원, 이동은 알약 전체 클릭 | 무엇을 누르면 무엇이 되는지 한눈에 안 보임. 작은 원 버튼은 위치가 어색함 |
| 5 | **정보가 프롬프트 글자뿐.** 몇 번째 턴인지, 응답 중인지 끝났는지, 무엇을 바꿨는지 없음 | 긴 대화에서 "지금 어디쯤인가"라는 고정 헤더 본래 목적을 반만 함 |
| 6 | **내용과 경계가 없음.** 헤더 아래 구분선·가장자리 처리 없음 | 위로 지나가는 내용이 헤더 밑으로 "잘려 들어가는" 느낌이 없어 층위가 불분명 |
| 7 | **나타나고 사라질 때 전환 없음** (밀어내기만 있음) | 턴이 바뀌면 글자가 툭 바뀜 |

## 2. 다른 제품 사례

| 제품 | 패턴 | 가져올 점 |
| --- | --- | --- |
| **Warp** 터미널 — Sticky Command Header | 출력이 긴 블록을 스크롤하면 그 블록의 **명령을 창 상단에 고정**. 누르면 블록 처음으로 이동. 가운데 화살표로 접기. 전체 화면 프로그램은 **위로 스크롤할 때만** 표시해 출력 첫 줄을 가리지 않음 | 우리 상황(긴 응답 + 그 응답을 만든 입력)과 가장 비슷한 선례. **창 상단에 붙은 띠**, 클릭 = 처음으로, 접기 |
| **VS Code Sticky Scroll / JetBrains Sticky Lines** | 함수·클래스 시그니처를 에디터 상단에 **전폭 띠**로 고정. 전용 배경색과 hover 배경(`editorStickyScroll.background`, `…Hover.background`), 최대 줄 수 제한, 클릭하면 그 선언으로 이동 | **불투명 전폭 배경**, 줄 수 상한, hover로 누를 수 있음을 알림 |
| **iOS 26 / Liquid Glass** scroll edge effect | 떠 있는 바 밑에서 내용이 **부드럽게 흐려지며(fade)** 사라지게 해 글자 겹침을 막음. 단, 고정 섹션 헤더에는 이 효과가 안 먹으므로 **헤더에 자체 배경을 주라**는 것이 포럼 답변 | 띠에 불투명 배경 + 아래쪽 짧은 fade |
| ChatGPT·Cursor 사용자 요청 | 대화 안 프롬프트 목차, 응답 소제목(H2/H3)까지 펼치는 목록, 이전 위치로 돌아가기 요청이 반복됨. 공식 고정 프롬프트 헤더는 확인되지 않음 | 헤더를 **목차(프롬프트 목록)의 진입점**으로. 이미 만든 `PromptNavigator`와 연결 |
| 고정 헤더 일반 주의점 (Figma·GitLab 이슈) | 앵커 이동 시 대상이 고정 헤더에 가려짐, 스크롤바가 헤더 뒤로 숨음 | 이동할 때 헤더 높이만큼 여백, 헤더가 스크롤바 영역을 덮지 않게 |

## 3. 원칙

1. **띠(bar)로 만든다, 말풍선으로 만들지 않는다.** 고정 헤더는 내용이 아니라 크롬(chrome)이다. 말풍선 모양을 쓰면 메시지로 오인된다.
2. **불투명 배경 + 아래 경계.** 뒤 내용이 비치지 않게 하고, 아래는 hairline + 짧은 fade로 "내용이 밑으로 들어간다"를 보여 준다.
3. **고정 높이 한 줄.** 턴이 바뀌어도 크기가 변하지 않는다. 긴 프롬프트는 말줄임, 전체는 hover/포커스로.
4. **"지금 어디인가"를 보여 준다.** 턴 번호, 상태(응답 중·끝남·중단), 변경 파일 수처럼 응답을 읽는 데 필요한 맥락.
5. **조작은 띠 안 오른쪽에 모은다.** 이동·목록을 같은 크기 아이콘 버튼으로.
6. **방해하지 않는다.** 원래 말풍선이 보이면 숨김(지금과 같음), 바뀔 때는 짧은 전환.

## 4. 개선안 비교

목업은 대화 중 함께 공유한 비교 화면 참고 (현재 / A / B / C).

| | A. 컨텍스트 바 (권장) | B. 띠 위 말풍선 | C. 패널 상단 경로 |
| --- | --- | --- | --- |
| 모양 | 채팅 영역 상단에 붙은 불투명 띠 한 줄: 사람 아이콘 · `#289` · 프롬프트(말줄임) · 상태 · [프롬프트로] [목록] | 지금 알약을 유지하고 뒤에 불투명 띠만 깔아 겹침 제거 | 채팅 헤더 줄에 `대화 › #289 프롬프트 ▾` 경로 |
| 겹침(1)·오인(2) 해결 | 둘 다 해결 | 겹침만 해결, 말풍선 오인은 남음 | 둘 다 해결 |
| 크기 안정(3) | 고정 높이 | 말풍선 폭이 여전히 변함 | 고정 높이 |
| 정보(5) | 턴 번호·상태·변경 수 | 턴 번호 정도 | 턴 번호 |
| 선례 | Warp, VS Code | — | VS Code breadcrumb |
| 비용 | 중 (새 레이아웃, 상태 표시) | 소 | 중 (헤더 영역 레이아웃 변경, 밀어내기 전환 불가) |
| 단점 | 화면 위 32px을 늘 차지 (보일 때만) | 근본 문제 2·3이 남음 | 너무 조용해서 "고정 헤더"라는 요구가 약해짐 |

**권장: A.** 요구사항("유저 대화가 상단에 sticky")을 그대로 지키면서, 형태를 말풍선에서 크롬으로 바꾸는 것이 품질 문제의 핵심 해법이다.

## 5. A안 상세 스펙 (기존 토큰·컴포넌트만)

### 레이아웃

```
┌─────────────────────────── ChatScroll 폭 전체 (bg-surface, 불투명) ───────────────────────────┐
│   [사람]  #289  로그인 폼에 이메일 형식 검증과 비밀번호 8자…   완료 · 파일 3개   [⤒] [≡]      │  h-bar-md
└────────────────────────────────────── border-b border-separator ──────────────────────────────┘
  ░░░░░░░ 아래 fade: h-stack-md, bg-linear-to-b from-surface to-transparent (CodeBlock과 같은 방식) ░░
```

- 위치: 지금처럼 `ChatScroll` 바깥 `absolute inset-x-0 top-0`. 배경은 패널 폭 전체, 내용 열은 산문 폭(`max-w-(--prose-w)`)에 맞춰 정렬 → 아래 대화 글줄과 왼쪽 시작점이 같음.
- 높이: `h-bar-md`(32px) 고정. 글자 `text-callout`, 한 줄 `truncate`.
- 배경 `bg-surface`(채팅 바탕과 같은 색, 불투명), 아래 `border-b border-separator`. glass·그림자 없음 (떠 있는 카드가 아니라 붙어 있는 띠).
- 아래 fade: `pointer-events-none`, `bg-linear-to-b from-surface to-transparent` (`CodeBlock.tsx`에 같은 패턴 있음).
- 스크롤바를 덮지 않게 오른쪽은 스크롤바 폭만큼 비움 (macOS 오버레이 스크롤바면 0).

### 내용 (왼쪽 → 오른쪽)

| 요소 | 내용 | 토큰·컴포넌트 |
| --- | --- | --- |
| 역할 표시 | 사용자 아이콘 (말풍선 대신 "이건 내 요청"을 표시) | `Icon`, `text-fg-secondary`. 아이콘 개념이 없으면 기존 개념 중 가장 가까운 것 사용, 새 개념 추가는 별도 결정 |
| 턴 번호 | `#289` (세션 전체 기준: 숨긴 턴 `history.before` + 창 안 index + 1) | `text-caption text-fg-tertiary tabular-nums` |
| 프롬프트 | 첫 줄, 말줄임 | `text-callout text-fg truncate` |
| 상태 | 응답 중: 스피너 + "응답 중" / 끝남: "완료" + 변경 파일 수(`turn.end.touchedPaths`) / 중단·오류: "중단됨"·"오류" | `text-caption text-fg-tertiary`, 오류는 `text-danger` |
| 동작 | [프롬프트로 이동] [프롬프트 목록] | `IconButton` 두 개 (툴팁·hover 기본 제공). 목록 버튼은 숨긴 턴이 없어도 항상 (긴 대화가 아니어도 목차는 유용) |

### 동작

- **표시 조건**: 지금과 같음 (상단 턴의 말풍선이 화면 밖일 때). Warp처럼 "응답 스트리밍 중 바닥을 따라가는 중"에는 띠를 보여도 내용 첫 줄을 가리지 않으므로 그대로 둠.
- **띠 전체 클릭** = 그 프롬프트로 이동 (VS Code·Warp와 같음). hover 시 `hover:bg-hover`.
- **전체 프롬프트 보기**: 띠에 hover 0.5초 또는 포커스 시 아래로 `popover-solid` 패널이 펼쳐져 최대 6줄 표시 (VS Code hover와 같은 역할). 2줄 고정 대신 이 방식으로 높이를 고정.
- **전환**: 다른 턴으로 바뀔 때 띠 자체는 그대로, 글자만 `duration-(--duration-fast)` 교차 페이드. 밀어내기(push)는 띠가 붙어 있으므로 제거 → 덜 산만함.
- **이동 시 여백**: 프롬프트로 이동하면 말풍선이 띠에 가리지 않게 띠 높이만큼 위 여백 (`scrollToIndex` 후 `-bar-md` 보정 또는 행에 `scroll-margin-top`).
- **접기**: Warp처럼 띠를 접는 설정은 이번 범위 밖 (필요하면 보기 설정 `view-prefs`에 토글 추가).

### 접근성

- 띠는 `role="navigation"` + `aria-label="현재 프롬프트"`, 이동 버튼은 `aria-label="프롬프트로 이동: {앞 40자}"`.
- 상태 변화는 `aria-live` 넣지 않음 (이미 `SystemNotice`가 알림).

## 6. 구현 범위 (A안 선택 시)

- `StickyPrompt.tsx`: 말풍선 알약 → 띠 레이아웃으로 교체, 상태·턴 번호 표시, hover 펼침 패널.
- `use-sticky-prompt.mts`: 밀어내기 계산 제거(또는 0 고정), 나머지 그대로.
- `sticky-prompt.mts`: `shift` 제거 시 단위 테스트 갱신.
- `ChatPanel.tsx`: 턴 번호(`before + index + 1`)·상태 전달.
- e2e `chat-sticky-prompt.e2e.mts`: 헤더 텍스트에 턴 번호·상태가 함께 들어가므로 기대값을 프롬프트 포함 여부로 바꿈.

## 7. 결정 필요

1. **A / B / C 중 선택** (권장 A).
2. 상태 칸에 무엇을: 완료·변경 파일 수(권장) vs 시각(턴 시각은 지금 store에 없음 → 추가 필요).
3. 목록 버튼을 숨긴 턴이 없어도 항상 둘지 (권장: 항상).
4. 사람 아이콘 개념이 아이콘 맵에 없으면 새 개념(`user`)을 추가할지, 아이콘 없이 `#289`만 둘지.

## 참고 자료

- [Warp — Sticky Command Header](https://docs.warp.dev/terminal/blocks/sticky-command-header)
- [VS Code Sticky Scroll 정리 (stefanjudis.com)](https://stefanjudis.com/blog/new-in-vs-code-sticky-scroll) · [JetBrains Sticky lines](https://jetbrains.com/help/go/sticky-lines.html)
- [Apple Developer Forums — 고정 섹션 헤더 글자 겹침 (iOS 26)](https://developer.apple.com/forums/thread/795159) · [scroll edge effect 정리 (createwithswift)](https://www.createwithswift.com/define-the-scroll-edge-effect-style-of-a-scroll-view-for-liquid-glass/)
- [OpenAI 커뮤니티 — 대화 안 프롬프트 목차 요청](https://community.openai.com/t/feature-request-in-thread-prompt-navigation-panel-table-of-contents-for-the-current-conversation/1385831)
- [Figma 포럼 — 고정 헤더가 스크롤 대상을 가림](https://forum.figma.com/t/scrolling-part-in-front-of-sticky-header/87664) · [GitLab — 스크롤바가 고정 헤더 뒤로](https://gitlab.com/gitlab-org/gitlab/-/issues/583259)
